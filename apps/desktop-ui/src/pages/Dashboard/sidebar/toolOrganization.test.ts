import { describe, expect, it } from 'vitest';
import type { ToolRow } from '@desktop/utils/api';
import { expansionKeysForTool, organizeTools } from './toolOrganization';

function makeTool(id: string, categoryPath: string, overrides: Partial<ToolRow> = {}): ToolRow {
  return {
    id,
    name: id,
    description: '',
    type: 'builtin',
    parametersSchema: {},
    source: null,
    configJson: {},
    aliases: [],
    enabled: true,
    tier: 'standard',
    categoryPath,
    providerId: null,
    availability: 'available',
    keywords: [],
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const ids = (tools: ToolRow[]) => tools.map((tool) => tool.id);

describe('organizeTools', () => {
  it('lists the six top-level categories in their fixed order, not alphabetically', () => {
    const sections = organizeTools([
      makeTool('web_fetch', 'web'),
      makeTool('create_image', 'media'),
      makeTool('google_gmail', 'integrations/google'),
      makeTool('my_tool', 'custom'),
      makeTool('shell', 'system/shell'),
      makeTool('doc', 'workspace/docs'),
    ]);

    expect(sections.map((section) => section.label)).toEqual([
      'Workspace',
      'System',
      'Custom',
      'Integrations',
      'Media',
      'Web',
    ]);
  });

  it('nests any other root under Other, after the six', () => {
    const sections = organizeTools([
      makeTool('stray', 'uncategorized'),
      makeTool('unplaced', 'docs'),
      makeTool('web_fetch', 'web'),
      makeTool('doc', 'workspace/docs'),
    ]);

    expect(sections.map((section) => section.label)).toEqual(['Workspace', 'Web', 'Other']);
    expect(ids(sections[2].tools)).toEqual(['stray']);
    expect(sections[2].groups.map((group) => group.label)).toEqual(['Docs']);
    expect(ids(sections[2].groups[0].tools)).toEqual(['unplaced']);
  });

  it('nests subcategories under their root and sorts them alphabetically', () => {
    const [workspace] = organizeTools([
      makeTool('thread', 'workspace/threads'),
      makeTool('doc', 'workspace/docs'),
      makeTool('database_query', 'workspace/database'),
      makeTool('create_view', 'workspace/database'),
    ]);

    expect(workspace.key).toBe('section:workspace');
    expect(workspace.groups.map((group) => group.label)).toEqual(['Database', 'Docs', 'Threads']);
    expect(workspace.groups.map((group) => group.key)).toEqual([
      'section:workspace/group:database',
      'section:workspace/group:docs',
      'section:workspace/group:threads',
    ]);
    expect(ids(workspace.groups[0].tools)).toEqual(['create_view', 'database_query']);
  });

  it('keeps tools filed directly under a root apart from its subcategories', () => {
    const [workspace] = organizeTools([
      makeTool('search', 'workspace'),
      makeTool('doc', 'workspace/docs'),
      makeTool('node', 'workspace'),
    ]);

    expect(ids(workspace.tools)).toEqual(['node', 'search']);
    expect(workspace.groups).toHaveLength(1);
    expect(ids(workspace.groups[0].tools)).toEqual(['doc']);
  });

  it('places custom tools under Custom, with their own categories beneath it', () => {
    const [custom] = organizeTools([
      makeTool('plain_tool', 'custom', { type: 'external', source: 'workspace:plain-tool' }),
      makeTool('invoice_tool', 'custom/finance', {
        type: 'external',
        source: 'workspace:invoice-tool',
      }),
    ]);

    expect(custom.label).toBe('Custom');
    expect(ids(custom.tools)).toEqual(['plain_tool']);
    expect(custom.groups.map((group) => group.label)).toEqual(['Finance']);
    expect(ids(custom.groups[0].tools)).toEqual(['invoice_tool']);
  });
});

describe('expansionKeysForTool', () => {
  it('returns the section key and each nested group key', () => {
    expect(expansionKeysForTool(makeTool('google_gmail', 'integrations/google'))).toEqual([
      'section:integrations',
      'section:integrations/group:google',
    ]);
    expect(expansionKeysForTool(makeTool('web_fetch', 'web'))).toEqual(['section:web']);
  });
});
