// Serves funnelhaus.co outside Vercel (on the Dokploy VPS): the static pages
// plus the functions in api/, with the small parts of Vercel's request and
// response helpers they use (req.query, req.body, res.status/json/send/redirect)
// and the /careers/:slug rewrite from vercel.json. No dependencies.

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const MAX_BODY = 5 * 1024 * 1024; // the application form allows a 4MB CV

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
};

// Files that are part of the server, never sent as pages.
const PRIVATE = new Set(['server.js', 'package.json', 'package-lock.json', 'vercel.json']);

// ── Vercel-style helpers ────────────────────────────

function addHelpers(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (value) => {
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(value));
    return res;
  };
  res.send = (body) => {
    if (body !== null && typeof body === 'object' && !Buffer.isBuffer(body)) return res.json(body);
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(body);
    return res;
  };
  res.redirect = (statusOrUrl, maybeUrl) => {
    const [code, url] = typeof statusOrUrl === 'number' ? [statusOrUrl, maybeUrl] : [307, statusOrUrl];
    res.statusCode = code;
    res.setHeader('Location', url);
    res.end();
    return res;
  };
}

// Reads the whole request body once, keeps it readable for functions that
// stream it themselves (apply.js), and parses JSON and URL-encoded forms into
// req.body like Vercel does.
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks);
  req[Symbol.asyncIterator] = async function* () {
    if (raw.length) yield raw;
  };

  const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!raw.length) req.body = undefined;
  else if (type === 'application/json') {
    try {
      req.body = JSON.parse(raw.toString('utf8'));
    } catch {
      throw Object.assign(new Error('invalid JSON'), { status: 400 });
    }
  } else if (type === 'application/x-www-form-urlencoded') {
    req.body = Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
  } else if (type.startsWith('text/')) req.body = raw.toString('utf8');
  else req.body = raw;
}

// ── Functions ───────────────────────────────────────

function loadFunction(name) {
  if (!/^[a-z0-9-]+$/i.test(name)) return null;
  const file = path.join(ROOT, 'api', `${name}.js`);
  if (!fs.existsSync(file)) return null;
  return require(file);
}

async function runFunction(name, req, res, query) {
  const handler = loadFunction(name);
  if (!handler) return notFound(res);
  req.query = query;
  try {
    await readBody(req);
    await handler(req, res);
  } catch (err) {
    console.error(`api/${name} failed:`, err);
    if (!res.headersSent) res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong' });
    else res.end();
  }
}

// ── Static files ────────────────────────────────────

function staticFile(pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
  if (rel.split('/').some((part) => part.startsWith('.') || part === 'api' || part === 'node_modules')) return null;
  if (PRIVATE.has(rel)) return null;

  const base = path.join(ROOT, rel);
  if (!base.startsWith(ROOT)) return null;
  for (const candidate of [base, path.join(base, 'index.html'), `${base}.html`]) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {}
  }
  return null;
}

function sendFile(file, req, res) {
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', type.startsWith('text/html') ? 'public, max-age=0, must-revalidate' : 'public, max-age=3600');
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

function notFound(res) {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end('<!doctype html><title>Not found · FunnelHaus</title><p style="font-family:sans-serif;padding:2rem">Page not found. <a href="/">Go to funnelhaus.co</a></p>');
}

// ── Server ──────────────────────────────────────────

const server = http.createServer(async (req, res) => {
  addHelpers(res);
  const url = new URL(req.url, 'http://localhost');
  const query = Object.fromEntries(url.searchParams);

  // vercel.json: /careers/:slug → /api/careers?slug=:slug
  const career = url.pathname.match(/^\/careers\/([^/]+)\/?$/);
  if (career) return runFunction('careers', req, res, { ...query, slug: decodeURIComponent(career[1]) });

  const api = url.pathname.match(/^\/api\/([^/]+?)\/?$/);
  if (api) {
    if (api[1].startsWith('_')) return notFound(res); // shared helpers, not endpoints
    return runFunction(api[1], req, res, query);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).send('Method not allowed');
  }
  const file = staticFile(url.pathname);
  return file ? sendFile(file, req, res) : notFound(res);
});

server.listen(PORT, '0.0.0.0', () => console.log(`funnelhaus.co listening on ${PORT}`));
