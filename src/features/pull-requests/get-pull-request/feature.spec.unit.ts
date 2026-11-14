import { WebApi } from 'azure-devops-node-api';
import { getPullRequest } from './feature';
import { AzureDevOpsResourceNotFoundError } from '../../../shared/errors';

describe('getPullRequest', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  test('should return pull request by id', async () => {
    const mockPullRequest = { pullRequestId: 42, title: 'PR 42' };

    const mockGitApi = {
      getPullRequestById: jest.fn().mockResolvedValue(mockPullRequest),
    };

    const mockConnection: any = {
      getGitApi: jest.fn().mockResolvedValue(mockGitApi),
    };

    const result = await getPullRequest(mockConnection as WebApi, {
      projectId: 'test-project',
      pullRequestId: 42,
    });

    expect(result).toEqual(mockPullRequest);
    expect(mockGitApi.getPullRequestById).toHaveBeenCalledWith(
      42,
      'test-project',
    );
  });

  test('should compact identity fields in createdBy, closedBy and reviewers', async () => {
    const fullIdentity = {
      displayName: 'Test User',
      url: 'http://server/_apis/Identities/11111111-2222-3333-4444-555555555555',
      _links: {
        avatar: {
          href: 'http://server/_apis/GraphProfile/MemberAvatars/win.abc',
        },
      },
      id: '11111111-2222-3333-4444-555555555555',
      uniqueName: 'TESTDOMAIN\\TestUser',
      imageUrl: 'http://server/_api/_common/identityImage?id=11111111',
      descriptor: 'win.abc',
    };

    const mockPullRequest = {
      pullRequestId: 42,
      title: 'PR 42',
      createdBy: fullIdentity,
      closedBy: fullIdentity,
      reviewers: [
        {
          ...fullIdentity,
          reviewerUrl: 'http://server/_apis/git/.../reviewers/11111111',
          vote: 10,
          isRequired: true,
          votedFor: [{ ...fullIdentity, vote: 0, isContainer: true }],
        },
      ],
    };

    const mockGitApi = {
      getPullRequestById: jest.fn().mockResolvedValue(mockPullRequest),
    };

    const mockConnection: any = {
      getGitApi: jest.fn().mockResolvedValue(mockGitApi),
    };

    const result = await getPullRequest(mockConnection as WebApi, {
      projectId: 'test-project',
      pullRequestId: 42,
    });

    expect(result.createdBy).toEqual({
      id: '11111111-2222-3333-4444-555555555555',
      displayName: 'Test User',
      uniqueName: 'TESTDOMAIN\\TestUser',
    });
    expect(result.closedBy).toEqual(result.createdBy);
    expect(result.reviewers).toEqual([
      {
        id: '11111111-2222-3333-4444-555555555555',
        displayName: 'Test User',
        uniqueName: 'TESTDOMAIN\\TestUser',
        vote: 10,
        isRequired: true,
        votedFor: [
          {
            id: '11111111-2222-3333-4444-555555555555',
            displayName: 'Test User',
            uniqueName: 'TESTDOMAIN\\TestUser',
            vote: 0,
            isContainer: true,
          },
        ],
      },
    ]);
  });

  test('should throw resource not found error when pull request is not found', async () => {
    const mockGitApi = {
      getPullRequestById: jest.fn().mockResolvedValue(undefined),
    };

    const mockConnection: any = {
      getGitApi: jest.fn().mockResolvedValue(mockGitApi),
    };

    await expect(
      getPullRequest(mockConnection as WebApi, {
        projectId: 'test-project',
        pullRequestId: 42,
      }),
    ).rejects.toBeInstanceOf(AzureDevOpsResourceNotFoundError);
  });
});
