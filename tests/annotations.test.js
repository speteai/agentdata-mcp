import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, isFree, toolAnnotations } from '../index.js';

// With a buyer key set, a paid tool pays from that wallet. Marked read-only, a
// client could run it without asking: the one thing these hints must get right.
test('paid tools are never read-only, free tools are', () => {
  for (const t of TOOLS) {
    const a = toolAnnotations(t);
    assert.equal(a.readOnlyHint, isFree(t), t.name);
    assert.equal(a.idempotentHint, isFree(t), `${t.name}: a paid call pays again`);
    assert.equal(a.destructiveHint, false, t.name);
    assert.equal(a.openWorldHint, true, t.name);
  }
  assert.deepEqual(TOOLS.filter(isFree).map((t) => t.name).sort(),
    ['get_signal_calibration', 'get_tool_pricing', 'try_memecoin_risk', 'try_sentiment']);
});

// A paid tool without a price would read as free to anyone skimming, and as paid
// to these hints. (Free samples may name the price of their paid counterpart.)
test('every paid tool quotes its price', () => {
  for (const t of TOOLS.filter((x) => !isFree(x))) assert.match(t.description, /\$[0-9.]+ USDC/, t.name);
});

test('instructions name the main tools; every tool has a short title; paid tools carry their price as data', async () => {
  const { MCP_INSTRUCTIONS, toolListEntry } = await import('../index.js');
  assert.ok(MCP_INSTRUCTIONS.length >= 800 && MCP_INSTRUCTIONS.length <= 4096);
  for (const n of ['get_memecoin_risk', 'get_wallet_risk', 'get_tool_pricing']) assert.ok(MCP_INSTRUCTIONS.includes(n), n);
  for (const t of TOOLS) {
    const e = toolListEntry(t);
    assert.ok(e.title && e.title.length <= 40 && e.annotations.title === e.title, t.name);
    if (isFree(t)) assert.equal(e._meta, undefined, t.name);
    else assert.match(e._meta['com.agentdata-api/price'].usdc, /^0\.\d+$/, t.name);
  }
});
