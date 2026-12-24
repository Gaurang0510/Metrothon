import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GullyPassDB } from '../src/db.ts';
import { createInitialStore } from '../../shared/seedData.ts';

test('a warm Vercel instance retries failed startup and shares a successful app', async t => {
  Object.assign(process.env, {
    VERCEL: '1', SUPABASE_URL: 'https://test.invalid', SUPABASE_SECRET_KEY: 'test-only',
  });
  const { getExpressApp } = await import('../src/index.ts');
  let attempts = 0;
  t.mock.method(GullyPassDB.prototype, 'init', async () => {
    if (++attempts === 1) throw new Error('Schema unavailable');
    return createInitialStore();
  });

  await assert.rejects(getExpressApp(), /Schema unavailable/);
  const [first, second] = await Promise.all([getExpressApp(), getExpressApp()]);
  assert.equal(first, second);
  assert.equal(await getExpressApp(), first);
  assert.equal(attempts, 2);
});
