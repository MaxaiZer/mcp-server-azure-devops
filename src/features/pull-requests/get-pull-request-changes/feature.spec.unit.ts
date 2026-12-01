import { VersionControlChangeType } from 'azure-devops-node-api/interfaces/GitInterfaces';
import { Readable } from 'stream';
import { getPullRequestChanges } from './feature';
import { AzureDevOpsError } from '../../../shared/errors';

const toStream = (content: string | Buffer): Readable => {
  const readable = new Readable();
  readable.push(content);
  readable.push(null);
  return readable;
};

const makeGitApi = (overrides: Record<string, unknown> = {}): any => ({
  getPullRequest: jest.fn().mockResolvedValue({
    sourceRefName: 'refs/heads/feature',
    targetRefName: 'refs/heads/main',
  }),
  getPullRequestIterations: jest.fn().mockResolvedValue([{ id: 1 }]),
  getPullRequestIterationChanges: jest
    .fn()
    .mockResolvedValue({ changeEntries: [] }),
  getBlobContent: jest
    .fn()
    .mockImplementation(() => Promise.resolve(toStream(''))),
  ...overrides,
});

const makeConnection = (gitApi: any): any => ({
  getGitApi: jest.fn().mockResolvedValue(gitApi),
  getPolicyApi: jest.fn().mockResolvedValue({
    getPolicyEvaluations: jest.fn().mockResolvedValue([{ id: '1' }]),
  }),
});

const options = (includeDiffs?: boolean) => ({
  projectId: 'p',
  repositoryId: 'r',
  pullRequestId: 1,
  ...(includeDiffs !== undefined ? { includeDiffs } : {}),
});

