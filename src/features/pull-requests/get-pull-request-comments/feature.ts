import { WebApi } from 'azure-devops-node-api';
import { AzureDevOpsError } from '../../../shared/errors';
import { GetPullRequestCommentsOptions } from '../types';
import { GitPullRequestCommentThread } from 'azure-devops-node-api/interfaces/GitInterfaces';
import {
  CompactCommentThread,
  isSystemCommentThread,
  projectCommentThread,
} from '../../../shared/utils/compact-comment-thread';

/**
 * Get comments from a pull request
 *
 * Returns compact thread projections by default (system threads
 * excluded). includeDetails returns the raw thread payloads
 * unchanged; includeSystem keeps the system threads in the
 * projection.
 *
 * @param connection The Azure DevOps WebApi connection
 * @param projectId The ID or name of the project
 * @param repositoryId The ID or name of the repository
 * @param pullRequestId The ID of the pull request
 * @param options Options for filtering comments
 * @returns Array of compact comment threads (raw threads with includeDetails)
 */
export async function getPullRequestComments(
  connection: WebApi,
  projectId: string,
  repositoryId: string,
  pullRequestId: number,
  options: GetPullRequestCommentsOptions,
): Promise<CompactCommentThread[] | GitPullRequestCommentThread[]> {
  try {
    const gitApi = await connection.getGitApi();

    // If a specific thread is requested, only return that thread
    const threads =
      options.threadId != null
        ? await getThreadById(
            gitApi,
            repositoryId,
            pullRequestId,
            options.threadId,
            projectId,
          )
        : await getAllThreads(
            gitApi,
            repositoryId,
            pullRequestId,
            projectId,
            options,
          );

    if (options.includeDetails === true) {
      return options.top ? threads.slice(0, options.top) : threads;
    }

    // System threads are filtered out by default, except when a
    // specific thread was requested or system threads are requested.
    const filtered =
      options.threadId != null || options.includeSystem === true
        ? threads
        : threads.filter((thread) => !isSystemCommentThread(thread));

    const projected = filtered.map(projectCommentThread);
    return options.top ? projected.slice(0, options.top) : projected;
  } catch (error) {
    if (error instanceof AzureDevOpsError) {
      throw error;
    }
    throw new Error(
      `Failed to get pull request comments: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function getThreadById(
  gitApi: Awaited<ReturnType<WebApi['getGitApi']>>,
  repositoryId: string,
  pullRequestId: number,
  threadId: number,
  projectId: string,
): Promise<GitPullRequestCommentThread[]> {
  const thread = await gitApi.getPullRequestThread(
    repositoryId,
    pullRequestId,
    threadId,
    projectId,
  );
  return thread ? [thread] : [];
}

async function getAllThreads(
  gitApi: Awaited<ReturnType<WebApi['getGitApi']>>,
  repositoryId: string,
  pullRequestId: number,
  projectId: string,
  options: GetPullRequestCommentsOptions,
): Promise<GitPullRequestCommentThread[]> {
  const threads = await gitApi.getThreads(
    repositoryId,
    pullRequestId,
    projectId,
    undefined, // iteration
    options.includeDeleted ? 1 : undefined, // Convert boolean to number (1 = include deleted)
  );
  return threads || [];
}
