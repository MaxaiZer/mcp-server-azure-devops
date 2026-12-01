import {
  GitPullRequest,
  Comment,
  GitPullRequestCommentThread,
  CommentPosition,
} from 'azure-devops-node-api/interfaces/GitInterfaces';
import { PolicyEvaluationRecord } from 'azure-devops-node-api/interfaces/PolicyInterfaces';
import { PullRequestFileChange } from '../../shared/utils/compact-pull-request-changes';

export type PullRequest = GitPullRequest;
export type PullRequestComment = Comment;

/**
 * Extended Comment type with string enum values
 */
export interface CommentWithStringEnums extends Omit<Comment, 'commentType'> {
  commentType?: string;
  filePath?: string;
  leftFileStart?: CommentPosition;
  leftFileEnd?: CommentPosition;
  rightFileStart?: CommentPosition;
  rightFileEnd?: CommentPosition;
}

/**
 * Extended GitPullRequestCommentThread type with string enum values
 */
export interface CommentThreadWithStringEnums
  extends Omit<GitPullRequestCommentThread, 'status' | 'comments'> {
  status?: string;
  comments?: CommentWithStringEnums[];
}

/**
 * Response type for add comment operations
 */
export interface AddCommentResponse {
  comment: CommentWithStringEnums;
  thread?: CommentThreadWithStringEnums;
}

/**
 * Response type for update comment operations
 */
export interface UpdateCommentResponse {
  comment: CommentWithStringEnums;
}

/**
 * Options for creating a pull request
 */
export interface CreatePullRequestOptions {
  title: string;
  description?: string;
  sourceRefName: string;
  targetRefName: string;
  reviewers?: string[];
  isDraft?: boolean;
  workItemRefs?: number[];
  tags?: string[];
  additionalProperties?: Record<string, string | number | boolean>;
}

/**
 * Options for getting a pull request
 */
export interface GetPullRequestOptions {
  projectId: string;
  pullRequestId: number;
  includeDetails?: boolean;
}

/**
 * Options for listing pull requests
 */
export interface ListPullRequestsOptions {
  projectId: string;
  repositoryId: string;
  status?: 'all' | 'active' | 'completed' | 'abandoned';
  creatorId?: string;
  reviewerId?: string;
  sourceRefName?: string;
  targetRefName?: string;
  top?: number;
  skip?: number;
  includeDetails?: boolean;
}

/**
 * Options for getting pull request changes
 */
export interface PullRequestChangesOptions {
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  /** Include structured line changes for each changed file; default: false */
  includeDiffs?: boolean;
}

/**
 * Response for getting pull request changes
 */
export interface PullRequestChangesResponse {
  files: PullRequestFileChange[];
  evaluations: PolicyEvaluationRecord[] | null;
  sourceRefName?: string;
  targetRefName?: string;
  /**
   * Present when the server paginates the change list and the tool
   * stopped following pages (page cap reached, or the server kept
   * repeating the same tokens); the file list may be incomplete
   */
  nextSkip?: number;
  nextTop?: number;
  /** Note about any truncation applied to the change content */
  truncationNote?: string;
}

/**
 * Options for getting pull request comments
 */
export interface GetPullRequestCommentsOptions {
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  threadId?: number;
  includeDeleted?: boolean;
  /** Include system threads (policy, ref and reviewer updates); default: false */
  includeSystem?: boolean;
  /** Return the full raw thread payloads instead of compact projections */
  includeDetails?: boolean;
  top?: number;
}

/**
 * Options for adding a comment to a pull request
 */
export interface AddPullRequestCommentOptions {
  projectId: string;
  repositoryId?: string;
  pullRequestId: number;
  content: string;
  // For responding to an existing comment
  threadId?: number;
  parentCommentId?: number;
  // For file comments (new threads)
  filePath?: string;
  lineNumber?: number;
  /** Last line of a multi-line thread (inclusive); defaults to lineNumber */
  endLineNumber?: number;
  // Additional options
  status?:
    | 'active'
    | 'fixed'
    | 'wontFix'
    | 'closed'
    | 'pending'
    | 'byDesign'
    | 'unknown';
}

/**
 * Options for updating a pull request
 */
export interface UpdatePullRequestOptions {
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  title?: string;
  description?: string;
  status?: 'active' | 'abandoned' | 'completed';
  isDraft?: boolean;
  addWorkItemIds?: number[];
  removeWorkItemIds?: number[];
  addReviewers?: string[]; // Array of reviewer identifiers (email or ID)
  removeReviewers?: string[]; // Array of reviewer identifiers (email or ID)
  addTags?: string[];
  removeTags?: string[];
  additionalProperties?: Record<string, string | number | boolean>;
}

/**
 * Options for updating a pull request thread status
 */
export interface UpdatePullRequestThreadStatusOptions {
  projectId?: string;
  organizationId?: string;
  repositoryId?: string;
  pullRequestId: number;
  threadId: number;
  status:
    | 'active'
    | 'fixed'
    | 'wontFix'
    | 'closed'
    | 'pending'
    | 'byDesign'
    | 'unknown';
}

/**
 * Response type for updating a pull request thread status
 */
export interface UpdatePullRequestThreadStatusResponse {
  thread: CommentThreadWithStringEnums;
}
