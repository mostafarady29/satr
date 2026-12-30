'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const start = require('./server.cjs');

async function main() {
  const server = start(0, true);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  try {
  // 1) Page is served and the inline script parses.
  const page = await (await fetch(origin)).text();
  assert.match(page, /سطر \| مختبر الويب/);
  new Function(page.split('<script>')[1].split('</script>')[0]);

  // 2) Health check.
  const health = await fetch(`${origin}/healthz`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).app, 'satr');

  async function api(data, status = 200, headers = {}) {
    const r = await fetch(`${origin}/api`, data
      ? { method: 'POST', headers: { origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) }
      : {});
    assert.equal(r.status, status);
    return r.json();
  }

  // 3) CSRF / content-type guards.
  await api({ id: 0, answer: 1 }, 403, { origin: 'https://evil.example' });
  await api({ id: 0, answer: 1 }, 403, { 'Content-Type': 'text/plain' });
  await api({}, 400);

  // 4) Fresh progress.
  assert.deepEqual((await api()).done, []);

  // 5) Wrong answers are reported without being saved; invalid ids are rejected.
  assert.deepEqual(await api({ id: 0, answer: 0 }), { wrong: true });
  assert.deepEqual((await api()).done, []);
  await api({ id: 6, answer: 1 }, 400);
  await api({ id: -1, answer: 1 }, 400);

  // 6) Correct answers are saved and are idempotent.
  const answers = [1, 2, 0, 1, 0, 2];
  for (const [id, answer] of answers.entries()) {
    const res = await api({ id, answer });
    assert.ok(res.done.includes(id));
  }
  assert.deepEqual((await api()).done, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual((await api({ id: 0, answer: 1 })).done, [0, 1, 2, 3, 4, 5]);

    console.log('Satr PASS');
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
