// AshaVaani server: serves the web app and stores visit records.
// Plain Node.js (no dependencies, no API keys). Run: node server.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./public/js/parser.js');

const VERSION = '3.0';
const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'visits.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 100 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon'
};
// how a next-visit date was decided: said in the note / told by the ASHA when asked /
// guideline suggestion she did not change / routine schedule for a healthy mother or baby
const NEXT_VISIT_SOURCES = new Set(['spoken', 'asha', 'suggested', 'schedule']);
const KNOWN_SYMPTOMS = new Set(['bleeding', 'headache', 'blurredVision', 'swelling', 'convulsions', 'abdominalPain', 'waterLeak', 'breathless',
  'reducedMovement', 'twins', 'notFeeding', 'fastBreathing', 'chestIndrawing', 'lethargy', 'jaundice', 'cordInfection', 'vomiting', 'cold']);
const KNOWN_GIVEN = new Set(['iron', 'calcium', 'vaccine', 'ors', 'deworming']);

// ---------- storage: one JSON file, written atomically ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
function loadVisits() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return []; }
}
function saveVisits(list) {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

// ---------- http helpers ----------
function send(res, status, body, type) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': type || (isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8'),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(isJson ? JSON.stringify(body) : body);
}
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > MAX_BODY) { reject(new HttpError(413, 'request too large')); req.destroy(); }
    });
    req.on('end', () => {
      let body;
      try { body = data ? JSON.parse(data) : {}; } catch { return reject(new HttpError(400, 'invalid JSON')); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(new HttpError(400, 'expected a JSON object'));
      resolve(body);
    });
    req.on('error', reject);
  });
}

// ---------- validation: keep only known fields; risk is always recomputed here ----------
function cleanVisit(input) {
  const type = input.type === 'newborn' || input.type === 'anc' ? input.type : null;
  const v = { name: String(input.name || '').slice(0, 80).trim(), type };
  if (!v.name || !v.type) throw new HttpError(400, 'name and type are required');
  const num = (x, lo, hi) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : undefined);
  if (input.bp && num(input.bp.systolic, 60, 260) !== undefined && num(input.bp.diastolic, 30, 180) !== undefined) {
    v.bp = { systolic: input.bp.systolic, diastolic: input.bp.diastolic };
  }
  if (num(input.hb, 2, 20) !== undefined) v.hb = input.hb;
  if (num(input.weightKg, 0.3, 150) !== undefined) v.weightKg = input.weightKg;
  if (!v.bp && input.bpSkipped === true) v.bpSkipped = true;
  if (!v.bp && input.bpNormal === true) v.bpNormal = true;
  if (v.weightKg === undefined && input.weightSkipped === true) v.weightSkipped = true;
  if (num(input.monthsPregnant, 1, 10) !== undefined) v.monthsPregnant = input.monthsPregnant;
  if (num(input.babyAgeDays, 0, 500) !== undefined) v.babyAgeDays = input.babyAgeDays;
  if (v.type === 'newborn' && input.homeBirth === true) v.homeBirth = true;
  if (input.temp && typeof input.temp === 'object') v.temp = { fever: !!input.temp.fever, celsius: num(input.temp.celsius, 30, 44) ?? null };
  v.symptoms = Array.isArray(input.symptoms) ? [...new Set(input.symptoms.filter((s) => KNOWN_SYMPTOMS.has(s)))] : [];
  v.given = Array.isArray(input.given) ? [...new Set(input.given.filter((s) => KNOWN_GIVEN.has(s)))] : [];
  v.raw = String(input.raw || '').slice(0, 1000);
  if (P.isValidYmd(input.nextVisit)) {
    v.nextVisit = input.nextVisit;
    v.nextVisitSource = NEXT_VISIT_SOURCES.has(input.nextVisitSource) ? input.nextVisitSource : 'schedule';
    if (input.nextVisitReason && typeof input.nextVisitReason.en === 'string') {
      v.nextVisitReason = { en: input.nextVisitReason.en.slice(0, 160), hi: String(input.nextVisitReason.hi || '').slice(0, 160) };
    }
  }
  v.risk = P.assessRisk(v);
  return v;
}

function toCsv(list) {
  const cols = ['createdAt', 'name', 'type', 'monthsPregnant', 'babyAgeDays', 'bp', 'hb', 'weightKg', 'symptoms', 'given',
    'riskLevel', 'flags', 'nextVisit', 'nextVisitSource', 'raw'];
  // quote everything; prefix cells that a spreadsheet would run as a formula
  const esc = (x) => { let s = String(x ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const rows = list.map((v) => [v.createdAt, v.name, v.type, v.monthsPregnant, v.babyAgeDays, v.bp ? v.bp.systolic + '/' + v.bp.diastolic : '',
    v.hb, v.weightKg, (v.symptoms || []).join(' '), (v.given || []).join(' '), v.risk.level, v.risk.flags.map((f) => f.en).join(' | '),
    v.nextVisit, v.nextVisitSource, v.raw].map(esc).join(','));
  return '﻿' + cols.join(',') + '\n' + rows.join('\n');
}

// ---------- API ----------
async function handleApi(req, res, url) {
  const { pathname } = url;
  if (pathname === '/api/health') return send(res, 200, { ok: true, version: VERSION });
  if (pathname === '/api/visits') {
    if (req.method === 'GET') return send(res, 200, loadVisits());
    if (req.method === 'POST') {
      const v = cleanVisit(await readJson(req));
      v.id = crypto.randomUUID();
      v.createdAt = new Date().toISOString();
      const list = loadVisits();
      list.unshift(v);
      saveVisits(list);
      return send(res, 201, v);
    }
    if (req.method === 'DELETE') { saveVisits([]); return send(res, 200, { ok: true }); }
    throw new HttpError(405, 'method not allowed');
  }
  const m = pathname.match(/^\/api\/visits\/([\w-]{1,64})$/);
  if (m) {
    if (req.method === 'PATCH') {
      // only the next visit date can be changed ("Sunita ki agli visit kal")
      const body = await readJson(req);
      if (!P.isValidYmd(body.nextVisit)) throw new HttpError(400, 'nextVisit must be a date like 2026-12-01');
      const list = loadVisits();
      const v = list.find((x) => x.id === m[1]);
      if (!v) throw new HttpError(404, 'visit not found');
      v.nextVisit = body.nextVisit;
      v.nextVisitSource = 'asha';
      delete v.nextVisitReason;
      v.updatedAt = new Date().toISOString();
      saveVisits(list);
      return send(res, 200, v);
    }
    if (req.method === 'DELETE') {
      saveVisits(loadVisits().filter((v) => v.id !== m[1]));
      return send(res, 200, { ok: true });
    }
    throw new HttpError(405, 'method not allowed');
  }
  if (pathname === '/api/export.csv') {
    res.setHeader('Content-Disposition', 'attachment; filename="ashavaani-visits.csv"');
    return send(res, 200, toCsv(loadVisits()), 'text/csv; charset=utf-8');
  }
  throw new HttpError(404, 'not found');
}

// ---------- static files ----------
function serveStatic(req, res, url) {
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'bad request'); }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'forbidden');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'not found');
    send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream');
  });
}

function createServer() {
  return http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, 'bad request'); }
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
    handleApi(req, res, url).catch((e) => {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'server error' : e.message });
    });
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, '0.0.0.0', () => console.log('AshaVaani ' + VERSION + ' running on http://localhost:' + PORT));
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

module.exports = { createServer, cleanVisit, toCsv, VERSION };
