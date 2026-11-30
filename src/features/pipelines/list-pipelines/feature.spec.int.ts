import { WebApi } from 'azure-devops-node-api';
import { listPipelines } from './feature';
import {
  getTestConnection,
  shouldSkipIntegrationTest,
} from '../../../shared/test/test-helpers';

const shouldSkip = shouldSkipIntegrationTest();
const projectId = process.env.AZURE_DEVOPS_DEFAULT_PROJECT || '';
const hasProjectId = Boolean(projectId);
const describeOrSkip = !shouldSkip && hasProjectId ? describe : describe.skip;

function normalizeFolder(folder: string): string {
  return folder.trim().replace(/^\\+/, '').replace(/\\+$/, '');
}

function inFolder(pipeline: { folder?: string }, folder: string): boolean {
  const normalized = normalizeFolder(folder).toLowerCase();
  const pipelineFolder = normalizeFolder(pipeline.folder ?? '').toLowerCase();
  return (
    pipelineFolder === normalized ||
    pipelineFolder.startsWith(`${normalized}\\`)
  );
}

describeOrSkip('listPipelines integration', () => {
  let connection: WebApi;

  beforeAll(async () => {
    // Get a real connection using environment variables
    const testConnection = await getTestConnection();
    if (!testConnection) {
      throw new Error(
        'Connection should be available when integration tests are enabled',
      );
    }
    connection = testConnection;

    // TODO: Implement createPipeline functionality and create test pipelines here
    // Currently there is no way to create pipelines, so we can't ensure data exists like in list-work-items tests
    // In the future, we should add code similar to list-work-items to create test pipelines
  });

  it('should list pipelines in a project', async () => {
    const pipelines = await listPipelines(connection, { projectId });
    expect(Array.isArray(pipelines)).toBe(true);

    // If there are pipelines, check their structure
    if (pipelines.length > 0) {
      const pipeline = pipelines[0];
      expect(pipeline.id).toBeDefined();
      expect(pipeline.name).toBeDefined();
      expect(pipeline.folder).toBeDefined();
      expect(pipeline.revision).toBeDefined();
      expect(pipeline.url).toBeDefined();
    }
  });

  it('should return only pipelines whose name contains the filter substring', async () => {
    const allPipelines = await listPipelines(connection, { projectId });
    const name = allPipelines[0]?.name;
    // Use a strict substring, not the full name, to exercise partial matches.
    const nameFilter = name ? name.slice(0, 8) : 'zz-no-such-pipeline-zz';
    const filtered = await listPipelines(connection, {
      projectId,
      nameFilter,
    });

    if (!name) {
      expect(filtered).toEqual([]);
    } else {
      expect(filtered.length).toBeGreaterThan(0);
      for (const pipeline of filtered) {
        expect((pipeline.name ?? '').toLowerCase()).toContain(
          nameFilter.toLowerCase(),
        );
      }
    }
  });

  it('should return only pipelines in the requested folder or its subfolders', async () => {
    const allPipelines = await listPipelines(connection, { projectId });

    // Prefer a non-root folder so the match is not vacuous; fall back to
    // the root (which disables the filter) when every pipeline is top-level.
    const nonRoot = allPipelines.find(
      (pipeline) => normalizeFolder(pipeline.folder ?? '') !== '',
    );

    if (nonRoot) {
      const folder = nonRoot.folder ?? '';
      const filtered = await listPipelines(connection, { projectId, folder });

      expect(filtered.length).toBeGreaterThan(0);
      for (const pipeline of filtered) {
        expect(inFolder(pipeline, folder)).toBe(true);
      }
    } else {
      const filtered = await listPipelines(connection, {
        projectId,
        folder: '\\',
      });
      expect(filtered.length).toBe(allPipelines.length);
    }
  });

  it('should return no pipelines for a name that matches nothing', async () => {
    const filtered = await listPipelines(connection, {
      projectId,
      nameFilter: 'zz-no-such-pipeline-zz',
    });

    expect(filtered).toEqual([]);
  });

  it('should return no pipelines for a folder that matches nothing', async () => {
    const filtered = await listPipelines(connection, {
      projectId,
      folder: 'zz-no-such-folder-zz',
    });

    expect(filtered).toEqual([]);
  });
});
