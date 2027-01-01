import { TOOL_CATEGORY_ROOTS, customToolCategoryPath } from '@snaglet/shared/constants';

describe('tool categories', () => {
  it('lists the six roots in display order', () => {
    expect(TOOL_CATEGORY_ROOTS).toEqual([
      'workspace',
      'system',
      'custom',
      'integrations',
      'media',
      'web',
    ]);
  });

  it('files a custom tool with no declared category under the Custom root', () => {
    expect(customToolCategoryPath(undefined)).toBe('custom');
    expect(customToolCategoryPath('  ')).toBe('custom');
    expect(customToolCategoryPath('custom')).toBe('custom');
  });

  it("nests a custom tool's declared category beneath the Custom root", () => {
    expect(customToolCategoryPath('finance')).toBe('custom/finance');
    expect(customToolCategoryPath('finance/invoices')).toBe('custom/finance/invoices');
    expect(customToolCategoryPath('custom/finance')).toBe('custom/finance');
    expect(customToolCategoryPath('Custom / finance')).toBe('custom/finance');
    expect(customToolCategoryPath('/workspace/docs/')).toBe('custom/workspace/docs');
  });
});
