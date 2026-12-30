'use strict';

// سطر (SATR) — مختبر تطوير ويب تفاعلي: 6 دروس (HTML / CSS / JavaScript) + اختبارات + حفظ التقدم.
// الخادم: Node.js HTTP + REST/JSON + SQLite عبر node:sqlite (بدون أي اعتماديات خارجية).

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

// Correct choice index for each lesson (0-based): HTML, HTML, CSS, CSS, JS, JS.
const ANSWERS = [1, 2, 0, 1, 0, 2];

const PAGE = fs.readFileSync(path.join(__dirname, 'Satr.html'));
const HOST = process.env.HOST || '0.0.0.0';
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

// CSRF guard: only same-origin JSON POSTs are accepted (works locally and behind Render's proxy).
function sameOrigin(req) {
  try {
    const origin = req.headers.origin;
    if (!origin) return false;
    const forwarded = req.headers['x-forwarded-host'];
    const host = String(forwarded || req.headers.host || '').split(',')[0].trim().toLowerCase();
    return Boolean(host) && new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

/**
 * Starts the Satr server.
 * @param {number} [port] 0 picks a random free port (useful for tests).
 * @param {boolean} [memory] use an in-memory SQLite database.
 */
function start(port = Number(process.env.PORT) || 4918, memory = false) {
  const dbFile = memory ? ':memory:' : process.env.SATR_DB || path.join(__dirname, 'data', 'satr.sqlite');
  if (dbFile !== ':memory:') fs.mkdirSync(path.dirname(dbFile), { recursive: true });

  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE IF NOT EXISTS progress (id INTEGER PRIMARY KEY)');

  const state = () => ({ done: db.prepare('SELECT id FROM progress ORDER BY id').all().map((row) => row.id) });

  function change(input) {
    const fail = () => {
      throw new Error('invalid');
    };
    if (!Number.isInteger(input.id) || input.id < 0 || input.id >= ANSWERS.length) fail();
    if (input.answer !== ANSWERS[input.id]) return { wrong: true };
    db.prepare('INSERT OR IGNORE INTO progress VALUES (?)').run(input.id);
    return state();
  }

  const app = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', CSP);

    const { pathname } = new URL(req.url, 'http://localhost');

    if (pathname === '/healthz' && req.method === 'GET') {
      return json(res, 200, { ok: true, app: 'satr' });
    }
    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }
    if (pathname === '/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(PAGE);
    }
    if (pathname !== '/api') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    if (req.method === 'GET') return json(res, 200, state());

    const isJson = String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json');
    if (req.method !== 'POST' || !isJson || !sameOrigin(req)) return json(res, 403, {});

    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) throw new Error('too large');
      }
      const data = JSON.parse(body);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('bad body');

      db.exec('BEGIN IMMEDIATE');
      try {
        const result = change(data);
        db.exec('COMMIT');
        json(res, 200, result);
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    } catch {
      json(res, 400, {});
    }
  });

  app.on('close', () => {
    try {
      db.close();
    } catch {
      /* already closed */
    }
  });

  return app.listen(port, HOST);
}

module.exports = start;

if (require.main === module) {
  const app = start();
  app.on('listening', () => {
    const { port } = app.address();
    console.log(`Satr (سطر) running on http://127.0.0.1:${port}`);
    if (process.argv.includes('--open')) execFile('explorer.exe', [`http://127.0.0.1:${port}`]);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => app.close(() => process.exit(0)));
  }
}
