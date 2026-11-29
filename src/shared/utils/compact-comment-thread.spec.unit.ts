import {
  CommentType,
  GitPullRequestCommentThread,
} from 'azure-devops-node-api/interfaces/GitInterfaces';
import {
  isSystemCommentThread,
  projectCommentThread,
} from './compact-comment-thread';

const fullIdentity = {
  displayName: 'Test User',
  url: 'http://server/_apis/Identities/11111111-2222-3333-4444-555555555555',
  _links: {
    avatar: { href: 'http://server/_apis/GraphProfile/MemberAvatars/win.abc' },
  },
  id: '11111111-2222-3333-4444-555555555555',
  uniqueName: 'TESTDOMAIN\\TestUser',
  imageUrl: 'http://server/_api/_common/identityImage?id=11111111',
  descriptor: 'win.abc',
};

const compactIdentity = {
  id: '11111111-2222-3333-4444-555555555555',
  displayName: 'Test User',
  uniqueName: 'TESTDOMAIN\\TestUser',
};

function makeFileThread() {
  return {
    id: 658703,
    status: 2, // Fixed
    publishedDate: new Date('2026-11-25T11:25:15.320Z'),
    lastUpdatedDate: new Date('2026-11-29T12:55:49.663Z'),
    threadContext: {
      filePath:
        '/src/UI/aurora-pos-cafe-gui/components/button/button.component.ts',
      leftFileStart: { line: 56, offset: 3 },
      rightFileStart: { line: 56, offset: 3 },
      rightFileEnd: { line: 56, offset: 24 },
      iterationContext: {
        firstComparingIteration: 2,
        secondComparingIteration: 2,
      },
      changeTrackingId: 12,
    },
    pullRequestThreadContext: {
      iterationContext: {
        firstComparingIteration: 2,
        secondComparingIteration: 2,
      },
      changeTrackingId: 12,
    },
    comments: [
      {
        id: 1,
        parentCommentId: 0,
        author: fullIdentity,
        content: 'Should we drop this log?',
        publishedDate: new Date('2026-11-25T11:25:15.320Z'),
        lastUpdatedDate: new Date('2026-11-25T11:25:15.320Z'),
        lastContentUpdatedDate: new Date('2026-11-25T11:25:15.320Z'),
        commentType: CommentType.Text,
        usersLiked: [],
        _links: {
          self: { href: 'http://server/_apis/git/.../comments/1' },
        },
      },
      {
        id: 2,
        parentCommentId: 1,
        author: { displayName: 'Jane Smith', id: '22222222' },
        content: 'OK, will remove',
        publishedDate: new Date('2026-11-29T12:55:49.663Z'),
        commentType: CommentType.Text,
      },
    ],
    properties: {
      'Microsoft.TeamFoundation.Discussion.UniqueID': {
        $type: 'System.String',
        $value: '12345678-1234-1234-1234-1234567890ab',
      },
    },
    identities: { '1': fullIdentity },
    isDeleted: false,
    _links: {
      self: { href: 'http://server/_apis/git/.../threads/658703' },
    },
  } as GitPullRequestCommentThread;
}

function makeSystemThread() {
  return {
    id: 658600,
    publishedDate: new Date('2026-11-25T07:32:03.767Z'),
    lastUpdatedDate: new Date('2026-11-25T07:32:03.767Z'),
    comments: [
      {
        id: 1,
        parentCommentId: 0,
        author: { displayName: 'Microsoft.TeamFoundation.System' },
        content:
          'The reference refs/heads/task/123456-example-task was updated.',
        publishedDate: new Date('2026-11-25T07:32:03.767Z'),
        lastContentUpdatedDate: new Date('2026-11-25T07:32:03.767Z'),
        commentType: CommentType.System,
        usersLiked: [],
        _links: { self: { href: 'http://server/_apis/git/.../comments/1' } },
      },
    ],
    properties: {
      CodeReviewThreadType: { $type: 'System.String', $value: 'RefUpdate' },
      CodeReviewRefName: {
        $type: 'System.String',
        $value: 'refs/heads/task/123456-example-task',
      },
    },
    identities: {
      '1': {
        id: '11111111-2222-3333-4444-555555555555',
        displayName: 'Test User',
      },
    },
    isDeleted: false,
    _links: { self: { href: 'http://server/_apis/git/.../threads/658600' } },
  } as GitPullRequestCommentThread;
}

