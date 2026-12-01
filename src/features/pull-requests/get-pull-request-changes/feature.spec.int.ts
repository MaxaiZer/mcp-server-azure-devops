import { WebApi } from 'azure-devops-node-api';
import {
  ItemContentType,
  VersionControlChangeType,
} from 'azure-devops-node-api/interfaces/GitInterfaces';
import { getPullRequestChanges } from './feature';
import { createPullRequest } from '../create-pull-request/feature';
import {
  getTestConnection,
  shouldSkipIntegrationTest,
} from '@/shared/test/test-helpers';

const shouldSkip = shouldSkipIntegrationTest();
const describeOrSkip = shouldSkip ? describe.skip : describe;

// Pagination (nextSkip/nextTop) is intentionally NOT covered here: the
// on-prem server does not paginate this endpoint, so paging behavior is
// only verifiable via unit mocks.
//
// The change endpoint reports the NET source-vs-target diff (a file
// created then deleted nets to nothing; a file created on the branch is a
// net `add` relative to the target). The scenario below therefore creates
// self-contained new files and verifies the exact added-line data. Edit,
// delete and mixed context line-numbering are covered by the unit tests.
describeOrSkip('getPullRequestChanges integration', () => {
  let connection: WebApi;
  let projectName: string;
  let repositoryId: string;
  let defaultBranchRef: string;
  let pullRequestId: number;

  const timestamp = Date.now();
  const randomSuffix = Math.floor(Math.random() * 1000);
  const uniqueBranchName = `changes-fetch-branch-${timestamp}-${randomSuffix}`;
  const folder = `/mcp-pr-changes-${timestamp}`;
  const addedFileA = `${folder}/added-a.txt`;
  const addedFileB = `${folder}/added-b.txt`;

  beforeAll(async () => {
    projectName = process.env.AZURE_DEVOPS_DEFAULT_PROJECT || '';
    if (!projectName) {
      throw new Error('AZURE_DEVOPS_DEFAULT_PROJECT must be set for this test');
    }

    const testConnection = await getTestConnection();
    if (!testConnection) {
      throw new Error(
        'Connection should be available when integration tests are enabled',
      );
    }
    connection = testConnection;

    const gitApi = await connection.getGitApi();

    repositoryId = process.env.AZURE_DEVOPS_DEFAULT_REPOSITORY || '';
    if (!repositoryId) {
      const repos = await gitApi.getRepositories(projectName);
      if (!repos || repos.length === 0 || !repos[0].id) {
        throw new Error(
          'No repositories found. Set AZURE_DEVOPS_DEFAULT_REPOSITORY to run pull request integration tests.',
        );
      }
      repositoryId = repos[0].id;
    }

    const repository = await gitApi.getRepository(repositoryId, projectName);
    defaultBranchRef = repository.defaultBranch || 'refs/heads/main';

    const defaultBranchName = defaultBranchRef.replace('refs/heads/', '');
    const commits = await gitApi.getCommits(
      repositoryId,
      {
        $top: 1,
        itemVersion: {
          version: defaultBranchName,
          versionType: 0,
        },
      },
      projectName,
    );

    if (!commits || commits.length === 0 || !commits[0].commitId) {
      throw new Error('No commits found in repository');
    }
    const baseCommitId = commits[0].commitId;

    // Create the branch
    const refUpdate = {
      name: `refs/heads/${uniqueBranchName}`,
      oldObjectId: '0000000000000000000000000000000000000000',
      newObjectId: baseCommitId,
    };

    const updateResult = await gitApi.updateRefs(
      [refUpdate],
      repositoryId,
      projectName,
    );

    if (
      !updateResult ||
      updateResult.length === 0 ||
      !updateResult[0].success
    ) {
      throw new Error('Failed to create new branch');
    }

    // Create the files on the branch; relative to the target branch they
    // are net `add` changes
    const createResult = await gitApi.createPush(
      {
        refUpdates: [
          {
            name: `refs/heads/${uniqueBranchName}`,
            oldObjectId: baseCommitId,
          },
        ],
        commits: [
          {
            comment: 'Add files for PR changes fetch integration tests',
            changes: [
              {
                changeType: VersionControlChangeType.Add,
                item: { path: addedFileA },
                newContent: {
                  content: 'line1\nline2\nline3\n',
                  contentType: ItemContentType.RawText,
                },
              },
              {
                changeType: VersionControlChangeType.Add,
                item: { path: addedFileB },
                newContent: {
                  content: 'alpha\nbeta\n',
                  contentType: ItemContentType.RawText,
                },
              },
            ],
          },
        ],
      },
      repositoryId,
      projectName,
    );
    if (!createResult) {
      throw new Error('Failed to create commit');
    }

    const pr = await createPullRequest(connection, projectName, repositoryId, {
      title: `PR changes fetch test ${timestamp}-${randomSuffix}`,
      description: 'PR created for get-pull-request-changes integration tests',
      sourceRefName: `refs/heads/${uniqueBranchName}`,
      targetRefName: defaultBranchRef,
      isDraft: true,
    });

    pullRequestId = pr.pullRequestId!;
  });

  afterAll(async () => {
    const gitApi = await connection.getGitApi();

    if (pullRequestId) {
      try {
        await gitApi.updatePullRequest(
          {
            status: 2,
          },
          repositoryId,
          pullRequestId,
          projectName,
        );
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
      } catch (_) {
        // ignore cleanup errors
      }
    }

    // Best-effort: delete the temporary branch
    try {
      const refs = await gitApi.getRefs(
        repositoryId,
        projectName,
        `heads/${uniqueBranchName}`,
      );
      const branchObjectId = refs?.[0]?.objectId;
      if (branchObjectId) {
        await gitApi.updateRefs(
          [
            {
              name: `refs/heads/${uniqueBranchName}`,
              oldObjectId: branchObjectId,
              newObjectId: '0000000000000000000000000000000000000000',
            },
          ],
          repositoryId,
          projectName,
        );
      }
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
    } catch (_) {
      // ignore cleanup errors
    }
  });

  test('should return the file list without diffs by default', async () => {
    const result = await getPullRequestChanges(connection, {
      projectId: projectName,
      repositoryId,
      pullRequestId,
      includeDiffs: false,
    });

    const byPath = new Map(result.files.map((file) => [file.path, file]));
    expect(byPath.has(addedFileA)).toBe(true);
    expect(byPath.has(addedFileB)).toBe(true);
    expect(byPath.get(addedFileA)?.changeType).toBe('add');
    // No line changes, no raw patch, no raw change entries in default mode
    for (const file of result.files) {
      expect(file.changes).toBeUndefined();
    }
    expect(
      (result as unknown as Record<string, unknown>).changes,
    ).toBeUndefined();
  });

  test('should return exact line numbers and texts with includeDiffs', async () => {
    const result = await getPullRequestChanges(connection, {
      projectId: projectName,
      repositoryId,
      pullRequestId,
      includeDiffs: true,
    });

    const byPath = new Map(result.files.map((file) => [file.path, file]));

    const fileA = byPath.get(addedFileA);
    expect(fileA?.changeType).toBe('add');
    expect(fileA?.changes).toEqual([
      { newLine: 1, newText: 'line1' },
      { newLine: 2, newText: 'line2' },
      { newLine: 3, newText: 'line3' },
    ]);

    const fileB = byPath.get(addedFileB);
    expect(fileB?.changeType).toBe('add');
    expect(fileB?.changes).toEqual([
      { newLine: 1, newText: 'alpha' },
      { newLine: 2, newText: 'beta' },
    ]);
  });
});
