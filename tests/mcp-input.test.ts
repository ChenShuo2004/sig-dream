import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callOpenTvMcpTool, createDefaultMcpDeps, OPENTV_MCP_TOOL_MAP } from '../server/mcp/tools.ts';

test('MCP node schemas preserve mixed data records but strip unknown node fields', () => {
  const data = { prompt: 'From node data', width: 640, nested: { enabled: false } };
  for (const name of ['opentv_add_node', 'opentv_update_node']) {
    const { inputShape } = OPENTV_MCP_TOOL_MAP.get(name)!;
    assert.deepEqual(inputShape.data.parse(data), data);
    assert.equal(inputShape.data.parse(undefined), undefined);
    assert.equal(inputShape.data.safeParse(null).success, false);
  }
  const batch = OPENTV_MCP_TOOL_MAP.get('opentv_batch_build_workflow')!;
  const nodes = [{ type: 'image', data }, { type: 'text' }];
  assert.deepEqual(batch.inputShape.nodes.parse([{ ...nodes[0], extra: true }, nodes[1]]), nodes);
});

test('MCP tool errors identify invalid dimensions without coercing strings', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-node-args-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const deps = createDefaultMcpDeps({ projectsRoot: dir, configPath: path.join(dir, 'config.json') });
  const result = await callOpenTvMcpTool('opentv_add_node', {
    projectId: 'p', type: 'image', width: '640',
  }, deps);
  assert.equal(result.isError, true);
  assert.deepEqual(result.structuredContent, { error: result.content[0].text });
  const [issue] = JSON.parse(result.content[0].text);
  assert.equal(issue.code, 'invalid_type');
  assert.deepEqual(issue.path, ['width']);
  assert.ok(issue.message);
});
