import { WebApi } from 'azure-devops-node-api';
import { CommentType } from 'azure-devops-node-api/interfaces/GitInterfaces';
import { getPullRequestComments } from './feature';
import { GitPullRequestCommentThread } from 'azure-devops-node-api/interfaces/GitInterfaces';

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

function makeFileThread() {
  return {
    id: 1,
    status: 2, // Fixed
    publishedDate: new Date('2026-11-25T11:25:15.320Z'),
    lastUpdatedDate: new Date('2026-11-29T12:55:49.663Z'),
    threadContext: {
      filePath: '/src/app.ts',
      rightFileStart: { line: 10, offset: 5 },
      rightFileEnd: { line: 10, offset: 15 },
      iterationContext: {
        firstComparingIteration: 2,
        secondComparingIteration: 2,
      },
      changeTrackingId: 12,
    },
    comments: [
      {
        id: 100,
        parentCommentId: 0,
        content: 'This code needs refactoring',
        commentType: CommentType.Text,
        author: fullIdentity,
        publishedDate: new Date('2026-11-25T11:25:15.320Z'),
        lastContentUpdatedDate: new Date('2026-11-25T11:25:15.320Z'),
        usersLiked: [fullIdentity],
        _links: { self: { href: 'http://server/_apis/git/.../comments/100' } },
      },
      {
        id: 101,
        parentCommentId: 100,
        content: 'I agree, will update',
        commentType: CommentType.Text,
        author: { displayName: 'Another User', id: 'another-user-id' },
        publishedDate: new Date('2026-11-29T12:55:49.663Z'),
      },
    ],
    identities: { '1': fullIdentity },
    isDeleted: false,
    _links: { self: { href: 'http://server/_apis/git/.../threads/1' } },
  } as GitPullRequestCommentThread;
}

function makeSystemThread() {
  return {
    id: 2,
    publishedDate: new Date('2026-11-25T07:32:03.767Z'),
    lastUpdatedDate: new Date('2026-11-25T07:32:03.767Z'),
    comments: [
      {
        id: 1,
        parentCommentId: 0,
        content:
          'The reference refs/heads/task/123456-example-task was updated.',
        commentType: CommentType.System,
        author: { displayName: 'Microsoft.TeamFoundation.System' },
        publishedDate: new Date('2026-11-25T07:32:03.767Z'),
        usersLiked: [],
      },
    ],
    properties: {
      CodeReviewThreadType: { $type: 'System.String', $value: 'RefUpdate' },
    },
    identities: {
      '1': {
        id: '11111111-2222-3333-4444-555555555555',
        displayName: 'Test User',
      },
    },
    isDeleted: false,
    _links: { self: { href: 'http://server/_apis/git/.../threads/2' } },
  } as GitPullRequestCommentThread;
}

function makeConnection(threads: GitPullRequestCommentThread[]) {
  const mockGitApi = {
    getThreads: jest.fn().mockResolvedValue(threads),
    getPullRequestThread: jest.fn(),
  };

  const mockConnection: any = {
    getGitApi: jest.fn().mockResolvedValue(mockGitApi),
  };

  return { mockGitApi, mockConnection };
}

