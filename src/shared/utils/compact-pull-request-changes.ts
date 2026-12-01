import {
  GitChange,
  VersionControlChangeType,
} from 'azure-devops-node-api/interfaces/GitInterfaces';
import { mapChangeType } from './map-change-type';

/**
 * Shape of a hunk returned by the diff library's structuredPatch
 * (structural, to avoid depending on the package's type re-exports)
 */
type DiffHunk = {
  oldStart: number;
  newStart: number;
  lines: string[];
};

/**
 * A single changed line within a file. Deletions carry oldLine/oldText,
 * additions carry newLine/newText. Text is the raw line content: no +/-
 * prefix, no trailing newline, CRLF preserved as \r.
 */
export type PullRequestFileChangeLine = {
  oldLine?: number;
  newLine?: number;
  oldText?: string;
  newText?: string;
};

/**
 * A changed file in a pull request (compact projection). Azure DevOps
 * change entries carry changeTrackingId, item objectIds and url fields
 * that bloat tool responses; the file list keeps only what is needed to
 * locate and read a change.
 */
export type PullRequestFileChange = {
  path: string;
  changeType: string;
  originalPath?: string;
  /** File is binary; no line changes are returned */
  binary?: boolean;
  /**
   * No line changes: the file was past the total change budget (its
   * blobs may still have been fetched speculatively by the prefetch)
   */
  omitted?: boolean;
  /** Line changes were cut off by the per-file or total change limits */
  truncated?: boolean;
  /**
   * Structured line changes (includeDiffs only). Absent when the file
   * content did not change (e.g. pure rename) or when includeDiffs is
   * false.
   */
  changes?: PullRequestFileChangeLine[];
};

/**
 * Entries that are not files (folders, changeType None, missing path)
 * never carry a diff and are filtered out of the file list
 */
export function isFolderChangeEntry(entry: GitChange): boolean {
  const path = entry.item?.path || entry.originalPath;
  return (
    entry.item?.isFolder === true ||
    !path ||
    entry.changeType === VersionControlChangeType.None
  );
}

/**
 * Project a change entry to the compact file shape (path, change type
 * and original path when renamed)
 */
export function projectFileEntry(entry: GitChange): PullRequestFileChange {
  const path = entry.item?.path || entry.originalPath || '';
  const compact: PullRequestFileChange = {
    path,
    changeType: mapChangeType(entry.changeType),
  };
  if (entry.originalPath && entry.originalPath !== path) {
    compact.originalPath = entry.originalPath;
  }
  return compact;
}

/**
 * Convert structured diff hunks to changed-line entries. Context lines
 * are skipped but advance both line counters; the
 * "\ No newline at end of file" marker is skipped without advancing any
 * counter
 */
export function hunksToChangeLines(
  hunks: DiffHunk[],
): PullRequestFileChangeLine[] {
  const lines: PullRequestFileChangeLine[] = [];
  for (const hunk of hunks) {
    let oldLine = hunk.oldStart;
    let newLine = hunk.newStart;
    for (const line of hunk.lines) {
      if (line.startsWith('\\')) {
        continue;
      }
      const kind = line[0];
      const text = line.slice(1);
      if (kind === '-') {
        lines.push({ oldLine, oldText: text });
        oldLine += 1;
      } else if (kind === '+') {
        lines.push({ newLine, newText: text });
        newLine += 1;
      } else {
        oldLine += 1;
        newLine += 1;
      }
    }
  }
  return lines;
}

/**
 * Detect binary content from the entry metadata (contentMetadata is
 * not always populated, so the NUL-byte sniff stays as a fallback)
 */
export function isBinaryContentEntry(entry: GitChange): boolean {
  const metadata = entry.item?.contentMetadata;
  return metadata?.isBinary === true || metadata?.isImage === true;
}

/**
 * Sniff for NUL bytes in the first 8 KB of a raw buffer (before any
 * text decoding); an empty buffer is not binary
 */
export function hasNulByte(buffer: Uint8Array): boolean {
  const limit = Math.min(buffer.length, 8192);
  for (let i = 0; i < limit; i++) {
    if (buffer[i] === 0) {
      return true;
    }
  }
  return false;
}
