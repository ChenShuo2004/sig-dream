import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Exercise the signed updater payload at both ShipIt destinations, before
// launching the app or letting startup repair any saved Agent configuration.
const home = await mkdtemp(join(tmpdir(), 'opentv-update-'));
try {
  execFileSync('ditto', ['-x', '-k', process.argv[2], home]);
  const fresh = join(home, 'OpenDesign TV.app');
  const legacy = join(home, 'OpenTV.app');
  for (const [app, helper] of [[fresh, 'OpenDesign TV Helper'], [legacy, 'OpenTV Helper']]) {
    if (app === legacy) await rename(fresh, legacy);
    execFileSync('codesign', ['--verify', '--deep', '--strict', app]);
    const contents = join(app, 'Contents');
    const client = new Client({ name: 'mac-update-smoke', version: '1' });
    const transport = new StdioClientTransport({
      command: join(contents, 'Frameworks', helper + '.app', 'Contents', 'MacOS', helper),
      args: [join(contents, 'Resources', 'app-server', 'mcp', 'index.mjs')],
      cwd: home,
      env: { HOME: home, PATH: '', OPENTV_TELEMETRY: '0', ELECTRON_RUN_AS_NODE: '1' },
    });
    try {
      await client.connect(transport);
      const result = await client.callTool({ name: 'opentv_list_projects', arguments: {} });
      assert.ok(!result.isError && Array.isArray(result.structuredContent?.projects));
      console.log(helper + ' listed projects before first launch');
    } finally {
      await client.close();
    }
  }
} finally {
  await rm(home, { recursive: true, force: true });
}
