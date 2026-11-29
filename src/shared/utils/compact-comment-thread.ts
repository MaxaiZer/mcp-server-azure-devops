import {
  Comment,
  CommentPosition,
  CommentType,
  GitPullRequestCommentThread,
} from 'azure-devops-node-api/interfaces/GitInterfaces';
import { CompactIdentity, toCompactIdentity } from './compact-identity';
import { transformCommentThreadStatus, transformCommentType } from '../enums';

/**
 * Reduced comment shape: identity, author, text, date and the reply
 * pointer. Azure DevOps comments carry _links, usersLiked,
 * lastUpdatedDate/lastContentUpdatedDate and full identity objects
 * that bloat tool responses.
 */
export type CompactComment = {
  id?: number;
  parentCommentId?: number;
  author?: CompactIdentity;
  content?: string;
  publishedDate?: Date;
  commentType?: string;
  isDeleted?: boolean;
};

/**
 * Reduced comment thread shape: thread identity, status, file position
 * and the compact comments. Azure DevOps threads carry
 * pullRequestThreadContext, properties, identities, _links and update
 * dates that bloat tool responses.
 */
export type CompactCommentThread = {
  id?: number;
  status?: string;
  publishedDate?: Date;
  filePath?: string;
  leftFileStart?: CommentPosition;
  leftFileEnd?: CommentPosition;
  rightFileStart?: CommentPosition;
  rightFileEnd?: CommentPosition;
  comments?: CompactComment[];
  isDeleted?: boolean;
};

/**
 * System threads (policy, ref and reviewer updates posted by
 * Microsoft.TeamFoundation.System) are marked by the
 * CodeReviewThreadType property; their comments are of type System.
 * The property only marks a thread as system when it has no human
 * reply: ADO allows replying to system threads, and a thread with a
 * Text comment must stay visible.
 */
export function isSystemCommentThread(
  thread: GitPullRequestCommentThread,
): boolean {
  const comments = Array.isArray(thread.comments) ? thread.comments : [];
  const allSystem =
    comments.length > 0 &&
    comments.every((comment) => comment.commentType === CommentType.System);

  if (thread.properties && thread.properties['CodeReviewThreadType'] != null) {
    return comments.length === 0 || allSystem;
  }

  return allSystem;
}

export function toCompactComment(comment: Comment): CompactComment | undefined {
  const author = toCompactIdentity(comment.author);

  const compact: CompactComment = {
    ...(typeof comment.id === 'number' ? { id: comment.id } : {}),
    // The API reports 0 for top-level comments.
    ...(typeof comment.parentCommentId === 'number' &&
    comment.parentCommentId !== 0
      ? { parentCommentId: comment.parentCommentId }
      : {}),
    ...(author ? { author } : {}),
    ...(typeof comment.content === 'string'
      ? { content: comment.content }
      : {}),
    ...(comment.publishedDate != null
      ? { publishedDate: comment.publishedDate }
      : {}),
    ...(typeof comment.commentType === 'number'
      ? { commentType: transformCommentType(comment.commentType) }
      : {}),
    ...(comment.isDeleted === true ? { isDeleted: true } : {}),
  };

  return Object.keys(compact).length > 0 ? compact : undefined;
}

/**
 * Project a comment thread to the compact shape by omitting
 * pullRequestThreadContext, properties, identities, _links, usersLiked
 * and update dates. Null fields and empty collections are dropped.
 */
export function projectCommentThread(
  thread: GitPullRequestCommentThread,
): CompactCommentThread {
  const threadContext = thread.threadContext;

  const comments = thread.comments
    ?.map(toCompactComment)
    .filter((comment): comment is CompactComment => comment !== undefined);

  return {
    ...(typeof thread.id === 'number' ? { id: thread.id } : {}),
    ...(typeof thread.status === 'number'
      ? { status: transformCommentThreadStatus(thread.status) }
      : {}),
    ...(thread.publishedDate != null
      ? { publishedDate: thread.publishedDate }
      : {}),
    ...(threadContext?.filePath ? { filePath: threadContext.filePath } : {}),
    ...(threadContext?.leftFileStart
      ? { leftFileStart: threadContext.leftFileStart }
      : {}),
    ...(threadContext?.leftFileEnd
      ? { leftFileEnd: threadContext.leftFileEnd }
      : {}),
    ...(threadContext?.rightFileStart
      ? { rightFileStart: threadContext.rightFileStart }
      : {}),
    ...(threadContext?.rightFileEnd
      ? { rightFileEnd: threadContext.rightFileEnd }
      : {}),
    ...(comments && comments.length > 0 ? { comments } : {}),
    ...(thread.isDeleted === true ? { isDeleted: true } : {}),
  };
}