describe('isSystemCommentThread', () => {
  test('detects a thread by the CodeReviewThreadType property', () => {
    expect(isSystemCommentThread(makeSystemThread())).toBe(true);
  });

  test('detects a thread with only System-typed comments', () => {
    const thread = {
      id: 1,
      comments: [
        { id: 1, commentType: CommentType.System, content: 'vote updated' },
      ],
    } as GitPullRequestCommentThread;
    expect(isSystemCommentThread(thread)).toBe(true);
  });

  test('does not treat a thread with a text reply as system', () => {
    const thread = {
      id: 1,
      comments: [
        { id: 1, commentType: CommentType.System, content: 'voted 10' },
        { id: 2, commentType: CommentType.Text, content: 'thanks, done' },
      ],
      properties: {
        CodeReviewThreadType: { $type: 'System.String', $value: 'VoteUpdate' },
      },
    } as GitPullRequestCommentThread;
    expect(isSystemCommentThread(thread)).toBe(false);
  });

  test('does not treat a file thread as system', () => {
    expect(isSystemCommentThread(makeFileThread())).toBe(false);
  });

  test('does not treat a thread without comments as system', () => {
    expect(isSystemCommentThread({ id: 1, comments: undefined })).toBe(false);
  });

  test('treats a marked thread without comments as system', () => {
    const thread = {
      id: 1,
      comments: undefined,
      properties: {
        CodeReviewThreadType: { $type: 'System.String', $value: 'RefUpdate' },
      },
    } as GitPullRequestCommentThread;
    expect(isSystemCommentThread(thread)).toBe(true);
  });
});

describe('projectCommentThread', () => {
  test('keeps only the compact fields', () => {
    const projected = projectCommentThread(makeFileThread());

    expect(projected).toEqual({
      id: 658703,
      status: 'fixed',
      publishedDate: new Date('2026-11-25T11:25:15.320Z'),
      filePath:
        '/src/UI/aurora-pos-cafe-gui/components/button/button.component.ts',
      leftFileStart: { line: 56, offset: 3 },
      rightFileStart: { line: 56, offset: 3 },
      rightFileEnd: { line: 56, offset: 24 },
      comments: [
        {
          id: 1,
          author: compactIdentity,
          content: 'Should we drop this log?',
          publishedDate: new Date('2026-11-25T11:25:15.320Z'),
          commentType: 'text',
        },
        {
          id: 2,
          parentCommentId: 1,
          author: { id: '22222222', displayName: 'Jane Smith' },
          content: 'OK, will remove',
          publishedDate: new Date('2026-11-29T12:55:49.663Z'),
          commentType: 'text',
        },
      ],
    });
  });

  test('drops _links, properties, identities, usersLiked and update dates', () => {
    const projected = projectCommentThread(makeFileThread());

    expect(projected).not.toHaveProperty('_links');
    expect(projected).not.toHaveProperty('properties');
    expect(projected).not.toHaveProperty('identities');
    expect(projected).not.toHaveProperty('pullRequestThreadContext');
    expect(projected).not.toHaveProperty('lastUpdatedDate');
    expect(projected.comments![0]).not.toHaveProperty('_links');
    expect(projected.comments![0]).not.toHaveProperty('usersLiked');
    expect(projected.comments![0]).not.toHaveProperty('lastUpdatedDate');
    expect(projected.comments![0]).not.toHaveProperty('lastContentUpdatedDate');
  });

  test('omits null fields and empty collections', () => {
    const thread = {
      id: 1,
      status: 4, // Closed
      publishedDate: new Date('2026-01-01T00:00:00.000Z'),
      comments: undefined,
    } as GitPullRequestCommentThread;

    expect(projectCommentThread(thread)).toEqual({
      id: 1,
      status: 'closed',
      publishedDate: new Date('2026-01-01T00:00:00.000Z'),
    });
  });

  test('omits leftFileEnd when it is not set', () => {
    const thread = {
      id: 1,
      threadContext: {
        filePath: '/src/app.ts',
        rightFileStart: { line: 10, offset: 5 },
        rightFileEnd: { line: 10, offset: 15 },
      },
    } as GitPullRequestCommentThread;

    expect(projectCommentThread(thread)).toEqual({
      id: 1,
      filePath: '/src/app.ts',
      rightFileStart: { line: 10, offset: 5 },
      rightFileEnd: { line: 10, offset: 15 },
    });
  });

  test('keeps isDeleted only when it is true', () => {
    const deleted = {
      id: 1,
      isDeleted: true,
      comments: [{ id: 1, content: 'gone', isDeleted: true }],
    } as GitPullRequestCommentThread;

    expect(projectCommentThread(deleted)).toEqual({
      id: 1,
      comments: [
        {
          id: 1,
          content: 'gone',
          isDeleted: true,
        },
      ],
      isDeleted: true,
    });
  });

  test('does not drop a thread with all-empty comments', () => {
    const thread = {
      id: 1,
      comments: [{}],
    } as GitPullRequestCommentThread;

    expect(projectCommentThread(thread)).toEqual({ id: 1 });
  });
});
