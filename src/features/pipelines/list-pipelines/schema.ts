import { z } from 'zod';
import { defaultProject } from '../../../utils/environment';

/**
 * Schema for the listPipelines function
 */
export const ListPipelinesSchema = z.object({
  // The project to list pipelines from
  projectId: z
    .string()
    .optional()
    .describe(`The ID or name of the project (Default: ${defaultProject})`),
  // Filter pipelines by name (case-insensitive substring match)
  nameFilter: z
    .string()
    .optional()
    .describe('Filter by pipeline name (case-insensitive substring match)'),
  // Filter pipelines by folder (e.g., "\\folder\\nested"); matches that
  // folder and its subfolders. Root ("\\") or an empty string disables
  // the filter.
  folder: z
    .string()
    .optional()
    .describe(
      'Filter by pipeline folder (e.g. "\\folder\\nested"); matches that folder and its subfolders. Root ("\\") or an empty string disables the filter',
    ),
  // Maximum number of pipelines to return (default: 100, applied after filtering)
  top: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(
      'Maximum number of pipelines to return (default: 100, applied after filtering)',
    ),
  // Order by field and direction
  orderBy: z
    .string()
    .optional()
    .describe('Order by field and direction (e.g., "createdDate desc")'),
});