describe('getPullRequestComments', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  test('should return compact threads with file path and line positions on the thread', async () => {
    const { mockConnection, mockGitApi } = makeConnection([makeFileThread()]);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
      },
    );

    expect(result).toEqual([
      {
        id: 1,
        status: 'fixed',
        publishedDate: new Date('2026-11-25T11:25:15.320Z'),
        filePath: '/src/app.ts',
        rightFileStart: { line: 10, offset: 5 },
        rightFileEnd: { line: 10, offset: 15 },
        comments: [
          {
            id: 100,
            author: {
              id: '11111111-2222-3333-4444-555555555555',
              displayName: 'Test User',
              uniqueName: 'TESTDOMAIN\\TestUser',
            },
            content: 'This code needs refactoring',
            publishedDate: new Date('2026-11-25T11:25:15.320Z'),
            commentType: 'text',
          },
          {
            id: 101,
            parentCommentId: 100,
            author: { id: 'another-user-id', displayName: 'Another User' },
            content: 'I agree, will update',
            publishedDate: new Date('2026-11-29T12:55:49.663Z'),
            commentType: 'text',
          },
        ],
      },
    ]);

    expect(mockGitApi.getThreads).toHaveBeenCalledTimes(1);
    expect(mockGitApi.getThreads).toHaveBeenCalledWith(
      'test-repo',
      123,
      'test-project',
      undefined,
      undefined,
    );
    expect(mockGitApi.getPullRequestThread).not.toHaveBeenCalled();
  });

  test('should drop _links, properties, identities, usersLiked and update dates by default', async () => {
    const { mockConnection } = makeConnection([makeFileThread()]);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
      },
    );

    const thread = result[0] as Record<string, unknown>;
    expect(thread).not.toHaveProperty('_links');
    expect(thread).not.toHaveProperty('properties');
    expect(thread).not.toHaveProperty('identities');
    expect(thread).not.toHaveProperty('lastUpdatedDate');
    expect(thread).not.toHaveProperty('threadContext');
    expect(thread).not.toHaveProperty('pullRequestThreadContext');

    (thread.comments as Record<string, unknown>[]).forEach((comment) => {
      expect(comment).not.toHaveProperty('_links');
      expect(comment).not.toHaveProperty('usersLiked');
      expect(comment).not.toHaveProperty('lastUpdatedDate');
      expect(comment).not.toHaveProperty('lastContentUpdatedDate');
    });
  });

  test('should exclude system threads by default', async () => {
    const fileThread = makeFileThread();
    const { mockConnection } = makeConnection([makeSystemThread(), fileThread]);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
      },
    );

    expect(result).toHaveLength(1);
    expect((result[0] as { id?: number }).id).toBe(1);
  });

  test('should include system threads with includeSystem', async () => {
    const { mockConnection } = makeConnection([
      makeSystemThread(),
      makeFileThread(),
    ]);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
        includeSystem: true,
      },
    );

    expect(result).toHaveLength(2);
    expect((result[0] as { id?: number }).id).toBe(2);
    expect(
      (result[0] as { comments?: { content?: string }[] }).comments?.[0]
        ?.content,
    ).toMatch(/was updated/);
  });

  test('should apply top after filtering system threads', async () => {
    const { mockConnection } = makeConnection([
      { ...makeSystemThread(), id: 10 },
      { ...makeSystemThread(), id: 11 },
      makeFileThread(),
    ]);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
        top: 1,
      },
    );

    expect(result).toHaveLength(1);
    expect((result[0] as { id?: number }).id).toBe(1);
  });

  test('should return raw thread payloads unchanged with includeDetails', async () => {
    const fileThread = makeFileThread();
    const systemThread = makeSystemThread();
    const { mockConnection } = makeConnection([fileThread, systemThread]);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
        includeDetails: true,
      },
    );

    expect(result).toEqual([fileThread, systemThread]);
    expect(result[0]).toBe(fileThread);
    expect(result[1]).toBe(systemThread);
  });

  test('should apply top to raw payloads with includeDetails', async () => {
    const { mockConnection } = makeConnection([
      makeSystemThread(),
      makeFileThread(),
    ]);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
        includeDetails: true,
        top: 1,
      },
    );

    expect(result).toHaveLength(1);
    expect((result[0] as { id?: number }).id).toBe(2);
  });

  test('should return a specific comment thread when threadId is provided', async () => {
    const threadId = 42;
    const thread = {
      id: threadId,
      status: 1, // Active
      threadContext: {
        filePath: '/src/utils.ts',
        rightFileStart: { line: 15, offset: 1 },
      },
      comments: [
        {
          id: 100,
          content: 'Specific comment',
          commentType: CommentType.Text,
          author: { displayName: 'Test User', id: 'test-user-id' },
          publishedDate: new Date('2026-11-25T11:25:15.320Z'),
        },
      ],
    } as GitPullRequestCommentThread;

    const { mockGitApi, mockConnection } = makeConnection([]);
    mockGitApi.getPullRequestThread = jest.fn().mockResolvedValue(thread);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
        threadId,
      },
    );

    expect(result).toEqual([
      {
        id: threadId,
        status: 'active',
        filePath: '/src/utils.ts',
        rightFileStart: { line: 15, offset: 1 },
        comments: [
          {
            id: 100,
            author: { id: 'test-user-id', displayName: 'Test User' },
            content: 'Specific comment',
            publishedDate: new Date('2026-11-25T11:25:15.320Z'),
            commentType: 'text',
          },
        ],
      },
    ]);

    expect(mockGitApi.getPullRequestThread).toHaveBeenCalledTimes(1);
    expect(mockGitApi.getPullRequestThread).toHaveBeenCalledWith(
      'test-repo',
      123,
      threadId,
      'test-project',
    );
    expect(mockGitApi.getThreads).not.toHaveBeenCalled();
  });

  test('should not filter a system thread requested by threadId', async () => {
    const systemThread = { ...makeSystemThread(), id: 99 };
    const { mockGitApi, mockConnection } = makeConnection([]);
    mockGitApi.getPullRequestThread = jest.fn().mockResolvedValue(systemThread);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
        threadId: 99,
      },
    );

    expect(result).toHaveLength(1);
    expect((result[0] as { id?: number }).id).toBe(99);
  });

  test('should handle comments without thread context', async () => {
    const thread = {
      id: 1,
      status: 1, // Active
      comments: [
        {
          id: 100,
          content: 'General comment',
          commentType: CommentType.Text,
          author: { displayName: 'Test User', id: 'test-user-id' },
          publishedDate: new Date('2026-11-25T11:25:15.320Z'),
        },
      ],
    } as GitPullRequestCommentThread;

    const { mockConnection } = makeConnection([thread]);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
      },
    );

    expect(result).toHaveLength(1);
    expect((result[0] as { status?: string }).status).toBe('active');
    expect(result[0]).not.toHaveProperty('filePath');
    expect(result[0]).not.toHaveProperty('rightFileStart');
  });

  test('should keep leftFileStart when rightFileStart is not available', async () => {
    const thread = {
      id: 1,
      status: 1,
      threadContext: {
        filePath: '/src/app.ts',
        leftFileStart: { line: 5, offset: 1 },
      },
      comments: [
        {
          id: 100,
          content: 'Comment on deleted line',
          commentType: CommentType.CodeChange,
          author: { displayName: 'Test User', id: 'test-user-id' },
        },
      ],
    } as GitPullRequestCommentThread;

    const { mockConnection } = makeConnection([thread]);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
      },
    );

    expect(result).toEqual([
      {
        id: 1,
        status: 'active',
        filePath: '/src/app.ts',
        leftFileStart: { line: 5, offset: 1 },
        comments: [
          {
            id: 100,
            author: { id: 'test-user-id', displayName: 'Test User' },
            content: 'Comment on deleted line',
            commentType: 'codechange',
          },
        ],
      },
    ]);
  });

  test('should handle pagination when top parameter is provided', async () => {
    const threads = [1, 2, 3].map((id) => ({
      ...makeFileThread(),
      id,
      threadContext: { filePath: `/src/file${id}.ts` },
      comments: [{ id: 100 + id, content: `Comment ${id}` }],
    })) as GitPullRequestCommentThread[];
    const { mockConnection } = makeConnection(threads);

    const result = await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
        top: 2,
      },
    );

    expect(result).toHaveLength(2);
    expect((result[0] as { id?: number }).id).toBe(1);
    expect((result[1] as { id?: number }).id).toBe(2);
    expect(
      (result[0] as { comments?: { id?: number }[] }).comments?.[0]?.id,
    ).toBe(101);
  });

  test('should pass includeDeleted to the API', async () => {
    const { mockGitApi, mockConnection } = makeConnection([]);

    await getPullRequestComments(
      mockConnection as WebApi,
      'test-project',
      'test-repo',
      123,
      {
        projectId: 'test-project',
        repositoryId: 'test-repo',
        pullRequestId: 123,
        includeDeleted: true,
      },
    );

    expect(mockGitApi.getThreads).toHaveBeenCalledWith(
      'test-repo',
      123,
      'test-project',
      undefined,
      1,
    );
  });

  test('should handle error when API call fails', async () => {
    const errorMessage = 'API error';
    const mockGitApi = {
      getThreads: jest.fn().mockRejectedValue(new Error(errorMessage)),
    };

    const mockConnection: any = {
      getGitApi: jest.fn().mockResolvedValue(mockGitApi),
    };

    await expect(
      getPullRequestComments(
        mockConnection as WebApi,
        'test-project',
        'test-repo',
        123,
        {
          projectId: 'test-project',
          repositoryId: 'test-repo',
          pullRequestId: 123,
        },
      ),
    ).rejects.toThrow(`Failed to get pull request comments: ${errorMessage}`);
  });
});
