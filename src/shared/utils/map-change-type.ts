import { VersionControlChangeType } from 'azure-devops-node-api/interfaces/GitInterfaces';

/**
 * VersionControlChangeType is a flags enum (Add=1, Edit=2, Encoding=4,
 * Rename=8, ..., Property=4096), so combined values must be decomposed
 * into their bits instead of matching the exact number.
 */
const CHANGE_TYPE_BIT_NAMES: [number, string][] = [
  [VersionControlChangeType.Add, 'add'],
  [VersionControlChangeType.Edit, 'edit'],
  [VersionControlChangeType.Encoding, 'encoding'],
  [VersionControlChangeType.Rename, 'rename'],
  [VersionControlChangeType.Delete, 'delete'],
  [VersionControlChangeType.Undelete, 'undelete'],
  [VersionControlChangeType.Branch, 'branch'],
  [VersionControlChangeType.Merge, 'merge'],
  [VersionControlChangeType.Lock, 'lock'],
  [VersionControlChangeType.Rollback, 'rollback'],
  [VersionControlChangeType.SourceRename, 'sourceRename'],
  [VersionControlChangeType.TargetRename, 'targetRename'],
  [VersionControlChangeType.Property, 'property'],
];

/**
 * Map a (possibly combined) VersionControlChangeType value to its
 * pipe-joined name; 0 maps to 'none', unknown bits to 'unknown'
 */
export function mapChangeType(changeType?: number): string {
  if (changeType === undefined || changeType === null) {
    return 'unknown';
  }
  if (changeType === VersionControlChangeType.None) {
    return 'none';
  }
  const names: string[] = [];
  let remainder = changeType;
  for (const [bit, name] of CHANGE_TYPE_BIT_NAMES) {
    if (changeType & bit) {
      names.push(name);
      remainder &= ~bit;
    }
  }
  if (remainder !== 0) {
    names.push('unknown');
  }
  return names.join('|');
}
