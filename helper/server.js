'use strict';
// Local helper for the Stremio Plus Picture-in-Picture plugin. Binds to 127.0.0.1 only.
// Idle cost: sleeping Node process. mpv is only started when PiP is opened.
const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, spawnSync } = require('child_process');

const PORT = parseInt(process.env.PIP_PORT || '47812', 10);
const PIPE = '\\\\.\\pipe\\splus-pip';
const ALLOWED = new Set(['https://web.stremio.com', 'https://app.strem.io']);
const GRIP = path.join(__dirname, 'grip.exe');
const CORNERS = { br: '98%:95%', bl: '2%:95%', tr: '98%:5%', tl: '2%:5%' };

function findMpv() {
  const local = path.join(__dirname, 'mpv', 'mpv.exe');
  if (fs.existsSync(local)) return local;
  try {
    const r = spawnSync('where', ['mpv'], { encoding: 'utf8', windowsHide: true });
    const l = (r.stdout || '').split(/\r?\n/)[0].trim();
    if (l && fs.existsSync(l)) return l;
  } catch (_) {}
  return null;
}

let proc = null, gripProc = null;
let state = { running: false, time: null, ended: false };
let pipe = null, poll = null;

function killGrip() { if (gripProc) { try { gripProc.kill(); } catch (_) {} gripProc = null; } }

function stopPoll() {
  if (poll) clearInterval(poll);
  poll = null;
  if (pipe) { try { pipe.destroy(); } catch (_) {} pipe = null; }
}

function startPoll() {
  stopPoll();
  let tries = 0;
  const connect = () => {
    const s = net.connect(PIPE);
    let buf = '';
    s.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try { const m = JSON.parse(line); if (m.request_id === 7 && typeof m.data === 'number') state.time = m.data; } catch (_) {}
      }
    });
    s.on('error', () => { if (proc && ++tries < 40) setTimeout(connect, 250); });
    s.on('connect', () => {
      pipe = s;
      poll = setInterval(() => { try { s.write('{"command":["get_property","time-pos"],"request_id":7}\n'); } catch (_) {} }, 1000);
    });
  };
  connect();
}

function stremioMonitor() {
  try {
    if (!fs.existsSync(GRIP)) return null;
    const r = spawnSync(GRIP, ['--monitor'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const n = (r.stdout || '').trim();
    const m = /^(\d+) /.exec(n);
    return m ? parseInt(m[1], 10) : null;
  } catch (_) { return null; }
}

function openPip(o) {
  const mpv = findMpv();
  if (!mpv) return { ok: false, error: 'mpv-missing' };
  if (!/^https?:\/\//i.test(String(o.url || ''))) return { ok: false, error: 'bad-url' };
  closePip();
  const num = (v, d, lo, hi) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const size = num(o.size, 33, 10, 90);
  const time = num(o.time, 0, 0, 1e7);
  const args = [
    '--no-config', '--ytdl=no', '--load-scripts=no', '--ontop', '--title-bar=no', '--snap-window', '--keepaspect-window',
    '--autofit=' + size + '%', '--geometry=' + (CORNERS[o.corner] || CORNERS.br),
    '--hwdec=auto-safe', '--force-window=immediate', '--keep-open=no', '--osd-level=1',
    '--input-ipc-server=' + PIPE, '--input-conf=' + path.join(__dirname, 'pip-input.conf'),
    '--start=' + time, '--volume=' + num(o.volume, 100, 0, 130), '--speed=' + num(o.speed, 1, 0.25, 4),
    '--force-media-title=' + String(o.title || 'Picture in Picture').replace(/[\r\n]/g, ' ').slice(0, 200)
  ];
  const ui = num(o.uiScale, 2.2, 1, 4);
  args.push('--script-opts=osc-scalewindowed=' + ui + ',osc-scalefullscreen=' + ui);
  const mon = stremioMonitor();
  if (mon !== null && mon < 32) args.push('--screen=' + mon, '--fs-screen=' + mon);
  if (o.mute) args.push('--mute=yes');
  (Array.isArray(o.headers) ? o.headers : []).slice(0, 20).forEach((h) => {
    if (typeof h === 'string' && /^[\w-]+:/.test(h)) args.push('--http-header-fields-append=' + h.replace(/[\r\n]/g, ''));
  });
  args.push('--', o.url);
  state = { running: true, time, ended: false };
  if (process.env.PIP_DEBUG) args.unshift('--log-file=' + process.env.PIP_DEBUG);
  const me = spawn(mpv, args, { stdio: 'ignore', windowsHide: false });
  proc = me;
  if (fs.existsSync(GRIP) && me.pid) { try { gripProc = spawn(GRIP, [String(me.pid)], { stdio: 'ignore', windowsHide: true }); gripProc.on('error', () => {}); } catch (_) {} }
  const done = () => { if (proc === me) { proc = null; state.running = false; state.ended = true; stopPoll(); killGrip(); } };
  me.on('exit', done);
  me.on('error', done);
  startPoll();
  return { ok: true };
}

function closePip() {
  if (proc) {
    const p = proc; proc = null;
    state.running = false; state.ended = true;
    stopPoll(); killGrip();
    try { p.kill(); } catch (_) {}
  }
}

function send(res, code, obj) {
  const b = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(b) });
  res.end(b);
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin) {
    if (!ALLOWED.has(origin)) return send(res, 403, { ok: false, error: 'origin' });
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, mpv: !!findMpv() });
  if (req.method === 'GET' && req.url === '/status') return send(res, 200, state);
  if (req.method === 'POST' && req.url === '/close') { closePip(); return send(res, 200, Object.assign({ ok: true }, state)); }
  if (req.method === 'POST' && req.url === '/volume') {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 1e3) req.destroy(); });
    req.on('end', () => {
      let o;
      try { o = JSON.parse(body); } catch (_) { return send(res, 400, { ok: false, error: 'json' }); }
      if (!pipe || !proc) return send(res, 200, { ok: false, error: 'not-running' });
      const v = Number(o.volume);
      try {
        if (Number.isFinite(v)) pipe.write(JSON.stringify({ command: ['set_property', 'volume', Math.min(130, Math.max(0, v))] }) + '\n');
        if (typeof o.mute === 'boolean') pipe.write(JSON.stringify({ command: ['set_property', 'mute', o.mute] }) + '\n');
      } catch (_) {}
      send(res, 200, { ok: true });
    });
    return;
  }
  if (req.method === 'POST' && req.url === '/open') {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 1e5) req.destroy(); });
    req.on('end', () => {
      let o;
      try { o = JSON.parse(body); } catch (_) { return send(res, 400, { ok: false, error: 'json' }); }
      send(res, 200, openPip(o || {}));
    });
    return;
  }
  send(res, 404, { ok: false });
});
server.listen(PORT, '127.0.0.1', () => console.log('PiP helper on 127.0.0.1:' + PORT));
process.on('exit', closePip);
