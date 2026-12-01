import { VersionControlChangeType } from 'azure-devops-node-api/interfaces/GitInterfaces';
import {
  hasNulByte,
  hunksToChangeLines,
  isBinaryContentEntry,
  isFolderChangeEntry,
  projectFileEntry,
} from './compact-pull-request-changes';
import { mapChangeType } from './map-change-type';

describe('mapChangeType', () => {
  it('should map 0 to none', () => {
    expect(mapChangeType(VersionControlChangeType.None)).toBe('none');
  });

  it('should map single bits to their names', () => {
    expect(mapChangeType(VersionControlChangeType.Add)).toBe('add');
    expect(mapChangeType(VersionControlChangeType.Edit)).toBe('edit');
  });

  it('should decompose combined bits into pipe-joined names', () => {
    expect(
      mapChangeType(
        VersionControlChangeType.Edit | VersionControlChangeType.Encoding,
      ),
    ).toBe('edit|encoding');
    expect(
      mapChangeType(
        VersionControlChangeType.Edit | VersionControlChangeType.Property,
      ),
    ).toBe('edit|property');
  });

  it('should flag unknown bits and keep the known ones', () => {
    expect(mapChangeType(VersionControlChangeType.Edit | 8192)).toBe(
      'edit|unknown',
    );
    expect(mapChangeType(8192)).toBe('unknown');
  });

  it('should expand All to every bit name', () => {
    expect(mapChangeType(VersionControlChangeType.All)).toBe(
      'add|edit|encoding|rename|delete|undelete|branch|merge|lock|rollback|sourceRename|targetRename|property',
    );
  });

  it('should map undefined to unknown', () => {
    expect(mapChangeType(undefined)).toBe('unknown');
  });
});

describe('isFolderChangeEntry', () => {
  it('should filter entries flagged as folders', () => {
    expect(
      isFolderChangeEntry({
        changeType: VersionControlChangeType.Edit,
        item: { path: '/folder', isFolder: true },
      }),
    ).toBe(true);
  });

  it('should filter entries without a path', () => {
    expect(
      isFolderChangeEntry({
        changeType: VersionControlChangeType.Edit,
        item: {},
      }),
    ).toBe(true);
  });

  it('should filter changeType None entries', () => {
    expect(
      isFolderChangeEntry({
        changeType: VersionControlChangeType.None,
        item: { path: '/whatever' },
      }),
    ).toBe(true);
  });

  it('should keep regular file entries', () => {
    expect(
      isFolderChangeEntry({
        changeType: VersionControlChangeType.Edit,
        item: { path: '/file.txt' },
      }),
    ).toBe(false);
  });

  it('should keep entries whose path is only carried by originalPath', () => {
    expect(
      isFolderChangeEntry({
        changeType: VersionControlChangeType.Delete,
        item: { objectId: 'obj' },
        originalPath: '/file.txt',
      }),
    ).toBe(false);
  });
});

describe('projectFileEntry', () => {
  it('should project path and change type', () => {
    expect(
      projectFileEntry({
        changeType: VersionControlChangeType.Edit,
        item: { path: '/src/app.ts' },
      }),
    ).toEqual({ path: '/src/app.ts', changeType: 'edit' });
  });

  it('should keep originalPath only when it differs from path', () => {
    expect(
      projectFileEntry({
        changeType: VersionControlChangeType.Rename,
        item: { path: '/new.txt' },
        originalPath: '/old.txt',
      }),
    ).toEqual({
      path: '/new.txt',
      changeType: 'rename',
      originalPath: '/old.txt',
    });
    expect(
      projectFileEntry({
        changeType: VersionControlChangeType.Edit,
        item: { path: '/a.txt' },
        originalPath: '/a.txt',
      }),
    ).toEqual({ path: '/a.txt', changeType: 'edit' });
  });
});

