import { toJsonSchema } from '../../shared/utils/to-json-schema';
import { ToolDefinition } from '../../shared/types/tool-definition';
import {
  CreatePullRequestSchema,
  GetPullRequestSchema,
  ListPullRequestsSchema,
  GetPullRequestCommentsSchema,
  AddPullRequestCommentSchema,
  UpdatePullRequestSchema,
  UpdatePullRequestCommentSchema,
  GetPullRequestChangesSchema,
  GetPullRequestChecksSchema,
  UpdatePullRequestThreadStatusSchema,
} from './schemas';

/**
 * List of pull requests tools
 */
export const pullRequestsTools: ToolDefinition[] = [
  {
    name: 'create_pull_request',
    description:
      'Create a new pull request, including reviewers, linked work items, and optional tags',
    inputSchema: toJsonSchema(CreatePullRequestSchema),
  },
  {
    name: 'get_pull_request',
    description:
      'Get a pull request by ID (no repositoryId required; best for Azure DevOps Server where PR IDs are project-scoped). Returns a compact projection by default; set includeDetails=true for the full raw Azure DevOps payload.',
    inputSchema: toJsonSchema(GetPullRequestSchema),
  },
  {
    name: 'list_pull_requests',
    description:
      'List pull requests in a repository. Returns compact projections by default; set includeDetails=true for full raw Azure DevOps payloads.',
    inputSchema: toJsonSchema(ListPullRequestsSchema),
  },
  {
    name: 'get_pull_request_comments',
    description:
      'Get comments from a specific pull request. Returns a compact projection by default (thread id, status, file path and line positions, comments with author, content and date); system threads (policy/ref/reviewer updates) are excluded. Set includeSystem=true to include system threads, includeDetails=true for the full raw payload.',
    inputSchema: toJsonSchema(GetPullRequestCommentsSchema),
  },
  {
    name: 'add_pull_request_comment',
    description:
      'Add a comment to a pull request (repositoryId optional; derived from pullRequestId when omitted)',
    inputSchema: toJsonSchema(AddPullRequestCommentSchema),
  },
  {
    name: 'update_pull_request',
    description:
      'Update an existing pull request with new properties, manage reviewers and work items, and add or remove tags',
    inputSchema: toJsonSchema(UpdatePullRequestSchema),
  },
  {
    name: 'get_pull_request_changes',
    description:
      'Get the files changed in a pull request (paths, change types and original paths for renames), source/target branch names, and policy evaluation status. One call with includeDiffs=true returns both the file list and the structured line changes (oldLine/newLine/oldText/newText); raw unified diff patches are not returned.',
    inputSchema: toJsonSchema(GetPullRequestChangesSchema),
  },
  {
    name: 'get_pull_request_checks',
    description: [
      'Summarize the latest status checks and policy evaluations for a pull request.',
      '- Surfaces pipeline and run identifiers so you can jump straight to the blocking validation.',
      '- Pair with pipeline tools (e.g., get_pipeline_run, pipeline_timeline) to inspect failures in depth.',
    ].join('\n'),
    inputSchema: toJsonSchema(GetPullRequestChecksSchema),
  },
  {
    name: 'update_pull_request_thread_status',
    description:
      'Update the status of a comment thread in a pull request (repositoryId optional; derived from pullRequestId when omitted)',
    inputSchema: toJsonSchema(UpdatePullRequestThreadStatusSchema),
  },
  {
    name: 'update_pull_request_comment',
    description:
      'Update an existing comment on a pull request thread. Use this to modify a previously posted comment, such as updating an "in progress" status with the final review results.',
    inputSchema: toJsonSchema(UpdatePullRequestCommentSchema),
  },
];
