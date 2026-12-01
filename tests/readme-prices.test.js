// The README's price column must say what the tool description (and so the service) charges.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('README price column: a tool whose description states a USDC price shows exactly that price, never "free"', () => {
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const rows = readme.split('\n').filter((l) => /^\| `[a-z_0-9]+` \|/.test(l));
  assert.ok(rows.length >= 10, 'tool table found');
  for (const row of rows) {
    const m = row.match(/^\| `([a-z_0-9]+)` \| ([^|]+?) \| (.*) \|$/);
    assert.ok(m, `unreadable row: ${row.slice(0, 60)}`);
    const [, name, price, description] = m;
    const stated = description.match(/\$([0-9.]+) USDC/);
    if (stated) assert.equal(price, '$' + stated[1], `${name}: README says ${price}, its description charges $${stated[1]}`);
  }
});