describe('hunksToChangeLines', () => {
  const hunk = (oldStart: number, newStart: number, lines: string[]) => ({
    oldStart,
    oldLines: 0,
    newStart,
    newLines: 0,
    lines,
  });

  it('should emit changed lines with counters advancing over context', () => {
    const lines = hunksToChangeLines([
      hunk(1, 1, ['-a', '+A', ' b', ' c', '-d', '+D', ' e']),
    ]);
    expect(lines).toEqual([
      { oldLine: 1, oldText: 'a' },
      { newLine: 1, newText: 'A' },
      { oldLine: 4, oldText: 'd' },
      { newLine: 4, newText: 'D' },
    ]);
  });

  it('should number lines across multiple hunks with unchanged context', () => {
    const lines = hunksToChangeLines([
      hunk(1, 1, ['-a', '+A', ' b', ' c', ' d', ' e', ' f', ' g', ' h', ' i']),
      hunk(11, 11, [
        ' j',
        ' k',
        '-l',
        '+L',
        ' m',
        ' n',
        ' o',
        ' p',
        ' q',
        ' r',
      ]),
    ]);
    expect(lines).toEqual([
      { oldLine: 1, oldText: 'a' },
      { newLine: 1, newText: 'A' },
      { oldLine: 13, oldText: 'l' },
      { newLine: 13, newText: 'L' },
    ]);
  });

  it('should number lines for a hunk starting mid-file', () => {
    const lines = hunksToChangeLines([
      hunk(8, 8, [' c', ' d', '-e', '+E', ' f']),
    ]);
    expect(lines).toEqual([
      { oldLine: 10, oldText: 'e' },
      { newLine: 10, newText: 'E' },
    ]);
  });

  it('should emit newLine/newText only for added lines', () => {
    const lines = hunksToChangeLines([hunk(1, 1, ['+first', '+second'])]);
    expect(lines).toEqual([
      { newLine: 1, newText: 'first' },
      { newLine: 2, newText: 'second' },
    ]);
  });

  it('should emit oldLine/oldText only for deleted lines', () => {
    const lines = hunksToChangeLines([hunk(1, 1, ['-first', '-second'])]);
    expect(lines).toEqual([
      { oldLine: 1, oldText: 'first' },
      { oldLine: 2, oldText: 'second' },
    ]);
  });

  it('should not count no-newline markers and not emit them', () => {
    const lines = hunksToChangeLines([
      hunk(1, 1, [' x', '-y', '\\ No newline at end of file', '+Y']),
    ]);
    expect(lines).toEqual([
      { oldLine: 2, oldText: 'y' },
      { newLine: 2, newText: 'Y' },
    ]);
  });

  it('should preserve CRLF line endings in line text', () => {
    const lines = hunksToChangeLines([
      hunk(1, 1, [' a\r', '-b\r', '+B\r', ' c\r']),
    ]);
    expect(lines).toEqual([
      { oldLine: 2, oldText: 'b\r' },
      { newLine: 2, newText: 'B\r' },
    ]);
  });

  it('should return an empty array for unchanged content', () => {
    expect(hunksToChangeLines([])).toEqual([]);
  });
});

describe('isBinaryContentEntry', () => {
  it('should detect binary and image content metadata', () => {
    expect(
      isBinaryContentEntry({
        changeType: VersionControlChangeType.Edit,
        item: { path: '/a.png', contentMetadata: { isImage: true } },
      }),
    ).toBe(true);
    expect(
      isBinaryContentEntry({
        changeType: VersionControlChangeType.Edit,
        item: { path: '/a.bin', contentMetadata: { isBinary: true } },
      }),
    ).toBe(true);
  });

  it('should not detect text or missing metadata', () => {
    expect(
      isBinaryContentEntry({
        changeType: VersionControlChangeType.Edit,
        item: { path: '/a.txt', contentMetadata: { isBinary: false } },
      }),
    ).toBe(false);
    expect(
      isBinaryContentEntry({
        changeType: VersionControlChangeType.Edit,
        item: { path: '/a.txt' },
      }),
    ).toBe(false);
  });
});

describe('hasNulByte', () => {
  it('should return false for empty buffers', () => {
    expect(hasNulByte(new Uint8Array([]))).toBe(false);
  });

  it('should detect NUL bytes', () => {
    expect(hasNulByte(new Uint8Array([0]))).toBe(true);
    expect(hasNulByte(new Uint8Array([1, 0, 3]))).toBe(true);
    expect(hasNulByte(Buffer.from('a\0b'))).toBe(true);
  });

  it('should not detect text content', () => {
    expect(hasNulByte(Buffer.from('plain text\nmore text'))).toBe(false);
  });

  it('should only sniff the first 8 KB', () => {
    const buffer = new Uint8Array(9000).fill(1);
    buffer[8999] = 0;
    expect(hasNulByte(buffer)).toBe(false);
  });
});
