import { WebApi } from 'azure-devops-node-api';
import { IGitApi } from 'azure-devops-node-api/GitApi';
import {
  GitPullRequestChange,
  VersionControlChangeType,
} from 'azure-devops-node-api/interfaces/GitInterfaces';
import { structuredPatch } from 'diff';
import { AzureDevOpsError } from '../../../shared/errors';
import {
  PullRequestChangesOptions,
  PullRequestChangesResponse,
} from '../types';
import {
  PullRequestFileChange,
  isBinaryContentEntry,
  isFolderChangeEntry,
  hasNulByte,
  hunksToChangeLines,
  projectFileEntry,
} from '../../../shared/utils/compact-pull-request-changes';

/** Maximum structured change lines returned per file */
const MAX_CHANGES_PER_FILE = 1000;
/** Maximum total structured change lines across all files */
const MAX_TOTAL_CHANGES = 2000;
/** Maximum files expanded (blob fetches) concurrently */
const BLOB_FETCH_CONCURRENCY = 5;
/** Safety cap on the number of change pages fetched */
const MAX_CHANGE_PAGES = 100;

interface ChangePage {
  entries: GitPullRequestChange[];
  nextSkip?: number;
  nextTop?: number;
}

interface FilesResult {
  files: PullRequestFileChange[];
  truncationNote?: string;
}

/**
 * Read a blob as a raw buffer (empty buffer for a missing object)
 */
async function fetchBlob(
  gitApi: IGitApi,
  options: PullRequestChangesOptions,
  objectId?: string,
): Promise<Buffer> {
  if (!objectId) {
    return Buffer.alloc(0);
  }
  const stream = await gitApi.getBlobContent(
    options.repositoryId,
    objectId,
    options.projectId,
  );
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
  return Buffer.concat(chunks);
}

/**
 * Fetch the change entries of the latest iteration, following
 * nextSkip/nextTop pagination when the server provides it. Paging stops
 * when the server stops making progress (same nextSkip/nextTop) or the
 * page cap is reached; entries are deduplicated so a server that ignores
 * $skip cannot return the same entries twice
 */
async function fetchChangePage(
  gitApi: IGitApi,
  options: PullRequestChangesOptions,
  iterationId: number,
): Promise<ChangePage> {
  const first = await gitApi.getPullRequestIterationChanges(
    options.repositoryId,
    options.pullRequestId,
    iterationId,
    options.projectId,
  );
  const entries: GitPullRequestChange[] = [...(first.changeEntries ?? [])];
  let nextSkip = first.nextSkip;
  let nextTop = first.nextTop;
  let prevSkip = 0;
  let prevTop: number | undefined;
  let pages = 1;
  while (
    nextSkip !== undefined &&
    nextSkip > 0 &&
    nextTop !== undefined &&
    (nextSkip > prevSkip || (nextSkip >= prevSkip && nextTop !== prevTop)) &&
    pages < MAX_CHANGE_PAGES
  ) {
    const page = await gitApi.getPullRequestIterationChanges(
      options.repositoryId,
      options.pullRequestId,
      iterationId,
      options.projectId,
      nextTop,
      nextSkip,
    );
    entries.push(...(page.changeEntries ?? []));
    prevSkip = nextSkip;
    prevTop = nextTop;
    nextSkip = page.nextSkip;
    nextTop = page.nextTop;
    pages += 1;
  }
  return { entries, nextSkip, nextTop };
}

/**
 * Filter folder/None entries and deduplicate by changeTrackingId
 * (fallback: path|changeType)
 */
