import { WebApi } from 'azure-devops-node-api';
import { TypeInfo } from 'azure-devops-node-api/interfaces/PipelinesInterfaces';
import {
  AzureDevOpsAuthenticationError,
  AzureDevOpsError,
  AzureDevOpsPermissionError,
  AzureDevOpsResourceNotFoundError,
} from '../../../shared/errors';
import { apiVersion, defaultProject } from '../../../utils/environment';
import { ListPipelinesOptions, Pipeline } from '../types';

const API_VERSION = apiVersion;

// A project's pipeline list can span several server pages. Fetch pages
// until enough matches have been collected (or the list is exhausted),
// but cap the number of requests so a misbehaving server cannot loop us
// forever.
const MAX_PAGES = 100;

// Keep responses small by default, even when the caller does not set top.
const DEFAULT_TOP = 100;

function normalizeFolder(folder: string): string {
  return folder.trim().replace(/^\\+/, '').replace(/\\+$/, '');
}

function folderMatches(pipeline: Pipeline, folder: string): boolean {
  const normalized = normalizeFolder(folder).toLowerCase();
  const pipelineFolder = normalizeFolder(pipeline.folder ?? '').toLowerCase();
  return (
    pipelineFolder === normalized ||
    pipelineFolder.startsWith(`${normalized}\\`)
  );
}

function extractContinuationToken(
  headers: Record<string, unknown>,
  result: unknown,
): string | undefined {
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (key.toLowerCase() === 'x-ms-continuationtoken') {
      if (Array.isArray(value)) {
        return value[0];
      }
      if (typeof value === 'string') {
        return value;
      }
    }
  }

  if (result && typeof result === 'object') {
    const continuationToken = (result as { continuationToken?: unknown })
      .continuationToken;
    if (typeof continuationToken === 'string' && continuationToken.length > 0) {
      return continuationToken;
    }
  }

  return undefined;
}

/**
 * nameFilter and folder are applied client-side, so no server-side
 * interpretation of undocumented query parameters can narrow the result
 * set. Ordering is left to the server through the documented orderBy
 * query parameter.
 */
function pipelineMatches(
  pipeline: Pipeline,
  name: string | undefined,
  folder: string,
): boolean {
  if (name && !(pipeline.name ?? '').toLowerCase().includes(name)) {
    return false;
  }

  if (folder && !folderMatches(pipeline, folder)) {
    return false;
  }

  return true;
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * List pipelines in a project
 *
 * @param connection The Azure DevOps WebApi connection
 * @param options Options for listing pipelines
 * @returns List of pipelines
 */
export async function listPipelines(
  connection: WebApi,
  options: ListPipelinesOptions,
): Promise<Pipeline[]> {
  try {
    const pipelinesApi = await connection.getPipelinesApi();
    const projectId = options.projectId ?? defaultProject;

    const baseUrl = connection.serverUrl.replace(/\/+$/, '');
    const route = `${encodeURIComponent(projectId)}/_apis/pipelines`;
    const requestOptions = pipelinesApi.createRequestOptions(
      'application/json',
      API_VERSION,
    );

    const name = options.nameFilter?.trim().toLowerCase();
    // An empty or root-only folder (e.g. "" or "\\") disables the filter.
    const folder = normalizeFolder(options.folder ?? '');
    const top = options.top ?? DEFAULT_TOP;
    const hasFilters = Boolean(name) || Boolean(folder);

    // Without filters, $top lets the server stop early. With filters the
    // matches may live on later pages, so pages are followed until enough
    // matches have been collected or the list is exhausted.
    const matched: Pipeline[] = [];
    let continuationToken: string | undefined;

    for (let page = 0; page < MAX_PAGES; page++) {
      const url = new URL(`${route}`, `${baseUrl}/`);
      url.searchParams.set('api-version', API_VERSION);

      if (options.orderBy) {
        url.searchParams.set('orderBy', options.orderBy);
      }

      if (!hasFilters) {
        url.searchParams.set('$top', top.toString());
      }

      if (continuationToken) {
        url.searchParams.set('continuationToken', continuationToken);
      }

      const response = await pipelinesApi.rest.get<{
        value?: Pipeline[];
        continuationToken?: string;
      }>(url.toString(), requestOptions);

      if (response.statusCode === 404 || !response.result) {
        throw new AzureDevOpsResourceNotFoundError(
          `Project ${projectId} or its pipelines not found`,
        );
      }

      const pagePipelines =
        (pipelinesApi.formatResponse(
          response.result,
          TypeInfo.Pipeline,
          true,
        ) as Pipeline[]) ?? [];

      for (const pipeline of pagePipelines) {
        if (pipelineMatches(pipeline, name, folder)) {
          matched.push(pipeline);
        }
      }

      if (matched.length >= top) {
        break;
      }

      continuationToken = extractContinuationToken(
        response.headers as Record<string, unknown>,
        response.result,
      );
      if (!continuationToken) {
        break;
      }
    }

    return matched.slice(0, top);
  } catch (error) {
    // Handle specific error types
    if (error instanceof AzureDevOpsError) {
      throw error;
    }

    // typed-rest-client rejects on status > 299 (404 resolves) and
    // attaches the HTTP status code to the error, so branch on it.
    const statusCode =
      error instanceof Error && 'statusCode' in error
        ? (error as { statusCode?: unknown }).statusCode
        : undefined;

    if (statusCode === 401) {
      throw new AzureDevOpsAuthenticationError(
        `Failed to authenticate: ${errorDetail(error)}`,
      );
    }

    if (statusCode === 403) {
      throw new AzureDevOpsPermissionError(
        `Permission denied: ${errorDetail(error)}`,
      );
    }

    if (statusCode === 404) {
      throw new AzureDevOpsResourceNotFoundError(
        `Project or resource not found: ${errorDetail(error)}`,
      );
    }

    // Otherwise, wrap it in a generic error
    throw new AzureDevOpsError(
      `Failed to list pipelines: ${errorDetail(error)}`,
    );
  }
}
