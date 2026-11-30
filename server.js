// AshaVaani server: serves the web app and stores visit records.
// Plain Node.js, no dependencies, no API keys needed.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./public/js/parser.js');

const VERSION = '2.1';
const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'visits.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadVisits() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return []; }
}
function saveVisits(list) {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

function send(res, status, body, type) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': type || (isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8'), 'Cache-Control': 'no-store' });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e5) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
  });
}

// Only keep known fields, and always recompute risk on the server so the
// stored flags can never disagree with the rules.
function cleanVisit(input) {
  const v = { name: String(input.name || '').slice(0, 80).trim(), type: input.type === 'newborn' ? 'newborn' : input.type === 'anc' ? 'anc' : null };
  if (!v.name || !v.type) throw new Error('name and type are required');
  const num = (x, lo, hi) => (typeof x === 'number' && x >= lo && x <= hi ? x : undefined);
  if (input.bp && num(input.bp.systolic, 60, 260) && num(input.bp.diastolic, 30, 180)) v.bp = { systolic: input.bp.systolic, diastolic: input.bp.diastolic };
  if (num(input.hb, 2, 20) !== undefined) v.hb = input.hb;
  if (num(input.weightKg, 0.3, 150) !== undefined) v.weightKg = input.weightKg;
  if (!v.bp && input.bpSkipped === true) v.bpSkipped = true;
  if (!v.bp && input.bpNormal === true) v.bpNormal = true;
  if (v.weightKg === undefined && input.weightSkipped === true) v.weightSkipped = true;
  if (num(input.monthsPregnant, 1, 10) !== undefined) v.monthsPregnant = input.monthsPregnant;
  if (num(input.babyAgeDays, 0, 60) !== undefined) v.babyAgeDays = input.babyAgeDays;
  if (input.temp && typeof input.temp === 'object') v.temp = { fever: !!input.temp.fever, celsius: num(input.temp.celsius, 30, 44) ?? null };
  v.symptoms = Array.isArray(input.symptoms) ? input.symptoms.filter((s) => typeof s === 'string').slice(0, 20) : [];
  v.given = Array.isArray(input.given) ? input.given.filter((s) => typeof s === 'string').slice(0, 20) : [];
  v.raw = String(input.raw || '').slice(0, 1000);
  if (validDate(input.nextVisit)) {
    v.nextVisit = input.nextVisit;
    v.nextVisitSource = input.nextVisitSource === 'spoken' ? 'spoken' : 'auto';
    if (input.nextVisitReason && typeof input.nextVisitReason.en === 'string') {
      v.nextVisitReason = { en: input.nextVisitReason.en.slice(0, 160), hi: String(input.nextVisitReason.hi || '').slice(0, 160) };
    }
  }
  v.risk = P.assessRisk(v);
  return v;
}

// 'YYYY-MM-DD' that is a real calendar date
function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = P.fromYmd(s);
  return P.ymd(d) === s;
}

function toCsv(list) {
  const cols = ['createdAt', 'name', 'type', 'monthsPregnant', 'babyAgeDays', 'bp', 'hb', 'weightKg', 'symptoms', 'given', 'riskLevel', 'flags', 'nextVisit', 'nextVisitSource', 'raw'];
  const esc = (x) => '"' + String(x ?? '').replace(/"/g, '""') + '"';
  const rows = list.map((v) => [v.createdAt, v.name, v.type, v.monthsPregnant, v.babyAgeDays, v.bp ? v.bp.systolic + '/' + v.bp.diastolic : '', v.hb, v.weightKg,
    (v.symptoms || []).join(' '), (v.given || []).join(' '), v.risk.level, v.risk.flags.map((f) => f.en).join(' | '), v.nextVisit, v.nextVisitSource, v.raw].map(esc).join(','));
  return '﻿' + cols.join(',') + '\n' + rows.join('\n');
}

async function handleApi(req, res, url) {
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, version: VERSION });
  if (url.pathname === '/api/visits' && req.method === 'GET') return send(res, 200, loadVisits());
  if (url.pathname === '/api/visits' && req.method === 'POST') {
    let v;
    try { v = cleanVisit(await readBody(req)); } catch (e) { return send(res, 400, { error: e.message }); }
    v.id = crypto.randomUUID();
    v.createdAt = new Date().toISOString();
    const list = loadVisits();
    list.unshift(v);
    saveVisits(list);
    return send(res, 201, v);
  }
  if (url.pathname === '/api/visits' && req.method === 'DELETE') { saveVisits([]); return send(res, 200, { ok: true }); }
  const m = url.pathname.match(/^\/api\/visits\/([\w-]+)$/);
  if (m && req.method === 'PATCH') {
    // currently only the next visit date can be changed (set by voice: "Sunita ki agli visit kal")
    let body;
    try { body = await readBody(req); } catch (e) { return send(res, 400, { error: e.message }); }
    if (!validDate(body.nextVisit)) return send(res, 400, { error: 'nextVisit must be YYYY-MM-DD' });
    const list = loadVisits();
    const v = list.find((x) => x.id === m[1]);
    if (!v) return send(res, 404, { error: 'visit not found' });
    v.nextVisit = body.nextVisit;
    v.nextVisitSource = 'spoken';
    delete v.nextVisitReason;
    v.updatedAt = new Date().toISOString();
    saveVisits(list);
    return send(res, 200, v);
  }
  if (m && req.method === 'DELETE') {
    const list = loadVisits().filter((v) => v.id !== m[1]);
    saveVisits(list);
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/api/export.csv') {
    res.setHeader('Content-Disposition', 'attachment; filename="ashavaani-visits.csv"');
    return send(res, 200, toCsv(loadVisits()), 'text/csv; charset=utf-8');
  }
  return send(res, 404, { error: 'not found' });
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'forbidden');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'not found');
    send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream');
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((e) => send(res, 500, { error: e.message }));
  } else {
    serveStatic(req, res, url);
  }
});

server.listen(PORT, '0.0.0.0', () => console.log('AshaVaani running on http://localhost:' + PORT));
