import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { BuiltWorkspace } from '../helpers/builtWorkspace';
import { openNodeViaPalette, runPrefix } from '../helpers/workspace';

test('saves provider search access and restores web activity and citations from a thread', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(300_000);
  const workspace = await BuiltWorkspace.boot();
  try {
    const post = async (path: string, data: Record<string, string>) => {
      const response = await request.post(workspace.apiUrl + path, { data });
      expect(response.ok()).toBeTruthy();
      return ((await response.json()) as { data: { id: string } }).data.id;
    };
    const agentId = await post('/agents', {
      name: 'Researcher',
      provider: 'codex',
      modelId: 'gpt-6.1-sol',
    });
    await page.goto(workspace.baseUrl);
    await openNodeViaPalette(page, 'Researcher');
    await page.getByRole('tab', { name: 'Capabilities' }).click();
    const mode = page.getByRole('combobox', { name: 'Provider web search' });
    await expect(mode).toHaveValue('live');
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/agents/' + agentId) && response.request().method() === 'PATCH'
    );
    await mode.selectOption('cached');
    expect((await saved).ok()).toBeTruthy();
    await expect(mode).toHaveValue('cached');
    await page.screenshot({ path: testInfo.outputPath('web-search-settings.png') });
    const title = runPrefix('web-search');
    const threadId = await post('/threads', { title, agentId });
    const runId = randomUUID();
    const messageId = 'message-' + randomUUID();
    const url = 'https://www.iana.org/help/example-domains';
    const other = 'https://www.iana.org/domains/reserved';
    const action = {
      id: 'ws_1',
      type: 'search',
      status: 'completed',
      queries: ['IANA example domains'],
      sources: [url, other],
    };
    const content = 'IANA reserves example domains for documentation. ([iana.org](' + url + '))';
    const citation = {
      url,
      title: 'Example Domains',
      start: content.indexOf('('),
      end: content.length,
    };
    await workspace.query(
      `INSERT INTO runs (id, thread_id, agent_id, provider_id, model, status, started_at, finished_at)
       VALUES ($1,$2,$3,'codex','gpt-6.1-sol','completed',now(),now())`,
      [runId, threadId, agentId]
    );
    await workspace.query(
      `INSERT INTO agent_activity_log (agent_id, run_id, action_type, trigger_type, tool, tool_input, tool_output)
       VALUES ($1,$2,'browse_web','chat_nudge','provider_web_search',$3::jsonb,$4::jsonb)`,
      [agentId, runId, JSON.stringify({ id: action.id }), JSON.stringify(action)]
    );
    await workspace.query("INSERT INTO nodes (id,type) VALUES ($1,'message')", [messageId]);
    await workspace.query(
      `INSERT INTO messages (id, thread_id, agent_id, role, content, run_id, metadata)
       VALUES ($1,$2,$3,'assistant',$4,$5,$6::jsonb)`,
      [
        messageId,
        threadId,
        agentId,
        content,
        runId,
        JSON.stringify({ web_search: { actions: [action], citations: [citation] } }),
      ]
    );
    await page.reload();
    await openNodeViaPalette(page, title);
    await expect(page.getByRole('link', { name: 'iana.org', exact: true })).toHaveAttribute(
      'href',
      url
    );
    await page.locator('summary').filter({ hasText: '1 web action' }).click();
    await expect(page.getByText('IANA example domains', { exact: true })).toBeVisible();
    await page.getByText('Other sources consulted (1)').click();
    await expect(page.getByRole('link', { name: other })).toBeVisible();
    await expect(page.locator('a[href="' + url + '"]')).toHaveCount(1);
    await page.screenshot({ path: testInfo.outputPath('web-search.png') });
  } finally {
    await workspace.dispose();
  }
});
