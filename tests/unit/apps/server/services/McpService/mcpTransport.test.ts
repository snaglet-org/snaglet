import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@server/services/ToolService/lib/loginShellPath', () => ({
  shellPath: () => '/Users/me/.nvm/versions/node/v24/bin:/usr/bin:/bin',
}));

import {
  buildTransport,
  describeConnectError,
  withLoginPath,
} from '@server/services/McpService/mcpTransport';
import type { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { McpServerConfig } from '@server/services/McpService/mcpTypes';

const stdio = { id: 'github', transport: 'stdio', command: 'npx' } as McpServerConfig;

describe('withLoginPath', () => {
  it("adds the login shell's PATH so nvm/Homebrew commands like npx are found", () => {
    expect(withLoginPath({ TOKEN: 'x' })).toEqual({
      TOKEN: 'x',
      PATH: '/Users/me/.nvm/versions/node/v24/bin:/usr/bin:/bin',
    });
  });

  it("keeps a PATH the server's own config sets", () => {
    expect(withLoginPath({ PATH: '/custom/bin' })).toEqual({ PATH: '/custom/bin' });
  });
});

describe('buildTransport', () => {
  const LARGE = 12 * 1024 * 1024;
  const SERVER = `
    process.stdin.once('data', () => {
      const text = 'x'.repeat(${LARGE});
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { text } }) + '\\n');
    });`;

  it.each([
    ['the configured command', null],
    ['the installed copy', { command: process.execPath, args: ['-e', SERVER], binDir: '/bin' }],
  ])('receives a stdio message over 10 MB from %s', async (_name, direct) => {
    const config = { ...stdio, command: process.execPath, args: ['-e', SERVER] };
    const transport = buildTransport(config, {}, {}, direct) as StdioClientTransport;
    try {
      const length = await new Promise((resolve, reject) => {
        transport.onmessage = (message) =>
          resolve((message as { result: { text: string } }).result.text.length);
        transport.onerror = reject;
        transport
          .start()
          .then(() => transport.send({ jsonrpc: '2.0', id: 1, method: 'ping' }))
          .catch(reject);
      });
      expect(length).toBe(LARGE);
    } finally {
      await transport.close();
    }
  });
});

describe('describeConnectError', () => {
  it('turns a missing command into a readable reason', () => {
    const err = Object.assign(new Error('spawn npx ENOENT'), { code: 'ENOENT' });
    expect(describeConnectError(stdio, err)).toBe(
      "Command 'npx' was not found on PATH. Set its full path in the server config."
    );
  });

  it('passes other errors through', () => {
    expect(describeConnectError(stdio, new Error('Request timed out'))).toBe('Request timed out');
  });
});
