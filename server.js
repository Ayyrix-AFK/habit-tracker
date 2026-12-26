'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./db');

const PORT = Number(process.env.PORT) || 3001;
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function isValidHabit(h) {
  return h &&
    typeof h.id === 'string' && h.id.length > 0 &&
    typeof h.title === 'string' && h.title.trim().length > 0 &&
    typeof h.color === 'string' &&
    Array.isArray(h.daysOfWeek) && h.daysOfWeek.length > 0 &&
    typeof h.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.createdAt);
}

async function handleApi(req, res, pathname) {
  const method = req.method;

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, db: 'sqlite' });
  }

  if (method === 'GET' && pathname === '/api/state') {
    return sendJson(res, 200, store.getFullState());
  }

  if (method === 'POST' && pathname === '/api/habits') {
    const body = await readJsonBody(req);
    if (!isValidHabit(body)) return sendJson(res, 400, { error: 'Invalid habit payload' });
    const created = store.createHabit({
      id: body.id,
      title: body.title.trim().slice(0, 60),
      color: body.color,
      daysOfWeek: body.daysOfWeek,
      goal: Math.max(1, Math.min(365, Number(body.goal) || 21)),
      createdAt: body.createdAt,
      archived: Boolean(body.archived)
    });
    return sendJson(res, 201, created);
  }

  if (method === 'POST' && pathname === '/api/habits/restore') {
    const body = await readJsonBody(req);
    if (!isValidHabit(body.habit)) return sendJson(res, 400, { error: 'Invalid habit payload' });
    const dates = Array.isArray(body.dates) ? body.dates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
    store.restoreHabit(body.habit, dates);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname.startsWith('/api/habits/')) {
    const id = decodeURIComponent(pathname.slice('/api/habits/'.length));
    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const updated = store.updateHabit(id, body);
      if (!updated) return sendJson(res, 404, { error: 'Habit not found' });
      return sendJson(res, 200, updated);
    }
    if (method === 'DELETE') {
      const deleted = store.deleteHabit(id);
      if (!deleted) return sendJson(res, 404, { error: 'Habit not found' });
      return sendJson(res, 200, { deleted });
    }
  }

  if (method === 'POST' && pathname === '/api/logs/toggle') {
    const body = await readJsonBody(req);
    if (typeof body.habitId !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date || '')) {
      return sendJson(res, 400, { error: 'Invalid log toggle payload' });
    }
    const done = store.toggleLog(body.habitId, body.date);
    return sendJson(res, 200, { done });
  }

  if (method === 'POST' && pathname === '/api/state/replace') {
    const body = await readJsonBody(req);
    const habits = Array.isArray(body.habits) ? body.habits.filter(isValidHabit) : [];
    const logs = body.logs && typeof body.logs === 'object' ? body.logs : {};
    store.replaceAllState({ habits, logs });
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'API route not found' });
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(ROOT, rel);
  if (!resolved.startsWith(ROOT + path.sep) && resolved !== ROOT) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url.pathname);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end('Method Not Allowed');
      return;
    }
    serveStatic(res, url.pathname);
  } catch (err) {
    console.error(err);
    const status = err.message === 'Invalid JSON' ? 400 : 500;
    sendJson(res, status, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, () => {
  console.log(`Пульс server listening on http://localhost:${PORT}`);
  console.log(`SQLite database: ${store.DB_PATH}`);
});
