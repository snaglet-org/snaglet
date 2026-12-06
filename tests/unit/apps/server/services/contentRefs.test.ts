/**
 * contentRefs — node-id extraction from markdown content into `links`
 * "references" edges.
 */

const mockReplaceOutgoing = jest.fn();
jest.mock('@snaglet/db/tables/links', () => ({
  Links: {
    replaceOutgoing: (...args: unknown[]) => mockReplaceOutgoing(...args),
  },
}));

import { syncContentRefLinks } from '@server/services/contentRefs';

beforeEach(() => {
  jest.clearAllMocks();
  mockReplaceOutgoing.mockResolvedValue(undefined);
});

describe('syncContentRefLinks — doc ids', () => {
  const DOC_ID = 'doc-1111111111111-hoznartwp';

  it('extracts a `[Title](doc-…)` link as an outgoing edge', () => {
    syncContentRefLinks('doc-1', `[My Doc](${DOC_ID})`);
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', [DOC_ID]);
  });

  it('extracts a bare `doc-…` mention (no brackets) as an outgoing edge', () => {
    syncContentRefLinks('doc-1', `see ${DOC_ID} for details`);
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', [DOC_ID]);
  });

  it('extracts a `[Title](doc:<uuid>)` scheme reference as an outgoing edge', () => {
    syncContentRefLinks('doc-1', '[Doc](doc:9494d9d0-ae25-4509-a8f6-fb86ae2ba238)');
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', [
      '9494d9d0-ae25-4509-a8f6-fb86ae2ba238',
    ]);
  });

  it('does not harvest a nested doc id from an unknown scheme', () => {
    syncContentRefLinks('doc-1', `[Other](unknown:${DOC_ID})`);
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', []);
  });

  it('indexes the doc when its scheme wraps a prefixed doc id', () => {
    syncContentRefLinks('doc-1', `[Spec](doc:${DOC_ID})`);
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', [DOC_ID]);
  });

  it('dedupes an id that appears both bracketed and bare in the same content', () => {
    syncContentRefLinks('doc-1', `[My Doc](${DOC_ID}) — also see ${DOC_ID}`);
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', [DOC_ID]);
  });
});

describe('syncContentRefLinks — table: chips', () => {
  // Database tables are catalog rows, not nodes: a table chip is never a
  // `links` edge target, in either link form.
  it('harvests nothing from builtin or custom table chips', () => {
    syncContentRefLinks(
      'doc-1',
      'See [Docs](table:table-builtin-docs) and [Test Table](table:table-1111111111111-abcdefghi).'
    );
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', []);
  });

  it('harvests nothing from a table chip linked by its bare catalog id', () => {
    syncContentRefLinks(
      'doc-1',
      'See [Docs](table-builtin-docs), [Test Table](table-1111111111111-abcdefghi) and table-1111111111111-abcdefghi.'
    );
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', []);
  });

  it('keeps node refs beside a table chip', () => {
    syncContentRefLinks(
      'doc-1',
      '[Tools](table:table-builtin-tools) with [The plan](doc-1111111111111-bbbbbbbbb)'
    );
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', [
      'doc-1111111111111-bbbbbbbbb',
    ]);
  });
});

describe('syncContentRefLinks — doc line links', () => {
  it('backlinks `[x](doc-…#L4-L9)` to the bare doc id', () => {
    syncContentRefLinks(
      'doc-1',
      '[part](doc-1111111111111-ccccccccc#L4-L9) and [all](doc-1111111111111-ccccccccc)'
    );
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', [
      'doc-1111111111111-ccccccccc',
    ]);
  });
});

describe('syncContentRefLinks — hand-written line ranges', () => {
  it('backlinks `[x](doc-…#L3–5)` and `#L3-5` to the bare doc id', () => {
    syncContentRefLinks(
      'doc-1',
      '[Worksheet › L3–5](doc-1111111111111-ccccccccc#L3–5) and [b](doc-1111111111111-ddddddddd#L3-5)'
    );
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', [
      'doc-1111111111111-ccccccccc',
      'doc-1111111111111-ddddddddd',
    ]);
  });
});

describe('syncContentRefLinks — doc heading links', () => {
  it('backlinks `[x](doc-…#h3=rate-limits)` to the bare doc id', () => {
    syncContentRefLinks('doc-1', '[sec](doc-1111111111111-ccccccccc#h3=rate-limits)');
    expect(mockReplaceOutgoing).toHaveBeenCalledWith('doc-1', 'references', [
      'doc-1111111111111-ccccccccc',
    ]);
  });

  it('records no edge for a link to a heading of the same doc, with or without its id', () => {
    const self = 'doc-1111111111111-aaaaaaaaa';
    syncContentRefLinks(
      self,
      `- [Q1](#h=q1-what)\n- [Next](#next-steps)\n- [Q2](${self}#h=q2-why)\n- [Q3](${self}#h2=q3)`
    );
    expect(mockReplaceOutgoing).toHaveBeenCalledWith(self, 'references', []);
  });
});
