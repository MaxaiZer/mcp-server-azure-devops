import { WebApi } from 'azure-devops-node-api';
import { listPipelines } from './feature';
import {
  AzureDevOpsError,
  AzureDevOpsAuthenticationError,
  AzureDevOpsPermissionError,
  AzureDevOpsResourceNotFoundError,
} from '../../../shared/errors';
import { Pipeline } from '../types';

// Unit tests should only focus on isolated logic
describe('listPipelines unit', () => {
  let mockConnection: WebApi;
  let mockPipelinesApi: any;
  let mockRestGet: jest.Mock;

  const samplePipelines: Pipeline[] = [
    {
      id: 1,
      name: 'Pipeline Alpha',
      folder: '\\alpha',
      revision: 1,
      url: 'https://dev.azure.com/org/project/_apis/pipelines/1',
    },
    {
      id: 2,
      name: 'pipeline-beta',
      folder: '\\beta\\nested',
      revision: 1,
      url: 'https://dev.azure.com/org/project/_apis/pipelines/2',
    },
    {
      id: 3,
      name: 'Gamma Builds',
      folder: '\\',
      revision: 2,
      url: 'https://dev.azure.com/org/project/_apis/pipelines/3',
    },
  ];

  beforeEach(() => {
    jest.resetAllMocks();

    mockRestGet = jest.fn();

    mockPipelinesApi = {
      rest: { get: mockRestGet },
      createRequestOptions: jest
        .fn()
        .mockReturnValue({ acceptHeader: 'application/json' }),
      formatResponse: jest.fn().mockImplementation((result: any) => {
        if (!result) {
          return [];
        }
        return result.value ?? [];
      }),
    };

    mockConnection = {
      serverUrl: 'https://dev.azure.com/testorg',
      getPipelinesApi: jest.fn().mockResolvedValue(mockPipelinesApi),
    } as unknown as WebApi;
  });

  function mockPages(
    pages: { value: Pipeline[]; headers: Record<string, unknown> }[],
  ) {
    mockRestGet.mockImplementation(async () => {
      // mock.calls already includes the in-flight call.
      const page = pages[mockRestGet.mock.calls.length - 1];
      if (!page) {
        throw new Error(`unexpected extra request (page ${pages.length})`);
      }

      return {
        statusCode: 200,
        result: { value: page.value },
        headers: page.headers,
      };
    });
  }

  it('returns pipelines and sends the api version', async () => {
    mockPages([{ value: samplePipelines, headers: {} }]);

    const result = await listPipelines(mockConnection, {
      projectId: 'test-project',
    });

    expect(mockConnection.getPipelinesApi).toHaveBeenCalled();
    expect(mockRestGet).toHaveBeenCalledTimes(1);
    expect(result).toEqual(samplePipelines);

    const [requestUrl] = mockRestGet.mock.calls[0];
    const url = new URL(requestUrl);
    expect(url.pathname.endsWith('/test-project/_apis/pipelines')).toBe(true);
    expect(url.searchParams.get('api-version')).toBe('7.1');
  });

  it('does not send name, folder or $top when filters are set', async () => {
    mockPages([{ value: [], headers: {} }]);

    await listPipelines(mockConnection, {
      projectId: 'test-project',
      nameFilter: 'pipeline',
      folder: '\\beta',
      top: 10,
      orderBy: 'name asc',
    });

    const [requestUrl] = mockRestGet.mock.calls[0];
    const url = new URL(requestUrl);
    expect(url.searchParams.get('api-version')).toBe('7.1');
    expect(url.searchParams.get('orderBy')).toBe('name asc');
    expect(url.searchParams.has('name')).toBe(false);
    expect(url.searchParams.has('folder')).toBe(false);
    expect(url.searchParams.has('$top')).toBe(false);
  });

  it('sends $top and stops early when no filters are set', async () => {
    mockRestGet.mockResolvedValue({
      statusCode: 200,
      result: { value: samplePipelines },
      headers: { 'x-ms-continuationtoken': 'token-2' },
    });

    const result = await listPipelines(mockConnection, {
      projectId: 'test-project',
      top: 2,
    });

    expect(mockRestGet).toHaveBeenCalledTimes(1);
    const [requestUrl] = mockRestGet.mock.calls[0];
    expect(new URL(requestUrl).searchParams.get('$top')).toBe('2');
    expect(result.map((pipeline) => pipeline.id)).toEqual([1, 2]);
  });

  it('caps results at the default top when top is omitted', async () => {
    const many: Pipeline[] = Array.from({ length: 105 }, (_, index) => ({
      id: index + 1,
      name: `Pipeline ${index + 1}`,
      folder: '\\',
      revision: 1,
      url: `https://dev.azure.com/org/project/_apis/pipelines/${index + 1}`,
    }));

    mockRestGet.mockResolvedValue({
      statusCode: 200,
      result: { value: many },
      headers: {},
    });

    const result = await listPipelines(mockConnection, {
      projectId: 'test-project',
    });

    expect(mockRestGet).toHaveBeenCalledTimes(1);
    const [requestUrl] = mockRestGet.mock.calls[0];
    expect(new URL(requestUrl).searchParams.get('$top')).toBe('100');
    expect(result).toHaveLength(100);
  });

  it('pages through the list using the continuation header', async () => {
    mockPages([
      {
        value: samplePipelines.slice(0, 2),
        headers: { 'x-ms-continuationtoken': 'token-2' },
      },
      { value: samplePipelines.slice(2), headers: {} },
    ]);

    const result = await listPipelines(mockConnection, {
      projectId: 'test-project',
    });

    expect(mockRestGet).toHaveBeenCalledTimes(2);
    expect(result).toEqual(samplePipelines);

    const [secondUrl] = mockRestGet.mock.calls[1];
    expect(new URL(secondUrl).searchParams.get('continuationToken')).toBe(
      'token-2',
    );
  });

  it('pages through the list using a continuation token in the response body', async () => {
    // The first response body carries the token instead of the header.
    mockRestGet.mockImplementation(async () => {
      const call = mockRestGet.mock.calls.length - 1;
      const page =
        call === 0 ? samplePipelines.slice(0, 1) : samplePipelines.slice(1);
      return {
        statusCode: 200,
        result: {
          value: page,
          ...(call === 0 ? { continuationToken: 'token-2' } : {}),
        },
        headers: {},
      };
    });

    const result = await listPipelines(mockConnection, {
      projectId: 'test-project',
    });

    expect(mockRestGet).toHaveBeenCalledTimes(2);
    expect(result).toEqual(samplePipelines);

    const [secondUrl] = mockRestGet.mock.calls[1];
    expect(new URL(secondUrl).searchParams.get('continuationToken')).toBe(
      'token-2',
    );
  });

  it('filters by name as a case-insensitive substring client-side', async () => {
    mockPages([{ value: samplePipelines, headers: {} }]);

    const result = await listPipelines(mockConnection, {
      projectId: 'test-project',
      nameFilter: 'PIPE',
    });

    expect(result.map((pipeline) => pipeline.id)).toEqual([1, 2]);
  });

  it('filters by folder client-side, including nested folders', async () => {
    mockPages([{ value: samplePipelines, headers: {} }]);
    const call = (options: Record<string, unknown>) => {
      // Reset call history so each feature call gets a fresh page.
      mockRestGet.mockClear();
      return listPipelines(mockConnection, options as { projectId: string });
    };

    const nested = await call({ projectId: 'test-project', folder: '\\beta' });
    expect(nested.map((pipeline) => pipeline.id)).toEqual([2]);

    const exact = await call({
      projectId: 'test-project',
      folder: '\\beta\\nested',
    });
    expect(exact.map((pipeline) => pipeline.id)).toEqual([2]);

    const noLeadingSlash = await call({
      projectId: 'test-project',
      folder: 'beta',
    });
    expect(noLeadingSlash.map((pipeline) => pipeline.id)).toEqual([2]);
  });

  it('treats root, empty and whitespace-only folders as no filter', async () => {
    mockPages([{ value: samplePipelines, headers: {} }]);

    for (const folder of ['\\', '', '   ']) {
      mockRestGet.mockClear();
      const result = await listPipelines(mockConnection, {
        projectId: 'test-project',
        folder,
      });
      expect(result.map((pipeline) => pipeline.id)).toEqual([1, 2, 3]);
    }
  });

  it('combines name and folder filters client-side', async () => {
    mockPages([{ value: samplePipelines, headers: {} }]);

    const result = await listPipelines(mockConnection, {
      projectId: 'test-project',
      nameFilter: 'pipeline',
      folder: '\\alpha',
    });

    expect(result.map((pipeline) => pipeline.id)).toEqual([1]);
  });

  it('applies top after client-side filtering', async () => {
    mockPages([{ value: samplePipelines, headers: {} }]);

    const result = await listPipelines(mockConnection, {
      projectId: 'test-project',
      nameFilter: 'PIPE',
      top: 1,
    });

    expect(result.map((pipeline) => pipeline.id)).toEqual([1]);
  });

  it('throws resource not found when the API returns 404', async () => {
    mockRestGet.mockResolvedValue({
      statusCode: 404,
      result: null,
      headers: {},
    });

    await expect(
      listPipelines(mockConnection, { projectId: 'test-project' }),
    ).rejects.toBeInstanceOf(AzureDevOpsResourceNotFoundError);
  });

  test('should map a 401 status code to an authentication error', async () => {
    mockRestGet.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 401'), {
        statusCode: 401,
      }),
    );

    await expect(
      listPipelines(mockConnection, { projectId: 'testproject' }),
    ).rejects.toBeInstanceOf(AzureDevOpsAuthenticationError);
  });

  test('should map a 403 status code to a permission error', async () => {
    mockRestGet.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 403'), {
        statusCode: 403,
      }),
    );

    await expect(
      listPipelines(mockConnection, { projectId: 'testproject' }),
    ).rejects.toBeInstanceOf(AzureDevOpsPermissionError);
  });

  test('should wrap general errors in AzureDevOpsError', async () => {
    mockRestGet.mockRejectedValue(new Error('Test API error'));

    // Act & Assert
    await expect(
      listPipelines(mockConnection, { projectId: 'testproject' }),
    ).rejects.toThrow(AzureDevOpsError);
    await expect(
      listPipelines(mockConnection, { projectId: 'testproject' }),
    ).rejects.toThrow(/Failed to list pipelines/);
  });
});