describe('getPullRequestChanges unit', () => {
  test('should return the file list without diffs by default', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/a.txt',
              objectId: 'new1',
              originalObjectId: 'old1',
            },
          },
          {
            changeTrackingId: 2,
            changeType: VersionControlChangeType.Add,
            item: { path: '/b.txt', objectId: 'new2' },
          },
        ],
      }),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(),
    );

    expect(result.files).toEqual([
      { path: '/a.txt', changeType: 'edit' },
      { path: '/b.txt', changeType: 'add' },
    ]);
    expect(result.evaluations).toHaveLength(1);
    expect(result.sourceRefName).toBe('refs/heads/feature');
    expect(result.targetRefName).toBe('refs/heads/main');
    expect(Object.keys(result)).not.toContain('changes');
    expect(gitApi.getBlobContent).not.toHaveBeenCalled();
  });

  test('should not fetch blobs when includeDiffs is false', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/a.txt',
              objectId: 'new1',
              originalObjectId: 'old1',
            },
          },
        ],
      }),
    });

    await getPullRequestChanges(makeConnection(gitApi), options(false));

    expect(gitApi.getBlobContent).not.toHaveBeenCalled();
  });

  test('should throw when no iterations found', async () => {
    const gitApi = makeGitApi({
      getPullRequest: jest.fn().mockResolvedValue({
        sourceRefName: 'refs/heads/source',
        targetRefName: 'refs/heads/target',
      }),
      getPullRequestIterations: jest.fn().mockResolvedValue([]),
    });

    await expect(
      getPullRequestChanges(makeConnection(gitApi), options()),
    ).rejects.toThrow(AzureDevOpsError);
  });

  test('should return structured line changes with includeDiffs', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/file.txt',
              objectId: 'new',
              originalObjectId: 'old',
            },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(toStream(sha === 'new' ? 'A\nb\nC\n' : 'a\nb\nc\n')),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files).toEqual([
      {
        path: '/file.txt',
        changeType: 'edit',
        changes: [
          { oldLine: 1, oldText: 'a' },
          { newLine: 1, newText: 'A' },
          { oldLine: 3, oldText: 'c' },
          { newLine: 3, newText: 'C' },
        ],
      },
    ]);
  });

  test('should number lines for a hunk starting mid-file', async () => {
    const oldContent = 'l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\nl9\nl10\n';
    const newContent = 'l1\nl2\nl3\nl4\nl5\nl6\nl7\nL8\nl9\nl10\n';
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/file.txt',
              objectId: 'new',
              originalObjectId: 'old',
            },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(toStream(sha === 'new' ? newContent : oldContent)),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files[0].changes).toEqual([
      { oldLine: 8, oldText: 'l8' },
      { newLine: 8, newText: 'L8' },
    ]);
  });

  test('should number lines across multiple hunks with unchanged context', async () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line${i + 1}`);
    const oldContent = [...lines, ''].join('\n');
    const newLines = [...lines];
    newLines[0] = 'LINE1';
    newLines[19] = 'LINE20';
    const newContent = [...newLines, ''].join('\n');
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/file.txt',
              objectId: 'new',
              originalObjectId: 'old',
            },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(toStream(sha === 'new' ? newContent : oldContent)),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files[0].changes).toEqual([
      { oldLine: 1, oldText: 'line1' },
      { newLine: 1, newText: 'LINE1' },
      { oldLine: 20, oldText: 'line20' },
      { newLine: 20, newText: 'LINE20' },
    ]);
  });

  test('should emit newLine/newText only for added files', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Add,
            item: { path: '/new.txt', objectId: 'new' },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(toStream(sha === 'new' ? 'first\nsecond\n' : '')),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files).toEqual([
      {
        path: '/new.txt',
        changeType: 'add',
        changes: [
          { newLine: 1, newText: 'first' },
          { newLine: 2, newText: 'second' },
        ],
      },
    ]);
  });

  test('should emit oldLine/oldText only for deleted files', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Delete,
            item: { path: '/gone.txt', originalObjectId: 'old' },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(toStream(sha === 'old' ? 'first\nsecond\n' : '')),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files).toEqual([
      {
        path: '/gone.txt',
        changeType: 'delete',
        changes: [
          { oldLine: 1, oldText: 'first' },
          { oldLine: 2, oldText: 'second' },
        ],
      },
    ]);
  });

  test('should treat a delete carrying both object ids as old-side only', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Delete,
            item: {
              path: '/gone.txt',
              objectId: 'obj',
              originalObjectId: 'obj',
            },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(toStream(sha === 'obj' ? 'first\nsecond\n' : '')),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    // The delete branch takes the old side from the original object and
    // never treats an objectId as a new side, so the equal ids do not
    // collapse the file into a "no changes" pure rename
    expect(result.files).toEqual([
      {
        path: '/gone.txt',
        changeType: 'delete',
        changes: [
          { oldLine: 1, oldText: 'first' },
          { oldLine: 2, oldText: 'second' },
        ],
      },
    ]);
    expect(gitApi.getBlobContent).toHaveBeenCalledTimes(1);
  });

  test('should omit changes for a pure rename', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Rename,
            item: {
              path: '/renamed.txt',
              objectId: 'obj',
              originalObjectId: 'obj',
            },
            originalPath: '/original.txt',
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation(() => Promise.resolve(toStream('same\ncontent\n'))),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files).toEqual([
      {
        path: '/renamed.txt',
        changeType: 'rename',
        originalPath: '/original.txt',
      },
    ]);
    expect(result.files[0].changes).toBeUndefined();
    // Same object on both sides: no blob fetch is needed
    expect(gitApi.getBlobContent).not.toHaveBeenCalled();
  });

  test('should mark binary files from contentMetadata without fetching blobs', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/image.png',
              objectId: 'new',
              originalObjectId: 'old',
              contentMetadata: { isBinary: true },
            },
          },
        ],
      }),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files).toEqual([
      { path: '/image.png', changeType: 'edit', binary: true },
    ]);
    expect(gitApi.getBlobContent).not.toHaveBeenCalled();
  });

  test('should mark a deleted binary by NUL sniff on the old side', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Delete,
            item: { path: '/blob.bin', originalObjectId: 'old' },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(
            toStream(sha === 'old' ? Buffer.from([1, 0, 3, 4]) : ''),
          ),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files).toEqual([
      { path: '/blob.bin', changeType: 'delete', binary: true },
    ]);
  });

  test('should mark a new binary by NUL sniff on the new side', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Add,
            item: { path: '/data.bin', objectId: 'new' },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(
            toStream(sha === 'new' ? Buffer.from([0, 0, 0, 0]) : ''),
          ),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files).toEqual([
      { path: '/data.bin', changeType: 'add', binary: true },
    ]);
  });

  test('should filter folder and changeType None entries', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: { path: '/dir', isFolder: true },
          },
          {
            changeTrackingId: 2,
            changeType: VersionControlChangeType.None,
            item: { path: '/none.txt' },
          },
          {
            changeTrackingId: 3,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/file.txt',
              objectId: 'new',
              originalObjectId: 'old',
            },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(toStream(sha === 'new' ? 'a\n' : 'b\n')),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files).toEqual([
      {
        path: '/file.txt',
        changeType: 'edit',
        changes: [
          { oldLine: 1, oldText: 'b' },
          { newLine: 1, newText: 'a' },
        ],
      },
    ]);
  });

  test('should truncate per-file changes at the per-file limit', async () => {
    const lineCount = 1005;
    const oldContent =
      Array.from({ length: lineCount }, (_, i) => `old${i + 1}`).join('\n') +
      '\n';
    const newContent =
      Array.from({ length: lineCount }, (_, i) => `new${i + 1}`).join('\n') +
      '\n';
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/big.txt',
              objectId: 'new',
              originalObjectId: 'old',
            },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(toStream(sha === 'new' ? newContent : oldContent)),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files[0].truncated).toBe(true);
    expect(result.files[0].changes).toHaveLength(1000);
    expect(result.truncationNote).toContain('1 file(s) truncated');
    expect(result.truncationNote).not.toContain('omitted');
  });

  test('should omit files past the total budget and keep their originalPath', async () => {
    const lineCount = 1005;
    const contents: Record<string, { old: string; new: string }> = {};
    for (const name of ['a', 'b']) {
      contents[name] = {
        old:
          Array.from(
            { length: lineCount },
            (_, i) => `${name}old${i + 1}`,
          ).join('\n') + '\n',
        new:
          Array.from(
            { length: lineCount },
            (_, i) => `${name}new${i + 1}`,
          ).join('\n') + '\n',
      };
    }
    // Small valid content for the omitted file: its blob is fetched
    // speculatively by the prefetch window (see the assertion below)
    contents.c = { old: 'c-old\n', new: 'c-new\n' };
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/a.txt',
              objectId: 'aNew',
              originalObjectId: 'aOld',
            },
          },
          {
            changeTrackingId: 2,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/b.txt',
              objectId: 'bNew',
              originalObjectId: 'bOld',
            },
          },
          {
            changeTrackingId: 3,
            changeType: VersionControlChangeType.Rename,
            item: { path: '/c.txt', objectId: 'cObj' },
            originalPath: '/c-old.txt',
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) => {
          const name = sha[0];
          const file = contents[name];
          return Promise.resolve(
            toStream(sha.endsWith('New') ? file.new : file.old),
          );
        }),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files).toHaveLength(3);
    expect(result.files[0].changes).toHaveLength(1000);
    expect(result.files[0].truncated).toBe(true);
    expect(result.files[1].changes).toHaveLength(1000);
    expect(result.files[1].truncated).toBe(true);
    expect(result.files[2]).toEqual({
      path: '/c.txt',
      changeType: 'rename',
      originalPath: '/c-old.txt',
      omitted: true,
    });
    expect(result.truncationNote).toContain('2 file(s) truncated');
    expect(result.truncationNote).toContain('1 file(s) omitted');
    // Omitted files may be expanded speculatively: the prefetch window
    // runs ahead of the budget, so the omitted file's blob is fetched too
    // (its changes are discarded). It has no originalObjectId, so only
    // one of the two blob calls is made for it
    expect(gitApi.getBlobContent).toHaveBeenCalledTimes(5);
  });

  test('should truncate a file against the remaining total budget', async () => {
    // Files with 600, 600 and 900 change lines: the first two fit within
    // the total budget of 2000, the third is cut to the remaining 800
    // even though the per-file limit of 1000 is not exceeded
    const makeContents = (name: string, lineCount: number) => ({
      old:
        Array.from({ length: lineCount }, (_, i) => `${name}old${i + 1}`).join(
          '\n',
        ) + '\n',
      new:
        Array.from({ length: lineCount }, (_, i) => `${name}new${i + 1}`).join(
          '\n',
        ) + '\n',
    });
    const contents: Record<string, { old: string; new: string }> = {
      a: makeContents('a', 300),
      b: makeContents('b', 300),
      c: makeContents('c', 450),
    };
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/a.txt',
              objectId: 'aNew',
              originalObjectId: 'aOld',
            },
          },
          {
            changeTrackingId: 2,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/b.txt',
              objectId: 'bNew',
              originalObjectId: 'bOld',
            },
          },
          {
            changeTrackingId: 3,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/c.txt',
              objectId: 'cNew',
              originalObjectId: 'cOld',
            },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) => {
          const name = sha[0];
          return Promise.resolve(
            toStream(
              sha.endsWith('New') ? contents[name].new : contents[name].old,
            ),
          );
        }),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files[0].changes).toHaveLength(600);
    expect(result.files[0].truncated).toBeUndefined();
    expect(result.files[1].changes).toHaveLength(600);
    expect(result.files[1].truncated).toBeUndefined();
    expect(result.files[2].changes).toHaveLength(800);
    expect(result.files[2].truncated).toBe(true);
    expect(result.truncationNote).toBe(
      '1 file(s) truncated (total limit of 2000 change lines reached)',
    );
  });

  test('should preserve CRLF line endings in line text', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/file.txt',
              objectId: 'new',
              originalObjectId: 'old',
            },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(
            toStream(sha === 'new' ? 'a\r\nB\r\n' : 'a\r\nb\r\n'),
          ),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files[0].changes).toEqual([
      { oldLine: 2, oldText: 'b\r' },
      { newLine: 2, newText: 'B\r' },
    ]);
  });

  test('should not count no-newline markers', async () => {
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [
          {
            changeTrackingId: 1,
            changeType: VersionControlChangeType.Edit,
            item: {
              path: '/file.txt',
              objectId: 'new',
              originalObjectId: 'old',
            },
          },
        ],
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation((_repo: string, sha: string) =>
          Promise.resolve(toStream(sha === 'new' ? 'x\nY\n' : 'x\ny')),
        ),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(result.files[0].changes).toEqual([
      { oldLine: 2, oldText: 'y' },
      { newLine: 2, newText: 'Y' },
    ]);
  });

  test('should follow nextSkip/nextTop pagination and deduplicate entries', async () => {
    const entryA = {
      changeTrackingId: 1,
      changeType: VersionControlChangeType.Edit,
      item: { path: '/a.txt', objectId: 'a', originalObjectId: 'a0' },
    };
    const entryB = {
      changeTrackingId: 2,
      changeType: VersionControlChangeType.Edit,
      item: { path: '/b.txt', objectId: 'b', originalObjectId: 'b0' },
    };
    const entryC = {
      changeTrackingId: 3,
      changeType: VersionControlChangeType.Edit,
      item: { path: '/c.txt', objectId: 'c', originalObjectId: 'c0' },
    };
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest
        .fn()
        .mockImplementation(
          (
            _repo: string,
            _pr: number,
            _iter: number,
            _p: string,
            _top?: number,
            skip?: number,
          ) => {
            if (skip === undefined) {
              return Promise.resolve({
                changeEntries: [entryA, entryB],
                nextSkip: 2,
                nextTop: 10,
              });
            }
            return Promise.resolve({
              changeEntries: [entryB, entryC],
              nextSkip: 0,
              nextTop: 0,
            });
          },
        ),
      getBlobContent: jest
        .fn()
        .mockImplementation(() => Promise.resolve(toStream(''))),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(gitApi.getPullRequestIterationChanges).toHaveBeenCalledTimes(2);
    expect(result.files.map((file) => file.path)).toEqual([
      '/a.txt',
      '/b.txt',
      '/c.txt',
    ]);
    expect(result.nextSkip).toBeUndefined();
  });

  test('should stop paging when nextSkip stops progressing', async () => {
    const entryA = {
      changeTrackingId: 1,
      changeType: VersionControlChangeType.Edit,
      item: { path: '/a.txt', objectId: 'a', originalObjectId: 'a0' },
    };
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockResolvedValue({
        changeEntries: [entryA],
        nextSkip: 5,
        nextTop: 10,
      }),
      getBlobContent: jest
        .fn()
        .mockImplementation(() => Promise.resolve(toStream(''))),
    });

    const result = await getPullRequestChanges(
      makeConnection(gitApi),
      options(true),
    );

    expect(gitApi.getPullRequestIterationChanges).toHaveBeenCalledTimes(2);
    expect(result.files.map((file) => file.path)).toEqual(['/a.txt']);
    expect(result.nextSkip).toBe(5);
    expect(result.nextTop).toBe(10);
  });

  test('should stop paging at the page cap', async () => {
    let call = 0;
    const gitApi = makeGitApi({
      getPullRequestIterationChanges: jest.fn().mockImplementation(() => {
        call += 1;
        return Promise.resolve({
          changeEntries: [],
          nextSkip: call * 10,
          nextTop: call * 10,
        });
      }),
    });

    await getPullRequestChanges(makeConnection(gitApi), options(true));

    expect(gitApi.getPullRequestIterationChanges).toHaveBeenCalledTimes(100);
  });
});