function filterChangeEntries(
  entries: GitPullRequestChange[],
): GitPullRequestChange[] {
  const seen = new Set<string>();
  const result: GitPullRequestChange[] = [];
  for (const entry of entries) {
    if (isFolderChangeEntry(entry)) {
      continue;
    }
    const key =
      entry.changeTrackingId !== undefined
        ? `t:${entry.changeTrackingId}`
        : `p:${entry.item?.path || entry.originalPath || ''}|${entry.changeType ?? 0}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(entry);
  }
  return result;
}

/**
 * Expand a single change entry: detect binary content and compute the
 * structured change lines. Pure renames (same object on both sides) need
 * no blob fetch. The per-file and total budgets are not applied here —
 * the caller enforces them in entry order
 */
async function expandChangeEntry(
  gitApi: IGitApi,
  options: PullRequestChangesOptions,
  entry: GitPullRequestChange,
): Promise<PullRequestFileChange> {
  const base = projectFileEntry(entry);
  if (isBinaryContentEntry(entry)) {
    return { ...base, binary: true };
  }
  const changeType = entry.changeType ?? VersionControlChangeType.None;
  const objectId = entry.item?.objectId;
  const originalObjectId = entry.item?.originalObjectId;
  // Sides are chosen from the change type, not from which ids happen to
  // be set: a delete may carry an objectId, an add never has an old side
  let oldObjectId: string | undefined;
  let newObjectId: string | undefined;
  if ((changeType & VersionControlChangeType.Delete) !== 0) {
    oldObjectId = originalObjectId ?? objectId;
  } else if ((changeType & VersionControlChangeType.Add) !== 0) {
    newObjectId = objectId;
  } else {
    oldObjectId = originalObjectId;
    newObjectId = objectId;
  }
  // Same object on both sides (e.g. a pure rename): the content is
  // unchanged, so there are no line changes and no blob to fetch
  if (newObjectId && newObjectId === oldObjectId) {
    return base;
  }
  const [oldContent, newContent] = await Promise.all([
    fetchBlob(gitApi, options, oldObjectId),
    fetchBlob(gitApi, options, newObjectId),
  ]);
  if (hasNulByte(oldContent) || hasNulByte(newContent)) {
    return { ...base, binary: true };
  }
  const patch = structuredPatch(
    entry.originalPath || base.path,
    base.path,
    oldContent.toString('utf8'),
    newContent.toString('utf8'),
  );
  const changes = hunksToChangeLines(patch.hunks);
  // Absent `changes` when the content did not change (e.g. a pure rename
  // whose object ids did not match)
  return changes.length > 0 ? { ...base, changes } : base;
}

/**
 * Build the file list with structured line changes. Blob fetches run with
 * bounded concurrency ahead of the loop; the per-file and total change
 * budgets are applied in entry order so the result is deterministic.
 * Files past the total budget are marked omitted but may still be
 * expanded speculatively (the prefetch window runs ahead of the budget)
 */
async function buildFilesWithChanges(
  gitApi: IGitApi,
  options: PullRequestChangesOptions,
  entries: GitPullRequestChange[],
): Promise<FilesResult> {
  let remaining = MAX_TOTAL_CHANGES;
  let perFileTruncatedCount = 0;
  let budgetTruncatedCount = 0;
  let omittedFileCount = 0;
  const files: PullRequestFileChange[] = [];
  const inFlight = new Map<number, Promise<PullRequestFileChange>>();
  let next = 0;

  for (let i = 0; i < entries.length; i += 1) {
    while (
      remaining > 0 &&
      inFlight.size < BLOB_FETCH_CONCURRENCY &&
      next < entries.length
    ) {
      const promise = expandChangeEntry(gitApi, options, entries[next]);
      promise.catch(() => undefined); // handled; rethrown only when awaited
      inFlight.set(next, promise);
      next += 1;
    }
    if (remaining <= 0) {
      omittedFileCount += 1;
      files.push({ ...projectFileEntry(entries[i]), omitted: true });
      continue;
    }
    const file = await inFlight.get(i)!;
    inFlight.delete(i);
    if (!file.changes) {
      // Binary or no content change: no line changes, no budget spent
      files.push(file);
      continue;
    }
    let changes = file.changes;
    let truncated = false;
    if (changes.length > MAX_CHANGES_PER_FILE) {
      changes = changes.slice(0, MAX_CHANGES_PER_FILE);
      truncated = true;
      perFileTruncatedCount += 1;
    }
    if (changes.length > remaining) {
      changes = changes.slice(0, remaining);
      truncated = true;
      budgetTruncatedCount += 1;
    }
    remaining -= changes.length;
    files.push({ ...file, changes, truncated: truncated || undefined });
  }

  // The loop can leave speculative expansions in flight when the total
  // budget ran out; let them settle so no blob fetch outlives this call
  if (inFlight.size > 0) {
    await Promise.allSettled([...inFlight.values()]);
  }

  const notes: string[] = [];
  if (perFileTruncatedCount > 0) {
    notes.push(
      `${perFileTruncatedCount} file(s) truncated (max ${MAX_CHANGES_PER_FILE} change lines per file)`,
    );
  }
  if (budgetTruncatedCount > 0) {
    notes.push(
      `${budgetTruncatedCount} file(s) truncated (total limit of ${MAX_TOTAL_CHANGES} change lines reached)`,
    );
  }
  if (omittedFileCount > 0) {
    notes.push(
      `${omittedFileCount} file(s) omitted (total limit of ${MAX_TOTAL_CHANGES} change lines reached)`,
    );
  }
  const truncationNote = notes.length > 0 ? notes.join('; ') : undefined;

  return { files, truncationNote };
}

/**
 * Retrieve the changed files (and, with includeDiffs, their structured
 * line changes) and policy evaluation status for a pull request
 */
export async function getPullRequestChanges(
  connection: WebApi,
  options: PullRequestChangesOptions,
): Promise<PullRequestChangesResponse> {
  try {
    const gitApi = await connection.getGitApi();
    const [pullRequest, iterations] = await Promise.all([
      gitApi.getPullRequest(
        options.repositoryId,
        options.pullRequestId,
        options.projectId,
      ),
      gitApi.getPullRequestIterations(
        options.repositoryId,
        options.pullRequestId,
        options.projectId,
      ),
    ]);
    if (!iterations || iterations.length === 0) {
      throw new AzureDevOpsError('No iterations found for pull request');
    }
    const latest = iterations[iterations.length - 1];
    const changePage = await fetchChangePage(gitApi, options, latest.id!);

    const policyApi = await connection.getPolicyApi();
    const artifactId = `vstfs:///CodeReview/CodeReviewId/${options.projectId}/${options.pullRequestId}`;
    const evaluations = await policyApi.getPolicyEvaluations(
      options.projectId,
      artifactId,
    );

    const fileEntries = filterChangeEntries(changePage.entries);
    let files: PullRequestFileChange[];
    let truncationNote: string | undefined;
    if (options.includeDiffs) {
      const result = await buildFilesWithChanges(gitApi, options, fileEntries);
      files = result.files;
      truncationNote = result.truncationNote;
    } else {
      files = fileEntries.map(projectFileEntry);
    }

    const response: PullRequestChangesResponse = {
      files,
      evaluations,
      sourceRefName: pullRequest?.sourceRefName,
      targetRefName: pullRequest?.targetRefName,
      ...(truncationNote ? { truncationNote } : {}),
    };
    if (changePage.nextSkip) {
      response.nextSkip = changePage.nextSkip;
      response.nextTop = changePage.nextTop;
    }
    return response;
  } catch (error) {
    if (error instanceof AzureDevOpsError) {
      throw error;
    }
    throw new Error(
      `Failed to get pull request changes: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
