import * as L from './logic.js';
import { audioInit, sfx, setMuted, isMuted, musicTick, vib } from './audio.js';
import * as K from './cosmetics.js';

const $ = s => document.querySelector(s);
const canvas = $('#board');
const ctx = canvas.getContext('2d');
const fxc = $('#fx');
const fx = fxc.getContext('2d');
let rng = L.makeRng();
const wait = ms => new Promise(r => setTimeout(r, ms));
const num = n => Math.round(n).toLocaleString('de-CH');
const CUR = '◈'; // Vault-Taler: Währung im Tresor
const fmt = n => CUR + ' ' + num(n);
const fmtC = n => '◎ ' + num(n); // Chips am Tisch (während eines Runs)
const SB_URL = 'https://fdscunruneukpgdsqgmk.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZkc2N1bnJ1bmV1a3BnZHNxZ21rIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2Nzk2NzcsImV4cCI6MjExMTI1NTY3N30.mcTJapOPA0ZI_3QvnMqR_3EblO1hcmfxbQAbxE1VblA';
function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
const weekSeed = wk => [...wk].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function sbFetch(path, opts = {}) {
  const res = await fetch(SB_URL + '/rest/v1/' + path, {
    ...opts,
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.status === 201 || res.status === 204 ? null : res.json();
}
async function loadBoard(week) {
  const rows = await sbFetch(`orbvault_scores?week=eq.${week}&select=name,floor,cash&order=floor.desc,cash.desc&limit=200`);
  const best = new Map();
  for (const r of rows) if (!best.has(r.name)) best.set(r.name, r);
  return [...best.values()];
}
let tournament = false;
const fmtMult = m => (m >= 10 ? Math.round(m) : Math.round(m * 10) / 10) + 'x';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOutBack = t => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
const easeOutElastic = t => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1);

// ---------- Farben ----------
const C = {
  cyan: [236, 224, 190], mag: [232, 160, 126], gold: [233, 196, 106], white: [255, 250, 238],
  red: [217, 90, 90], green: [190, 220, 160], violet: [150, 112, 60], dim: [130, 122, 108],
};
const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const tierColor = m => (m >= 20 ? C.gold : m >= 4 ? C.mag : m >= 1 ? C.cyan : C.dim);
const SERIF = 'Didot, "Bodoni 72", "Bodoni MT", "Playfair Display", "Times New Roman", Georgia, serif';

// ---------- Sprites (vorgerendert, additiv gezeichnet = schnell auf dem Handy) ----------
const spriteCache = new Map();
const talerImg = new Image();
let talerReady = false;
talerImg.onload = () => { talerReady = true; spriteCache.delete('coin'); for (const k of [...spriteCache.keys()]) if (k.startsWith('bill')) spriteCache.delete(k); };
talerImg.src = 'icons/taler.svg';
const rich = t => String(t).replaceAll('◈', '<i class="tl"></i>');
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function glowSprite(col) {
  const key = 'g' + col;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const c = makeCanvas(128, 128), g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, rgba(col, 1)); gr.addColorStop(0.18, rgba(col, 0.65));
  gr.addColorStop(0.45, rgba(col, 0.16)); gr.addColorStop(1, rgba(col, 0));
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  spriteCache.set(key, c); return c;
}
function orbSprite(col) {
  const key = 'o' + col;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const c = makeCanvas(96, 96), g = c.getContext('2d');
  const gr = g.createRadialGradient(36, 34, 2, 48, 48, 44);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.25, rgba(col.map(v => Math.min(255, v + 80)), 1));
  gr.addColorStop(0.7, rgba(col, 1));
  gr.addColorStop(1, rgba(col.map(v => v * 0.3), 1));
  g.fillStyle = gr; g.beginPath(); g.arc(48, 48, 44, 0, Math.PI * 2); g.fill();
  // Randlicht
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3;
  g.beginPath(); g.arc(48, 48, 41, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
  // Glanzpunkt
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.ellipse(34, 30, 11, 7, -0.6, 0, Math.PI * 2); g.fill();
  spriteCache.set(key, c); return c;
}
function chipSprite() {
  if (spriteCache.has('chip')) return spriteCache.get('chip');
  const c = makeCanvas(64, 64), g = c.getContext('2d');
  g.fillStyle = '#0d0c0b'; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#e9c46a'; g.lineWidth = 6;
  for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(32, 32, 27, i * Math.PI / 4 - 0.14, i * Math.PI / 4 + 0.14); g.stroke(); }
  g.lineWidth = 1.5; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(32, 32, 19, 0, Math.PI * 2); g.strokeStyle = 'rgba(233,196,106,0.8)'; g.stroke();
  const gr = g.createRadialGradient(28, 26, 2, 32, 32, 18);
  gr.addColorStop(0, '#2b2620'); gr.addColorStop(1, '#0d0c0b');
  g.fillStyle = gr; g.beginPath(); g.arc(32, 32, 17.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#e9c46a'; g.font = `400 20px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('V', 32, 33);
  spriteCache.set('chip', c); return c;
}
function coinSprite() {
  if (spriteCache.has('coin')) return spriteCache.get('coin');
  const c = makeCanvas(64, 64), g = c.getContext('2d');
  if (talerReady) g.drawImage(talerImg, 0, 0, 64, 64);
  else { g.fillStyle = '#ffcf3a'; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill(); }
  if (talerReady) spriteCache.set('coin', c);
  return c;
}
// Stilisierte Spielgeld-Note (bewusst kein echtes Banknoten-Design)
function billSprite(v) {
  const key = 'bill' + v;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const cols = { 100: ['#2a2620', '#0d0c0b'], 200: ['#3a2a22', '#120c0a'], 1000: ['#f0d27f', '#8c6417'] };
  const [a, b] = cols[v] || cols[100];
  const c = makeCanvas(120, 60), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 120, 60);
  gr.addColorStop(0, a); gr.addColorStop(1, b);
  g.fillStyle = gr; g.fillRect(0, 0, 120, 60);
  g.strokeStyle = v === 1000 ? 'rgba(60,40,5,0.8)' : 'rgba(233,196,106,0.85)'; g.lineWidth = 1.5; g.strokeRect(4, 4, 112, 52); g.strokeRect(7, 7, 106, 46);
  g.fillStyle = v === 1000 ? '#2a1d05' : '#e9c46a'; g.font = `400 24px ${SERIF}`; g.textBaseline = 'middle'; g.fillText(String(v), 14, 34);
  g.font = '800 10px system-ui'; g.fillText('VAULT CHIPS', 12, 13);
  if (talerReady) spriteCache.set(key, c);
  return c;
}
function studSprite() {
  if (spriteCache.has('stud')) return spriteCache.get('stud');
  const c = makeCanvas(32, 32), g = c.getContext('2d');
  const gr = g.createRadialGradient(12, 11, 1, 16, 16, 15);
  gr.addColorStop(0, '#fffbe8'); gr.addColorStop(0.35, '#f0d27f'); gr.addColorStop(0.75, '#a77a1c'); gr.addColorStop(1, '#4a3407');
  g.fillStyle = gr; g.beginPath(); g.arc(16, 16, 14, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1.5; g.stroke();
  spriteCache.set('stud', c); return c;
}
function drawGlow(c2, col, x, y, r, a = 1) {
  if (a <= 0.003) return;
  c2.globalAlpha = Math.min(1, a);
  c2.drawImage(glowSprite(col), x - r, y - r, r * 2, r * 2);
}

// ---------- Meta (persistiert) ----------
const META_DEFAULT = { best: 0, runs: 0, wins: 0, grand: 2500, bestHit: 0, muted: false, name: '', skin: 'pearl', table: 'noir', premium: false, boosts: 0, zustupfLog: [], limit: 30, limitPending: null, lockUntil: 0, adult: false, wallet: 500, refillAt: 0, lastBuyIn: 100 };
function loadMeta() {
  try { return { ...META_DEFAULT, ...JSON.parse(localStorage.getItem('orbvault') || '{}') }; } catch { return { ...META_DEFAULT }; }
}
function saveMeta() { try { localStorage.setItem('orbvault', JSON.stringify(meta)); } catch { /* ignore */ } }
const meta = loadMeta();
setMuted(meta.muted);
if (!meta.luxe) { meta.luxe = true; if (!meta.table || meta.table === 'neon') meta.table = 'noir'; if (!meta.skin || meta.skin === 'classic') meta.skin = 'pearl'; saveMeta(); }
const premiumJustBought = K.initPremium(meta, saveMeta);
const zustupfJustBought = K.initZustupf(meta, saveMeta);
K.currentLimit(meta);
if (meta.boosts) { meta.wallet += meta.boosts * 300; meta.boosts = 0; saveMeta(); } // alte Startboni umrechnen
const REFILL_AMOUNT = 200, REFILL_BELOW = 100, REFILL_HOURS = 3;
const BUYINS = [50, 100, 250, 500, 1000, 2500, 5000];
const refillReady = () => meta.wallet < REFILL_BELOW && Date.now() >= (meta.refillAt || 0);
let runSnap = { ...meta };
const theme = () => K.currentTable(meta);
const skin = () => K.currentSkin(meta);

// ---------- Zustand ----------
let S = L.newRunState();
let playing = false;
let busy = false;
let aim = 0;
let shownBank = S.bankroll;
let sticky = null;
const sessionStart = Date.now();
let pauseHintShown = false;
let time = 0;

const balls = [];
const rings = [], beams = [], sparks = [], coins = [], confettiP = [], floats = [], motes = [], streaks = [];
const pegHeat = new Map();
const slotBounce = Array(9).fill(0);
let banner = null, celeb = null, wheel = null, sweep = null;
let flash = 0, flashCol = C.white, shake = 0, punch = 0, zoom = 1, zoomX = 0, zoomY = 0, nearMissV = 0, loseV = 0, spotV = 0;
let reelsV = [{}, {}, {}];
let lastT = performance.now();

// ---------- Geometrie ----------
const G = { w: 0, h: 0, dpr: 1, cx: 0, dx: 0, dy: 0, y0: 0, slotY: 0, slotH: 34, reelY: 0, reelS: 56, ox: 0, oy: 0, W: 0, H: 0, bankX: 60, bankY: 60 };
let bgCanvas = null;
function resize() {
  const r = canvas.getBoundingClientRect();
  G.dpr = Math.min(window.devicePixelRatio || 1, 2);
  G.w = r.width; G.h = r.height; G.ox = r.left; G.oy = r.top;
  canvas.width = Math.round(r.width * G.dpr);
  canvas.height = Math.round(r.height * G.dpr);
  G.W = window.innerWidth; G.H = window.innerHeight;
  fxc.width = Math.round(G.W * G.dpr); fxc.height = Math.round(G.H * G.dpr);
  G.cx = G.w / 2;
  G.dx = Math.min((G.w - 12) / 9, 50);
  G.slotH = Math.max(32, Math.min(46, G.dx * 1.0));
  G.reelS = Math.max(44, Math.min(78, G.h * 0.12));
  G.y0 = 44;
  const avail = G.h - G.y0 - G.slotH - G.reelS - 52;
  G.dy = Math.max(18, Math.min(G.dx * 1.6, avail / (L.ROWS - 0.25)));
  const used = G.y0 + (L.ROWS - 0.25) * G.dy + G.slotH + 26 + G.reelS;
  G.y0 += Math.max(0, (G.h - used - 8) * 0.5);
  G.slotY = G.y0 + (L.ROWS - 1) * G.dy + G.dy * 0.75;
  G.reelY = G.slotY + G.slotH + 26;
  const b = $('#bank').getBoundingClientRect();
  G.bankX = b.left + 70; G.bankY = b.top + b.height / 2;
  buildBackground();
}
function buildBackground() {
  const w = Math.max(1, Math.round(G.w)), h = Math.max(1, Math.round(G.h));
  bgCanvas = makeCanvas(w, h);
  const g = bgCanvas.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 0, h);
  const th = theme();
  lg.addColorStop(0, th.top); lg.addColorStop(0.6, th.mid); lg.addColorStop(1, th.bottom);
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  const blob = (x, y, r, col, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rgba(col, a)); gr.addColorStop(1, rgba(col, 0));
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  };
  blob(w * 0.15, h * 0.2, w * 0.7, th.blobs[0], 0.10);
  blob(w * 0.9, h * 0.45, w * 0.7, th.blobs[1], 0.08);
  blob(w * 0.5, h * 0.95, w * 0.8, th.blobs[2], 0.12);
  // Marmoradern
  g.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    let x = Math.random() * w, y = Math.random() * h;
    g.strokeStyle = `rgba(${i % 3 ? '255,240,210' : '233,196,106'},${0.025 + Math.random() * 0.04})`;
    g.lineWidth = 0.5 + Math.random() * 1.6;
    g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 6; j++) {
      const nx = x + (Math.random() - 0.3) * w * 0.35, ny = y + (Math.random() - 0.5) * h * 0.25;
      g.quadraticCurveTo(x + (Math.random() - 0.5) * 80, y + (Math.random() - 0.5) * 80, nx, ny); x = nx; y = ny;
    }
    g.stroke();
  }
  // Lichtkegel von oben
  const sp = g.createRadialGradient(w / 2, -h * 0.1, 0, w / 2, -h * 0.1, h * 0.9);
  sp.addColorStop(0, 'rgba(255,236,190,0.16)'); sp.addColorStop(0.5, 'rgba(255,236,190,0.04)'); sp.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = sp; g.fillRect(0, 0, w, h);
  // Filmkorn
  for (let i = 0; i < w * h / 90; i++) {
    g.fillStyle = `rgba(255,255,255,${Math.random() * 0.035})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1, 1);
  }
  const vg = g.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, h * 0.8);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.75)');
  g.fillStyle = vg; g.fillRect(0, 0, w, h);
}
window.addEventListener('resize', resize);
resize();
for (let i = 0; i < 36; i++) motes.push({ x: Math.random() * G.w, y: Math.random() * G.h, v: 6 + Math.random() * 14, r: 6 + Math.random() * 10, ph: Math.random() * 6 });

const pegX = (r, k) => G.cx + (k - 1 - r / 2) * G.dx;
const pegY = r => G.y0 + r * G.dy;
const slotX = k => G.cx + (k - 4) * G.dx;
const PEG_R = 3.5, BALL_R = 8;
const toScreen = (x, y) => ({ x: x + G.ox, y: y + G.oy });

// ---------- Eingabe ----------
function setAimFromEvent(e) {
  const r = canvas.getBoundingClientRect();
  const x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
  aim = clamp((x - G.cx) / (G.dx * 3.5), -1, 1);
}
canvas.addEventListener('pointerdown', e => { audioInit(); setAimFromEvent(e); });
canvas.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') setAimFromEvent(e); });
window.addEventListener('pointerdown', () => { if (celeb && celeb.t < celeb.dur) celeb.t = celeb.dur; });

document.querySelectorAll('.stake').forEach(b => b.addEventListener('click', () => {
  audioInit();
  if (!playing || busy) return;
  doDrop(b.dataset.mode);
}));
$('#mute').addEventListener('click', () => { meta.muted = !isMuted(); setMuted(meta.muted); saveMeta(); updateHud(); });
$('#info').addEventListener('click', () => { audioInit(); showInfo(); });

// ---------- Effekt-Helfer ----------
function ring(x, y, col, r1 = 60, life = 0.5, width = 4) { rings.push({ x, y, col, r1, t: 0, life, width }); }
function beam(x, col, w = 26, life = 0.9) { beams.push({ x, col, w, t: 0, life }); }
function sparkBurst(x, y, n, col, speed = 220, life = 0.5, grav = 500) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.4, t: 0, life: life * (0.5 + Math.random() * 0.8), col, r: 5 + Math.random() * 7, grav });
  }
}
// Münzen auf dem FX-Layer (Bildschirmkoordinaten). home=true fliegt zum Chip-Zähler.
function coinBurst(sx, sy, n, { home = true, speed = 320, up = 1, bills = 0, taler = false } = {}) {
  for (let i = 0; i < n; i++) {
    const bill = Math.random() < bills ? [100, 200, 1000][Math.floor(Math.random() * (bills > 0.5 ? 3 : 2))] : 0;
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    const v = speed * (0.5 + Math.random() * 0.8);
    coins.push({ x: sx, y: sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v * up, spin: Math.random() * 6, sv: 8 + Math.random() * 10, t: 0, delay: home ? 0.35 + i * 0.025 : 0, home, life: home ? 3 : 2.6, size: bill ? 22 + Math.random() * 6 : (taler ? 14 : 9) + Math.random() * 6, bill, taler });
  }
}
function confetti(n) {
  const cols = ['#e9c46a', '#fff1c4', '#c99a2e', '#ffffff', '#e8a07e', '#8c6417'];
  for (let i = 0; i < n; i++) {
    confettiP.push({ x: Math.random() * G.W, y: -10 - Math.random() * 200, vx: (Math.random() - 0.5) * 90, vy: 80 + Math.random() * 140, t: 0, life: 3 + Math.random() * 1.5, col: cols[i % cols.length], w: 5 + Math.random() * 5, rot: Math.random() * 6, rv: (Math.random() - 0.5) * 12, wob: Math.random() * 6 });
  }
}
function floatText(x, y, text, col = C.white, size = 18) { floats.push({ x, y, text, col, size, t: 0, life: 1.2 }); }
function showBanner(text, sub = '', col = C.gold, life = 1.6) { banner = { text, sub, col, t: 0, life }; }
function doFlash(a, col = C.white) { flash = Math.max(flash, a); flashCol = col; }
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.innerHTML = rich(msg); t.classList.remove('hidden');
  clearTimeout(toast._h); toast._h = setTimeout(() => t.classList.add('hidden'), ms);
}
let lastBump = 0;
function bumpBank() {
  const now = performance.now();
  if (now - lastBump < 90) return;
  lastBump = now;
  $('#bank').animate([{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 180, easing: 'ease-out' });
  sfx.coinHit();
}

// ---------- Orbs ----------
function launchBall({ stake, free = false, col = null }) {
  return new Promise(resolve => {
    const { steps, slot } = L.dropPath(rng, aim, L.effectiveAimStrength(S));
    const pts = [{ x: G.cx + aim * G.dx * 0.8, y: G.y0 - 30 }];
    let pos = 0;
    for (let r = 0; r < L.ROWS; r++) {
      pts.push({ x: G.cx + (pos - r / 2) * G.dx, y: pegY(r) - PEG_R - BALL_R + 1, r, k: pos + 1 });
      if (steps[r] > 0) pos++;
    }
    pts.push({ x: slotX(slot), y: G.slotY + G.slotH * 0.5, landing: true });
    const lastPos = pos - (steps[L.ROWS - 1] > 0 ? 1 : 0);
    const nearMiss = lastPos === 0 || lastPos === L.ROWS - 1;
    balls.push({ pts, seg: 0, t: 0, x: pts[0].x, y: pts[0].y, slot, stake, free, nearMiss, col, trail: [], squash: 0, resolve });
  });
}

function updateBalls(dt) {
  let slowAny = false;
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    const lastSeg = b.seg === b.pts.length - 2;
    const dur = b.seg === 0 ? 0.3 : lastSeg ? 0.24 : 0.19;
    const slowSeg = b.nearMiss && lastSeg;
    if (slowSeg) slowAny = true;
    b.t += (dt * (slowSeg ? 0.28 : 1)) / dur;
    b.squash = Math.max(0, b.squash - dt * 7);
    const a = b.pts[b.seg], c = b.pts[Math.min(b.seg + 1, b.pts.length - 1)];
    const t = Math.min(1, b.t);
    b.x = a.x + (c.x - a.x) * t;
    if (b.seg === 0) b.y = a.y + (c.y - a.y) * t * t;
    else b.y = a.y + (c.y - a.y) * t * t - G.dy * 0.38 * Math.sin(Math.PI * t) * (1 - t * 0.3);
    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > 14) b.trail.shift();
    if (slowSeg) { zoom += (1.4 - zoom) * Math.min(1, dt * 6); zoomX = b.x; zoomY = b.y; }
    if (b.t >= 1) {
      b.t = 0; b.seg++;
      const p = b.pts[b.seg];
      if (p.landing) { balls.splice(i, 1); onLand(b); continue; }
      if (p.r !== undefined) {
        const key = p.r + ',' + p.k;
        pegHeat.set(key, 1);
        b.squash = 1;
        const col = b.col || (S.overdrive > 0 ? C.gold : K.skinColor(skin().glow, time));
        ring(pegX(p.r, p.k), pegY(p.r), col, 22, 0.35, 2);
        sparkBurst(pegX(p.r, p.k), pegY(p.r) - 4, 3, col, 120, 0.3, 300);
        sfx.peg(p.r);
        if (b.nearMiss && p.r === L.ROWS - 1) { sfx.heartbeat(); vib([30, 80, 30]); }
      }
    }
  }
  nearMissV += ((slowAny ? 1 : 0) - nearMissV) * Math.min(1, dt * 6);
  if (!slowAny) zoom += (1 - zoom) * Math.min(1, dt * 5);
}

function onLand(b) {
  const res = L.landOrb(S, b.slot, b.stake, { free: b.free, bonusSticky: sticky });
  const x = slotX(b.slot), y = G.slotY;
  const col = tierColor(res.mult);
  slotBounce[b.slot] = 1;
  ring(x, y + G.slotH / 2, col, res.mega ? 160 : res.big ? 90 : 40, 0.6, res.big ? 6 : 3);
  if (res.mult >= 1) beam(x, col, res.mega ? 60 : res.big ? 40 : 22, res.mega ? 1.4 : 0.9);
  const sc = toScreen(x, y);
  if (res.mega) {
    sfx.boom(); sfx.mega(); vib([60, 40, 60, 40, 200]);
    doFlash(0.9, C.gold); shake = 20; punch = 1; confetti(140);
    sparkBurst(x, y, 60, C.gold, 420, 1.1);
    coinBurst(sc.x, sc.y, 40, { bills: 0.5 });
    meta.bestHit = Math.max(meta.bestHit, res.mult);
  } else if (res.big) {
    sfx.big(); vib([40, 30, 80]); doFlash(0.4, C.mag); shake = 9; punch = 0.6;
    sparkBurst(x, y, 30, C.mag, 320, 0.8);
    coinBurst(sc.x, sc.y, 16, { bills: 0.25 });
    floatText(x, y - 22, `+${fmtC(res.win)}`, C.mag, 28);
  } else if (res.mult >= 1) {
    sfx.coin(4); vib(15); sparkBurst(x, y, 12, C.cyan, 200, 0.6);
    coinBurst(sc.x, sc.y, 5);
    floatText(x, y - 16, `+${fmtC(res.win)}`, C.cyan, 20);
  } else if (res.win > 0) {
    sfx.coin(1); vib(8);
    floatText(x, y - 12, `+${fmtC(res.win)}`, C.dim, 15);
  } else sfx.thud();
  if (b.nearMiss && !res.mega) setTimeout(() => sfx.aww(), 120);
  if (res.heatFull) startOverdrive();
  b.resolve({ ...res, free: b.free, slot: b.slot });
}

function startOverdrive() {
  L.triggerOverdrive(S);
  sfx.overdrive(); vib([20, 20, 20, 20, 120]); doFlash(0.6, C.mag); shake = 10; punch = 0.8;
  showBanner('OVERDRIVE', `${S.overdrive} Würfe ×2`, C.mag);
}

// ---------- Win-Celebration ----------
const TIERS = [null, { name: 'BIG WIN', min: 8, dur: 2.2, col: C.cyan }, { name: 'MEGA WIN', min: 20, dur: 3.2, col: C.mag }, { name: 'EPIC WIN', min: 60, dur: 4.4, col: C.gold }];
function celebrate(amount, stake, { label = null, minTier = 0, taler = false } = {}) {
  const x = amount / Math.max(1, stake);
  let tier = x >= 60 ? 3 : x >= 20 ? 2 : x >= 8 ? 1 : 0;
  tier = Math.max(tier, minTier);
  if (!tier || amount <= 0) return Promise.resolve();
  return new Promise(resolve => {
    celeb = { tier, taler, label: label || TIERS[tier].name, amount, shown: 0, t: 0, dur: TIERS[tier].dur, hold: 1.2, out: 0.35, resolve, peaked: false, tick: 0 };
    sfx.whooshUp(); vib([30, 30, 30]);
  });
}
function updateCeleb(dt) {
  if (!celeb) return;
  const c = celeb;
  c.t += dt;
  const p = Math.min(1, c.t / c.dur);
  c.shown = c.amount * (1 - (1 - p) ** 2);
  if (p < 1) {
    c.tick += dt;
    if (c.tick > 0.055) { c.tick = 0; sfx.countTick(p); vib(4); }
    if (Math.random() < 0.5 + c.tier * 0.3) coinBurst(G.W / 2 + (Math.random() - 0.5) * 60, G.H + 10, 1, { home: false, speed: 700 + c.tier * 120, up: 1, bills: 0.25 + c.tier * 0.15 });
  } else if (!c.peaked) {
    c.peaked = true;
    sfx.boom(); sfx.sparkle(); sfx.big(); doFlash(0.8, TIERS[c.tier].col); shake = 14;
    confetti(80 + c.tier * 60); vib([80, 40, 160]);
    coinBurst(G.W / 2, G.H * 0.42, 20 + c.tier * 10, { home: true, speed: 500, bills: 0.4 });
  }
  if (c.t > c.dur + c.hold + c.out) { celeb = null; c.resolve(); }
}

// ---------- Walzen ----------
async function spinReel(idx, sym, ms, tension) {
  reelsV[idx] = { state: 'spin', sym, t: 0, tension };
  if (tension) { sfx.drumroll(ms); vib(Array(Math.floor(ms / 120)).fill(25)); }
  await wait(ms);
  reelsV[idx] = { state: 'stop', sym, t: 0, tension };
  sfx.reelStop(); vib(tension ? 50 : 12);
  if (tension) { const p = reelCenter(idx); sparkBurst(p.x, p.y, 20, C.gold, 260, 0.6); }
}
function reelCenter(i) {
  const s = G.reelS, gap = 10, total = s * 3 + gap * 2;
  return { x: G.cx - total / 2 + i * (s + gap) + s / 2, y: G.reelY + s / 2 };
}

async function reelStep(stake) {
  const idx = S.reels.length;
  const tension = idx === 2 && S.reels[0] === S.reels[1];
  const res = L.addReel(S, rng);
  await spinReel(idx, res.symbol, tension ? 2000 : 380, tension);
  if (!res.full) return;
  if (res.combo) {
    await wait(150);
    reelsV.forEach(r => { r.win = true; r.wt = 0; });
    const p = reelCenter(1);
    ring(p.x, p.y, C.gold, 200, 0.7, 6);
    sparkBurst(p.x, p.y, 50, C.gold, 380, 0.9);
    doFlash(0.35, C.gold);
    await runCombo(res.combo, stake);
  } else if (tension) {
    sfx.aww();
    floatText(G.cx, G.reelY - 10, 'SO KNAPP!', C.red, 24);
    shake = 6;
  }
  await wait(350);
  L.clearReels(S);
  reelsV = [{}, {}, {}];
}

async function runCombo(combo, stake) {
  sfx.combo(); vib([30, 30, 30]);
  const sym = L.SYMBOLS.find(s => s.id === combo);
  if (combo === 'cherry') {
    const win = stake * S.cherryMult;
    S.bankroll += win;
    showBanner(`${sym.icon} ${sym.icon} ${sym.icon}`, `+${fmtC(win)}`, C.red, 1.4);
    sfx.coin(8);
    const sc = toScreen(G.cx, G.reelY);
    coinBurst(sc.x, sc.y, 18);
    await wait(1100);
  } else if (combo === 'bell') {
    showBanner(`${sym.icon} ${sym.icon} ${sym.icon}`, 'HEAT VOLL', C.gold, 1.2);
    await wait(700);
    startOverdrive();
    await wait(900);
  } else if (combo === 'orb') {
    showBanner('SPLITTER-REGEN', '5 Gratis-Orbs', C.cyan, 1.4);
    await wait(900);
    const tasks = [];
    for (let i = 0; i < 5; i++) tasks.push(wait(i * 160).then(() => launchBall({ stake, free: true, col: C.cyan })));
    const rs = await Promise.all(tasks);
    await celebrate(rs.reduce((a, r) => a + r.win, 0), stake);
  } else if (combo === 'vault') {
    await bonusRound(stake);
  } else if (combo === 'diamond') {
    await jackpotWheel(stake);
  }
}

async function bonusRound(stake) {
  sticky = Array(9).fill(0);
  showBanner('BONUSRUNDE', '6 Free Drops · Treffer kleben', C.gold, 2);
  sfx.clear(); doFlash(0.5, C.gold); confetti(60); sweep = { t: 0, life: 1 };
  await wait(1700);
  let total = 0;
  for (let i = 0; i < 6; i++) {
    floatText(G.cx, G.y0 - 8, `FREE DROP ${i + 1}/6`, C.gold, 18);
    const r = await launchBall({ stake, free: true, col: C.gold });
    total += r.win;
    sticky[r.slot] += 1;
    floatText(slotX(r.slot), G.slotY - 28, '+1x KLEBT', C.gold, 14);
    await wait(260);
  }
  await celebrate(total, stake, { label: 'BONUS WIN', minTier: 1 });
  sticky = null;
}

// ---------- Jackpot-Rad ----------
function spinWheel(stake) {
  return new Promise(resolve => {
    const order = ['mini', 'major', 'grand', 'minor'];
    const segs = [];
    let a0 = 0;
    for (const id of order) {
      const j = L.JACKPOTS.find(x => x.id === id);
      const span = j.p * Math.PI * 2;
      segs.push({ ...j, a0, a1: a0 + span });
      a0 += span;
    }
    const result = L.spinJackpot(rng);
    const seg = segs.find(s => s.id === result.id);
    const target = seg.a0 + (seg.a1 - seg.a0) * (0.15 + Math.random() * 0.7);
    const want = (((-Math.PI / 2 - target) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    wheel = { segs, angle: 0, from: 0, to: Math.PI * 2 * 6 + want, t: 0, dur: 5.6, result, stake, resolve, lastTick: 0, done: false, kick: 0, show: 0, doneT: 0 };
    sfx.drumroll(5300);
  });
}
async function jackpotWheel(stake) {
  showBanner('JACKPOT-RAD', '', C.gold, 1.2);
  const j = await spinWheel(stake);
  let win = stake * j.mult;
  if (j.id === 'grand') { win = meta.grand; meta.grand = 2500; saveMeta(); }
  S.bankroll += win;
  S.stats.jackpots++;
  await celebrate(win, stake, { label: `${j.label} JACKPOT`, minTier: j.id === 'mini' ? 1 : j.id === 'minor' ? 2 : 3 });
}
function updateWheel(dt) {
  if (!wheel) return;
  const w = wheel;
  w.show = Math.min(1, w.show + dt * 3);
  w.kick += (0 - w.kick) * Math.min(1, dt * 14);
  if (!w.done) {
    w.t += dt / w.dur;
    const t = Math.min(1, w.t);
    w.angle = w.from + (w.to - w.from) * (1 - (1 - t) ** 4);
    const tickIdx = Math.floor(w.angle / (Math.PI / 12));
    if (tickIdx !== w.lastTick) { w.lastTick = tickIdx; sfx.tick(); w.kick = -0.45; if (t > 0.6) vib(6); }
    if (t >= 1) {
      w.done = true;
      sfx.stamp(); doFlash(0.6, C.gold); shake = 10;
      const p = { x: G.W / 2, y: G.H * 0.5 - Math.min(G.W, G.H) * 0.36 };
      ring(p.x - G.ox, p.y - G.oy, C.gold, 120, 0.6, 6);
    }
  } else {
    w.doneT += dt;
    if (w.doneT > 1.1) { const r = w.resolve; wheel = null; r(w.result); }
  }
}

// ---------- Ablauf eines Wurfs ----------
async function doDrop(mode) {
  busy = true; updateButtons();
  const odAtStart = S.overdrive > 0;
  const stake = L.stakeFor(S, mode);
  const n = L.STAKES[mode].balls;
  S.bankroll -= stake * n;
  shownBank = Math.min(shownBank, S.bankroll);
  S.dropsLeft--;
  meta.grand += Math.max(1, Math.round(stake * n * 0.03));
  sfx.whoosh(); vib(mode === 'allin' ? [30, 30, 30, 30, 30] : 10);
  if (mode === 'allin') { shake = 7; punch = 0.6; doFlash(0.25, C.mag); showBanner('ALL-IN', `${n} × ${fmtC(stake)}`, C.mag, 1); }
  updateHud();

  const tasks = [];
  for (let i = 0; i < n; i++) tasks.push(wait(i * 150).then(() => launchBall({ stake })));
  if (S.splitChance && rng() < S.splitChance) {
    tasks.push(wait(320).then(() => { floatText(G.cx, G.y0 - 8, 'SPLITTER!', C.cyan, 18); return launchBall({ stake, free: true, col: C.cyan }); }));
  }
  const results = await Promise.all(tasks);
  await celebrate(results.reduce((a, r) => a + r.win, 0), stake);
  for (const r of results.filter(r => !r.free)) await reelStep(stake);
  L.afterPaidDrop(S, odAtStart);
  saveMeta();
  await handleFloorState();
  busy = false; updateButtons(); updateHud();
}

async function handleFloorState() {
  const st = L.checkFloor(S);
  if (st === 'continue') {
    if (S.dropsLeft <= 2) toast(S.dropsLeft === 1 ? 'Letzter Wurf!' : 'Noch 2 Würfe – ALL-IN?', 1600);
    return;
  }
  if (st === 'second') { toast('ZWEITE CHANCE: 4 Extra-Würfe'); sfx.combo(); return; }
  if (st === 'cleared') {
    sfx.clear(); sfx.stamp(); confetti(120); doFlash(0.5, C.green); vib([30, 30, 60]); sweep = { t: 0, life: 0.9 }; shake = 8;
    showBanner(`ETAGE ${S.floor + 1}`, 'GESCHAFFT', C.green, 1.7);
    await wait(1600);
    meta.best = Math.max(meta.best, S.floor + 1);
    if ((await showShop()) === 'cashout') { await cashOut(S.floor + 1); return; }
    L.nextFloor(S);
    saveMeta();
    if (L.isEndless(S)) { toast('Hausvorteil steigt: alle Slots −20 %', 2500); showBanner(`ETAGE ${S.floor + 1}`, `Ziel ${fmtC(L.floorTarget(S))}`, C.mag, 1.6); }
    else if (S.floor === L.FLOORS - 1) { showBanner('THE VAULT', `Ziel ${fmtC(L.floorTarget(S))}`, C.gold, 2.2); sfx.heartbeat(); sfx.stamp(); }
    else showBanner(`ETAGE ${S.floor + 1}`, `Ziel ${fmtC(L.floorTarget(S))}`, C.cyan, 1.4);
    return;
  }
  if (st === 'vault') {
    meta.wins++; saveMeta();
    showBanner('VAULT GEKNACKT', 'Bonus: Jackpot-Rad', C.gold, 2.2);
    confetti(300); sfx.mega(); sweep = { t: 0, life: 1.2 };
    await wait(2300);
    await jackpotWheel(L.stakeFor(S, 'normal'));
    showBanner('ENDLOS-MODUS', 'Wie tief kommst du?', C.mag, 2);
    await wait(1800);
    meta.best = Math.max(meta.best, S.floor + 1);
    if ((await showShop()) === 'cashout') { await cashOut(S.floor + 1); return; }
    L.nextFloor(S);
    saveMeta();
    toast('Hausvorteil steigt: alle Slots −20 % pro Etage', 3000);
    showBanner(`ETAGE ${S.floor + 1}`, `Ziel ${fmtC(L.floorTarget(S))}`, C.mag, 1.6);
    return;
  }
  sfx.fail(); vib([200]); shake = 12; loseV = 1;
  showBanner(st === 'broke' ? 'PLEITE' : 'ZIEL VERFEHLT', `${fmtC(S.bankroll)} / ${fmtC(L.floorTarget(S))}`, C.red, 1.6);
  await wait(1600);
  showEnd();
}

// ---------- Overlays ----------
const overlay = $('#overlay');
function openOverlay(html) { overlay.innerHTML = rich(html); overlay.classList.remove('hidden'); }
function closeOverlay() { overlay.classList.add('hidden'); overlay.innerHTML = ''; }

function showStart() {
  const wk = isoWeek();
  const ready = refillReady();
  const waitTxt = !ready && meta.wallet < REFILL_BELOW ? (() => { const ms = meta.refillAt - Date.now(); const h = Math.floor(ms / 3600000), m = Math.ceil((ms % 3600000) / 60000); return `Gratis-Taler in ${h} h ${m} min`; })() : '';
  openOverlay(`<div class="panel">
    <div class="logo-orb"></div>
    <h1>ORB VAULT</h1>
    <div class="vault"><span>Dein Tresor</span><b>${fmt(meta.wallet)}</b>
      ${ready ? `<button class="claim" id="claim">${fmt(REFILL_AMOUNT)} gratis abholen</button>` : waitTxt ? `<small>${waitTxt}</small>` : ''}</div>
    <button class="big" id="go-f">▶ SPIELEN</button>
    <div class="row2"><button class="ghost" id="go-t">🏆 Turnier</button><button class="ghost" id="board">Rangliste</button><button class="ghost" id="coll">Sammlung</button></div>
    <button class="shopbtn" id="store"><i class="tl"></i> Taler-Shop</button>
    <p class="fine">${wk.replace('-W', ' · KW ')} · Turnier: alle spielen denselben Zufall, ohne Tresor</p>
    <p class="fine">◈ Vault-Taler sind eine reine Spielwährung. Nicht auszahlbar. · v11</p>
  </div>`);
  $('#go-f').onclick = () => { audioInit(); sfx.click(); showBuyIn(); };
  $('#go-t').onclick = () => { audioInit(); sfx.clear(); closeOverlay(); newRun(true); };
  $('#board').onclick = () => { audioInit(); sfx.click(); showBoard(); };
  $('#coll').onclick = () => { audioInit(); sfx.click(); showCollection(); };
  $('#store').onclick = () => { audioInit(); sfx.click(); showStore(); };
  const cl = $('#claim');
  if (cl) cl.onclick = () => {
    meta.wallet += REFILL_AMOUNT; meta.refillAt = Date.now() + REFILL_HOURS * 3600000; saveMeta();
    sfx.sparkle(); coinBurst(G.W / 2, G.H * 0.3, 20, { home: false, speed: 400, taler: true }); showStart();
  };
}

function showBuyIn() {
  const opts = BUYINS.filter(v => v <= meta.wallet);
  if (!opts.length) {
    openOverlay(`<div class="panel"><h2>Tresor fast leer</h2><p>Du hast ${fmt(meta.wallet)}. Der kleinste Einsatz ist ${fmt(BUYINS[0])}.</p>
      <p>${refillReady() ? 'Hol dir Gratis-Taler im Menü.' : 'Gratis-Taler gibt es, sobald die Wartezeit um ist.'}</p>
      <button class="shopbtn" id="store"><i class="tl"></i> Taler-Shop</button><button class="ghost" id="close">Zurück</button></div>`);
    $('#store').onclick = () => showStore();
    $('#close').onclick = () => showStart();
    return;
  }
  const pre = opts.includes(meta.lastBuyIn) ? meta.lastBuyIn : opts[Math.min(1, opts.length - 1)];
  openOverlay(`<div class="panel">
    <h2>Einsatz wählen</h2>
    <p>Tresor: <b>${fmt(meta.wallet)}</b></p>
    <div class="buyins">${opts.map(v => `<button class="bi ${v === pre ? 'sel' : ''}" data-v="${v}">${fmt(v)}</button>`).join('')}</div>
    <table class="odds ladder"><tr><th>Aussteigen nach</th><th>Faktor</th><th>Auszahlung</th></tr>
      ${[1, 2, 3, 4, 5, 6, 7, 8].map(k => `<tr><td>Etage ${k}${k === 8 ? ' (Vault)' : ''}</td><td>×${L.cashoutMult(k)}</td><td class="lv" data-k="${k}"></td></tr>`).join('')}
    </table>
    <p class="fine">Nach jeder geschafften Etage: auszahlen oder weiter riskieren. Scheitern = Einsatz weg.</p>
    <button class="big" id="go">LOS</button>
    <button class="ghost" id="close">Zurück</button>
  </div>`);
  let sel = pre;
  const upd = () => {
    overlay.querySelectorAll('.bi').forEach(b => b.classList.toggle('sel', Number(b.dataset.v) === sel));
    overlay.querySelectorAll('.lv').forEach(td => { td.innerHTML = rich(fmt(sel * L.cashoutMult(Number(td.dataset.k)))); });
  };
  upd();
  overlay.querySelectorAll('.bi').forEach(b => b.onclick = () => { sel = Number(b.dataset.v); sfx.click(); upd(); });
  $('#go').onclick = () => {
    if (sel > meta.wallet) return;
    meta.wallet -= sel; meta.lastBuyIn = sel; saveMeta();
    sfx.clear(); closeOverlay(); newRun(false, sel);
  };
  $('#close').onclick = () => showStart();
}

function itemCard(item, kind) {
  const open = K.isUnlocked(item, meta);
  const active = (kind === 'skin' ? skin().id : theme().id) === item.id;
  let preview;
  if (kind === 'skin') {
    const c = item.core === 'rainbow' ? 'conic-gradient(red,orange,yellow,lime,cyan,blue,magenta,red)' : `radial-gradient(circle at 35% 30%, #fff 0 10%, rgb(${item.core}) 45%, rgb(${item.core.map(v => v * 0.3)}) 100%)`;
    const g = item.glow === 'rainbow' ? '#fff' : `rgb(${item.glow})`;
    preview = `<span class="prev orb" style="background:${c};box-shadow:0 0 14px ${g}"></span>`;
  } else {
    preview = `<span class="prev tab" style="background:linear-gradient(160deg, rgb(${item.blobs[0]}) , ${item.mid} 60%, rgb(${item.blobs[1]}))"></span>`;
  }
  return `<button class="item ${open ? '' : 'locked'} ${active ? 'active' : ''} ${item.premium ? 'prem' : ''}" data-kind="${kind}" data-id="${item.id}" ${open ? '' : 'disabled'}>
    ${preview}<b>${item.name}</b><span>${open ? (active ? 'Aktiv' : 'Wählen') : (item.premium ? '★ Premium' : '🔒 ' + item.hint)}</span></button>`;
}

function showStore(note = '') {
  const lim = K.currentLimit(meta);
  const spent = K.spentThisMonth(meta);
  const locked = K.lockedUntil(meta);
  const pend = meta.limitPending;
  const packCard = p => {
    const over = spent + p.chf > lim;
    const dis = locked || over;
    return `<button class="pack ${p.tag ? 'tagged' : ''}" data-id="${p.id}" ${dis ? 'disabled' : ''}>
      ${p.tag ? `<i class="ptag">${p.tag}</i>` : ''}
      <span class="stack">${'<i class="tl"></i>'.repeat(Math.min(5, Math.ceil(p.taler / 1000)))}</span>
      <b>${p.name}</b>
      <span>${fmt(p.taler)}</span>
      <em>CHF ${p.chf}.–</em>
    </button>`;
  };
  openOverlay(`<div class="panel scroll store">
    <h2><i class="tl big"></i> Taler-Shop</h2>
    <p>Dein Tresor: <b>${fmt(meta.wallet)}</b></p>
    ${note ? `<p class="note">${note}</p>` : ''}
    ${locked ? `<p class="note">Käufe gesperrt${locked === Infinity ? '' : ' bis ' + new Date(locked).toLocaleDateString('de-CH')}.</p>` : ''}
    ${!locked && spent + Math.min(...K.PACKS.map(p => p.chf)) > lim ? `<p class="note">Monatslimit von CHF ${lim} erreicht (diesen Monat CHF ${spent}).</p>` : ''}
    <div class="packs">${K.PACKS.map(packCard).join('')}</div>
    ${meta.premium ? '' : `<button class="big premium" id="buyprem">★ PREMIUM · ${K.PREMIUM_PRICE}</button>`}
    <p class="fine">Taler sind Spielwährung ohne Geldwert und nicht auszahlbar. Das Wochenturnier läuft ohne Tresor.</p>
    <details class="limits"><summary>Ausgaben & Limits</summary>
      <p>Diesen Monat: <b>CHF ${spent}</b> von CHF ${lim} · Total: CHF ${K.spentTotal(meta)}</p>
      <label>Monatslimit <select id="lim">${K.LIMIT_OPTIONS.map(v => `<option value="${v}" ${v === (pend ? pend.value : lim) ? 'selected' : ''}>CHF ${v}</option>`).join('')}</select></label>
      ${pend ? `<p class="fine">Erhöhung auf CHF ${pend.value} gilt ab ${new Date(pend.at).toLocaleDateString('de-CH')}.</p>` : '<p class="fine">Senken gilt sofort, Erhöhen nach 7 Tagen.</p>'}
      <p>Pause vom Kaufen:</p>
      <div class="row2"><button class="ghost" data-lock="7">1 Woche</button><button class="ghost" data-lock="30">1 Monat</button><button class="ghost" data-lock="inf">Dauerhaft</button></div>
    </details>
    <button class="ghost" id="close">Zurück</button>
  </div>`);
  overlay.querySelectorAll('.pack:not([disabled])').forEach(btn => btn.onclick = () => {
    const p = K.PACKS.find(x => x.id === btn.dataset.id);
    if (!meta.adult) {
      if (!confirm('Käufe sind ab 18 Jahren. Bist du mindestens 18?')) return;
      meta.adult = true; saveMeta();
    }
    sfx.combo(); vib(15);
    if (p.url) location.href = p.url; else toast('Kauf ist noch nicht eingerichtet.');
  });
  const bp = $('#buyprem');
  if (bp) bp.onclick = () => { if (K.PREMIUM_URL) location.href = K.PREMIUM_URL; else toast('Kauf ist noch nicht eingerichtet.'); };
  $('#lim').onchange = e => {
    const r = K.setLimit(meta, Number(e.target.value)); saveMeta();
    showStore(r === 'now' ? 'Limit angepasst.' : `Erhöhung wird in ${K.LIMIT_RAISE_DELAY_DAYS} Tagen wirksam.`);
    overlay.querySelector('.limits').open = true;
  };
  overlay.querySelectorAll('[data-lock]').forEach(b => b.onclick = () => {
    const v = b.dataset.lock;
    const label = v === 'inf' ? 'dauerhaft' : v === '7' ? 'für 1 Woche' : 'für 1 Monat';
    if (!confirm(`Käufe ${label} sperren? Das lässt sich nicht vorzeitig aufheben.`)) return;
    K.lockFor(meta, v === 'inf' ? Infinity : Number(v)); saveMeta();
    showStore('Käufe gesperrt.');
  });
  $('#close').onclick = () => (playing ? closeOverlay() : showStart());
}

function showCollection() {
  const prem = meta.premium
    ? '<p class="premok">★ Premium aktiv – danke!</p>'
    : `<button class="big premium" id="buyprem">★ PREMIUM · ${K.PREMIUM_PRICE}</button><p class="fine">Schaltet alle Premium-Skins und -Tische frei. Einmalig, kein Abo. Rein optisch – verändert keine Chancen.</p>`;
  openOverlay(`<div class="panel scroll">
    <h2>Sammlung</h2>
    <h3>Orbs</h3><div class="items">${K.ORB_SKINS.map(i => itemCard(i, 'skin')).join('')}</div>
    <h3>Tische</h3><div class="items">${K.TABLES.map(i => itemCard(i, 'table')).join('')}</div>
    ${prem}
    <button class="ghost" id="close">Zurück</button>
  </div>`);
  overlay.querySelectorAll('.item:not(.locked)').forEach(btn => btn.onclick = () => {
    if (btn.dataset.kind === 'skin') meta.skin = btn.dataset.id; else { meta.table = btn.dataset.id; buildBackground(); }
    saveMeta(); sfx.combo(); vib(15); showCollection();
  });
  const bp = $('#buyprem');
  if (bp) bp.onclick = () => {
    if (K.PREMIUM_URL) location.href = K.PREMIUM_URL;
    else toast('Kauf ist noch nicht eingerichtet.');
  };
  $('#close').onclick = () => (playing ? closeOverlay() : showStart());
}

async function showBoard(highlight = null) {
  const wk = isoWeek();
  openOverlay(`<div class="panel scroll"><h2>🏆 Rangliste ${wk.replace('-W', ' · KW ')}</h2><p>Lädt …</p></div>`);
  let html;
  try {
    const rows = await loadBoard(wk);
    html = rows.length
      ? `<table class="odds board"><tr><th>#</th><th>Name</th><th>Etage</th><th>Cash</th></tr>${rows.slice(0, 50).map((r, i) =>
        `<tr class="${r.name === highlight ? 'me' : ''}"><td>${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td><td>${esc(r.name)}</td><td>${r.floor}</td><td>${fmtC(r.cash)}</td></tr>`).join('')}</table>`
      : '<p>Noch niemand diese Woche. Sei der Erste!</p>';
  } catch {
    html = '<p>Rangliste gerade nicht erreichbar.</p>';
  }
  openOverlay(`<div class="panel scroll"><h2>🏆 Rangliste ${wk.replace('-W', ' · KW ')}</h2>
    <p>Wertung: geschaffte Etagen, bei Gleichstand höchster Kontostand.</p>${html}
    <button class="ghost" id="close">Zurück</button></div>`);
  $('#close').onclick = () => (playing ? closeOverlay() : showStart());
}

function showShop() {
  return new Promise(resolve => {
    const offer = L.shopOffer(rng);
    const cleared = S.floor + 1;
    const canCash = !tournament && S.buyIn > 0;
    const now = canCash ? S.buyIn * L.cashoutMult(cleared) : 0, next = canCash ? S.buyIn * L.cashoutMult(cleared + 1) : 0;
    openOverlay(`<div class="panel">
      ${canCash ? `<button class="cashout" id="cashout">AUSZAHLEN <b>${fmt(now)}</b><small>×${L.cashoutMult(cleared)} deines Einsatzes in den Tresor</small></button>
      <p class="fine">oder weiter: Etage ${cleared + 1} geschafft = ${fmt(next)}</p>` : ''}
      <h2>UPGRADE WÄHLEN</h2>
      <p>Etage ${S.floor + 2}: Ziel ${fmtC(L.targetFor(S.floor + 1))}${S.interest ? ` · Zinsen +${Math.round(S.interest * 100)} %` : ''}</p>
      <div class="cards">${offer.map((u, i) => `<button class="card r${u.rarity}" data-i="${i}" style="animation-delay:${i * 90}ms"><b>${u.name}</b><span>${u.desc}</span>${u.rarity > 1 ? '<i>SELTEN</i>' : ''}</button>`).join('')}</div>
    </div>`);
    sfx.sparkle();
    overlay.querySelectorAll('.card').forEach(btn => btn.onclick = () => {
      const u = offer[Number(btn.dataset.i)];
      u.apply(S); S.upgrades.push(u.id);
      sfx.combo(); vib(20);
      btn.classList.add('picked');
      setTimeout(() => { closeOverlay(); resolve('continue'); }, 280);
    });
    const co = $('#cashout');
    if (co) co.onclick = () => { closeOverlay(); resolve('cashout'); };
  });
}

async function cashOut(cleared) {
  const pay = Math.round(S.buyIn * L.cashoutMult(cleared));
  meta.wallet += pay; saveMeta();
  S.cashedOut = pay;
  playing = false; updateButtons();
  sfx.mega(); confetti(150); doFlash(0.6, C.gold);
  coinBurst(G.W / 2, G.H * 0.5, 40, { home: false, speed: 600, taler: true });
  await celebrate(pay, S.buyIn / 8, { label: 'AUSGEZAHLT', minTier: 1, taler: true });
  showEnd();
}

function showEnd() {
  playing = false; updateButtons();
  meta.runs++; saveMeta();
  const fresh = K.newlyUnlocked(runSnap, meta);
  runSnap = { ...meta };
  const free = !tournament && S.buyIn > 0;
  const cashed = S.cashedOut > 0;
  const cleared = cashed ? S.floor + 1 : S.floor;
  const vault = cleared >= L.FLOORS;
  const missing = Math.max(0, L.floorTarget(S) - S.bankroll);
  const pct = Math.round((S.bankroll / L.floorTarget(S)) * 100);
  const head = cashed ? `AUSGEZAHLT · ETAGE ${cleared}` : vault ? `VAULT GEKNACKT · ETAGE ${cleared}` : `RUN VORBEI · ETAGE ${cleared + 1}`;
  const canAgain = !free || meta.wallet >= S.buyIn;
  openOverlay(`<div class="panel">
    <h2 class="${cashed || vault ? 'win' : 'lose'}">${head}</h2>
    ${cashed ? `<p class="payout">+${fmt(S.cashedOut)} <small>(×${L.cashoutMult(cleared)})</small></p>`
      : `<p>Dir fehlten ${fmtC(missing)} – du warst bei ${pct} % des Ziels.</p><div class="miss"><div style="width:${Math.min(100, pct)}%"></div></div>
         ${free ? `<p class="lost">Einsatz ${fmt(S.buyIn)} verloren</p>` : ''}`}
    ${free ? `<p>Tresor: <b>${fmt(meta.wallet)}</b></p>` : ''}
    <div class="stats">
      <div><b>${cleared}</b><span>Etagen geschafft</span></div>
      <div><b>${fmtC(S.stats.peak)}</b><span>Höchster Kontostand</span></div>
      <div><b>${S.stats.bestHit ? fmtMult(S.stats.bestHit) : '–'}</b><span>Bester Treffer</span></div>
      <div><b>${meta.best}</b><span>Rekord-Etage</span></div>
    </div>
    ${fresh.length ? `<div class="unlock">🎁 Neu freigeschaltet: <b>${fresh.map(f => f.name).join(', ')}</b><br><small>In der Sammlung auswählen</small></div>` : ''}
    <div id="submit"></div>
    <button class="big" id="again">${free ? (canAgain ? `NOCHMAL · ${fmt(S.buyIn)}` : 'EINSATZ WÄHLEN') : 'NOCHMAL'}</button>
    <button class="ghost" id="menu">Menü</button>
  </div>`);
  $('#again').onclick = () => {
    sfx.click();
    if (!free) { closeOverlay(); newRun(true); return; }
    if (!canAgain) { showBuyIn(); return; }
    meta.wallet -= S.buyIn; saveMeta();
    const b = S.buyIn; closeOverlay(); newRun(false, b);
  };
  $('#menu').onclick = () => { sfx.click(); showStart(); };
  if (fresh.length) { setTimeout(() => { sfx.sparkle(); confetti(100); }, 300); }
  if (tournament) setupSubmit(cleared, S.stats.peak, S.stats.drops);
  if (!pauseHintShown && Date.now() - sessionStart > 30 * 60 * 1000) {
    pauseHintShown = true;
    setTimeout(() => toast('Du spielst seit 30 Minuten. Kurze Pause?', 4000), 600);
  }
}

function setupSubmit(floor, cashVal, drops) {
  const box = $('#submit');
  const send = async name => {
    box.innerHTML = '<p>Wird eingetragen …</p>';
    try {
      await sbFetch('orbvault_scores', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ week: isoWeek(), name, floor, cash: Math.round(cashVal), drops }) });
      const rows = await loadBoard(isoWeek());
      const rank = rows.findIndex(r => r.name === name) + 1;
      box.innerHTML = `<p class="rank">Wochenrang: <b>#${rank}</b> von ${rows.length}</p><button class="ghost" id="seeboard">Rangliste ansehen</button>`;
      if (rank && rank <= 3) { sfx.sparkle(); confetti(80); }
      $('#seeboard').onclick = () => showBoard(name);
    } catch {
      box.innerHTML = '<p>Eintragen fehlgeschlagen (offline?).</p>';
    }
  };
  if (meta.name) { send(meta.name); return; }
  box.innerHTML = `<div class="namebox"><input id="pname" maxlength="16" placeholder="Dein Name für die Rangliste"><button class="ghost" id="psend">Eintragen</button></div>`;
  $('#psend').onclick = () => {
    const n = $('#pname').value.trim().slice(0, 16);
    if (!n) return;
    meta.name = n; saveMeta(); send(n);
  };
}

function showInfo() {
  const probs = L.slotProbabilities(0.5);
  const symTotal = L.SYMBOLS.reduce((a, b) => a + b.w, 0);
  openOverlay(`<div class="panel scroll">
    <h2>Wahrscheinlichkeiten</h2>
    <p>Offen und ehrlich: so funktioniert der Zufall. Ohne Upgrades und ohne Zielen zahlt ein Orb im Schnitt ${(L.rtp(L.BASE_SLOTS) * 100).toFixed(1)} % des Einsatzes zurück.</p>
    <table class="odds"><tr><th>Slot</th><th>Jetzt</th><th>Chance</th></tr>
      ${probs.map((p, i) => `<tr><td>${i + 1}</td><td>${fmtMult(S.slots[i])}</td><td>${(p * 100).toFixed(2)} %</td></tr>`).join('')}
    </table>
    <p>Walzen: Jeder bezahlte Orb füllt eine Walze. Walze 2 übernimmt mit ${Math.round((0.25 + S.reelBoost) * 100)} % das Symbol von Walze 1, Walze 3 bei Gleichstand mit ${Math.round((0.30 + S.reelBoost) * 100)} %. Sonst zufällig:</p>
    <table class="odds"><tr><th>Symbol</th><th>Grundchance</th><th>3 gleiche</th></tr>
      ${L.SYMBOLS.map(s => `<tr><td>${s.icon} ${s.name}</td><td>${Math.round((s.w / symTotal) * 100)} %</td><td>${L.COMBO_TEXT[s.id]}</td></tr>`).join('')}
    </table>
    <p>Jackpot-Rad: ${L.JACKPOTS.map(j => `${j.label} ${Math.round(j.p * 100)} %`).join(' · ')}. Die Felder auf dem Rad sind genau so gross wie ihre Chance.</p>
    <p>Pity: Nach 15 Würfen ohne 4x oder mehr steigt die Chance auf die Rand-Slots, bis du einen triffst.</p>
    <p>Tresor: Du setzt Taler ein und spielst am Tisch mit Chips (◎). Nach jeder geschafften Etage kannst du auszahlen: Einsatz × ${L.CASHOUT_LADDER.join(' / ')} für Etage 1–8, danach ×${L.CASHOUT_ENDLESS_STEP} pro Etage. Scheiterst du, ist der Einsatz weg. Im Schnitt fliessen je nach Spielweise rund 80–95 % zurück.</p>
    <p>Endlos-Modus: Nach dem Vault wächst das Ziel pro Etage ×${L.ENDLESS_GROWTH}, und alle Slots werden um ${Math.round((1 - L.HOUSE_EDGE_STEP) * 100)} % schwächer.</p>
    <p>Wochenturnier: Alle spielen in derselben Kalenderwoche denselben Zufall. Gleiche Entscheidungen führen zum gleichen Ergebnis.</p>
    <p>◈ Vault-Taler sind eine reine Spielwährung ohne Geldwert und nicht auszahlbar.</p>
    <button class="ghost" id="close">Schliessen</button>
  </div>`);
  $('#close').onclick = () => closeOverlay();
}

function newRun(isTournament = false, buyIn = 0) {
  tournament = isTournament;
  rng = tournament ? L.makeRng(weekSeed(isoWeek())) : L.makeRng();
  S = L.newRunState();
  S.buyIn = tournament ? 0 : buyIn;
  S.cashedOut = 0;
  shownBank = S.bankroll;
  reelsV = [{}, {}, {}];
  sticky = null; loseV = 0;
  playing = true; busy = false;
  showBanner(tournament ? 'WOCHENTURNIER' : 'ETAGE 1', `Ziel ${fmtC(L.floorTarget(S))} in ${S.dropsLeft} Würfen`, tournament ? C.gold : C.cyan, 1.8);
  sweep = { t: 0, life: 0.8 };
  updateHud(); updateButtons();
}

// ---------- HUD ----------
function updateButtons() {
  const dis = !playing || busy;
  document.querySelectorAll('.stake').forEach(b => { b.disabled = dis; });
  const s = L.stakeFor(S, 'safe'), n = L.stakeFor(S, 'normal');
  $('#st-safe').innerHTML = rich(fmtC(s));
  $('#st-normal').innerHTML = rich(fmtC(n));
  $('#st-allin').innerHTML = rich(`5×${fmtC(n)}`);
}
function updateHud() {
  $('#floor').innerHTML = rich((S.buyIn ? `${fmt(S.buyIn)} · ` : '') + (tournament ? '🏆 ' : '') + (L.isEndless(S) ? `ENDLOS · ETAGE ${S.floor + 1}` : S.floor === L.FLOORS - 1 ? 'THE VAULT' : `ETAGE ${S.floor + 1}/${L.FLOORS}`));
  $('#grand').innerHTML = rich(`GRAND ${fmtC(meta.grand)}`);
  $('#target').innerHTML = rich(`Ziel ${fmtC(L.floorTarget(S))}`);
  const d = $('#drops');
  d.textContent = `${S.dropsLeft} Würfe`;
  d.classList.toggle('low', S.dropsLeft <= 2 && playing);
  const hf = $('#heatfill');
  const od = S.overdrive > 0;
  hf.style.width = (od ? 100 : S.heat) + '%';
  hf.classList.toggle('od', od);
  $('#heatlabel').textContent = od ? `OVERDRIVE ×2 · ${S.overdrive}` : 'HEAT';
  $('#app').classList.toggle('overdrive', od);
  $('#mute').textContent = isMuted() ? '🔇' : '🔊';
  const prog = clamp(S.bankroll / L.floorTarget(S), 0, 1);
  $('#progfill').style.width = prog * 100 + '%';
  updateButtons();
}

// ---------- Zeichnen: Spielfeld ----------
function roundRect(c2, x, y, w, h, r) {
  c2.beginPath();
  c2.moveTo(x + r, y); c2.arcTo(x + w, y, x + w, y + h, r); c2.arcTo(x + w, y + h, x, y + h, r);
  c2.arcTo(x, y + h, x, y, r); c2.arcTo(x, y, x + w, y, r); c2.closePath();
}

function drawBoard() {
  const { w, h } = G;
  const od = S.overdrive > 0;
  ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(bgCanvas, 0, 0, w, h);
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  const sc = zoom * (1 + punch * 0.035);
  if (sc > 1.001) { const zx = zoom > 1.01 ? zoomX : G.cx, zy = zoom > 1.01 ? zoomY : G.slotY; ctx.translate(zx, zy); ctx.scale(sc, sc); ctx.translate(-zx, -zy); }

  drawFloorGrid(od);

  // Schwebende Lichtpunkte
  ctx.globalCompositeOperation = 'lighter';
  for (const m of motes) drawGlow(ctx, od ? C.gold : C.violet, m.x, m.y, m.r, 0.12 + 0.08 * Math.sin(time * 2 + m.ph));

  // Overdrive-Speedlines
  for (const s of streaks) {
    ctx.globalAlpha = s.a; ctx.fillStyle = rgba(s.col, 1);
    ctx.fillRect(s.x, s.y, 1.5, s.len);
  }

  // Pegs: Glow + Idle-Welle
  for (let r = 0; r < L.ROWS; r++) {
    for (let k = 0; k < r + 3; k++) {
      const x = pegX(r, k), y = pegY(r);
      if (x < -4 || x > w + 4) continue;
      const heat = pegHeat.get(r + ',' + k) || 0;
      const wave = Math.max(0, Math.sin(time * 2.2 - r * 0.55 - Math.abs(k - (r + 2) / 2) * 0.35));
      const col = od ? C.gold : heat > 0 ? C.white : theme().peg;
      drawGlow(ctx, col, x, y, 8 + heat * 18 + wave * 3, 0.10 + wave * 0.10 + heat * 0.9);
    }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  for (let r = 0; r < L.ROWS; r++) {
    for (let k = 0; k < r + 3; k++) {
      const x = pegX(r, k), y = pegY(r);
      if (x < -4 || x > w + 4) continue;
      const heat = pegHeat.get(r + ',' + k) || 0;
      const rr = PEG_R + 0.8 + heat * 1.5;
      ctx.drawImage(studSprite(), x - rr, y - rr, rr * 2, rr * 2);
      if (heat > 0.1) { ctx.globalAlpha = heat; ctx.fillStyle = '#fffbe8'; ctx.beginPath(); ctx.arc(x, y, rr * 0.6, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
    }
  }

  // Lichtsäulen
  ctx.globalCompositeOperation = 'lighter';
  for (const b of beams) {
    const p = b.t / b.life, a = (1 - p) ** 1.5;
    const bw = b.w * (1 - p * 0.6);
    const gr = ctx.createLinearGradient(0, G.slotY, 0, 0);
    gr.addColorStop(0, rgba(b.col, 0.85 * a)); gr.addColorStop(0.6, rgba(b.col, 0.25 * a)); gr.addColorStop(1, rgba(b.col, 0));
    ctx.globalAlpha = 1; ctx.fillStyle = gr;
    ctx.fillRect(b.x - bw / 2, 0, bw, G.slotY);
    ctx.fillStyle = rgba(C.white, 0.6 * a);
    ctx.fillRect(b.x - bw * 0.12, 0, bw * 0.24, G.slotY);
  }
  ctx.globalCompositeOperation = 'source-over';

  drawSlots(od);
  drawBalls(od);

  // Ringe + Funken
  ctx.globalCompositeOperation = 'lighter';
  for (const r of rings) {
    const p = r.t / r.life;
    ctx.globalAlpha = (1 - p) ** 1.3;
    ctx.strokeStyle = rgba(r.col, 1); ctx.lineWidth = r.width * (1 - p) + 0.5;
    ctx.beginPath(); ctx.arc(r.x, r.y, 4 + r.r1 * (1 - (1 - p) ** 3), 0, Math.PI * 2); ctx.stroke();
  }
  for (const s of sparks) {
    const a = 1 - s.t / s.life;
    drawGlow(ctx, s.col, s.x, s.y, s.r * (0.5 + a * 0.5), a);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

  drawReels(od);

  // Schwebetexte
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const f of floats) {
    const p = f.t / f.life;
    const s = p < 0.15 ? 1.7 - (p / 0.15) * 0.7 : 1;
    ctx.globalAlpha = p > 0.7 ? (1 - p) / 0.3 : 1;
    ctx.font = `400 ${f.size * s * 1.1}px ${SERIF}`;
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(6,5,4,0.9)';
    const y = f.y - p * 46;
    richLine(ctx, f.text, f.x, y, f.size * s, (t, tx) => { ctx.strokeText(t, tx, y); ctx.fillStyle = rgba(f.col, 1); ctx.fillText(t, tx, y); });
  }
  ctx.globalAlpha = 1;

  // Spotlight bei Walzen-Spannung
  if (spotV > 0.01) {
    const p = reelCenter(2);
    const gr = ctx.createRadialGradient(p.x, p.y, G.reelS * 0.6, p.x, p.y, Math.max(w, h));
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.12, `rgba(0,0,0,${0.55 * spotV})`); gr.addColorStop(1, `rgba(0,0,0,${0.8 * spotV})`);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

function drawFloorGrid(od) {
  const top = G.slotY + G.slotH * 0.5, bottom = G.h;
  if (bottom - top < 20) return;
  if (theme().id === 'noir') {
    const gr = ctx.createLinearGradient(0, top, 0, bottom);
    gr.addColorStop(0, 'rgba(233,196,106,0.10)'); gr.addColorStop(0.25, 'rgba(233,196,106,0.03)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, top, G.w, bottom - top);
    const lg = ctx.createLinearGradient(0, 0, G.w, 0);
    lg.addColorStop(0, 'rgba(233,196,106,0)'); lg.addColorStop(0.5, `rgba(233,196,106,${od ? 0.9 : 0.55})`); lg.addColorStop(1, 'rgba(233,196,106,0)');
    ctx.fillStyle = lg; ctx.fillRect(0, G.slotY + G.slotH + 10, G.w, 1);
    return;
  }
  const col = od ? C.gold : theme().grid;
  const horizon = top;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, horizon, G.w, bottom - horizon); ctx.clip();
  const gr = ctx.createLinearGradient(0, horizon, 0, bottom);
  gr.addColorStop(0, rgba(col, 0.0)); gr.addColorStop(1, rgba(col, 0.10));
  ctx.fillStyle = gr; ctx.fillRect(0, horizon, G.w, bottom - horizon);
  ctx.strokeStyle = rgba(col, 0.28); ctx.lineWidth = 1;
  for (let i = -10; i <= 10; i++) {
    ctx.beginPath(); ctx.moveTo(G.cx + i * 6, horizon); ctx.lineTo(G.cx + i * G.w * 0.22, bottom); ctx.stroke();
  }
  const speed = od ? 1.6 : 0.4;
  const off = (time * speed) % 1;
  for (let i = 0; i < 9; i++) {
    const p = (i + off) / 9;
    const y = horizon + (bottom - horizon) * p * p;
    ctx.globalAlpha = p; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(G.w, y); ctx.stroke();
  }
  ctx.restore();
}

function drawSlots(od) {
  const sw = G.dx - 4;
  for (let k = 0; k < 9; k++) {
    const m = S.slots[k] + (sticky ? sticky[k] : 0);
    const shown = od ? m * 2 : m;
    const col = tierColor(m);
    const bnc = slotBounce[k];
    const x = slotX(k) - sw / 2;
    const y = G.slotY + Math.sin(bnc * Math.PI) * 6;
    // Glow
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, col, slotX(k), y + G.slotH / 2, sw * (0.8 + bnc * 0.9), (m >= 20 ? 0.22 : 0.08) + bnc * 0.6);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // Lackkörper
    const gr = ctx.createLinearGradient(0, y, 0, y + G.slotH);
    gr.addColorStop(0, '#1d1b18'); gr.addColorStop(0.5, '#0c0b0a'); gr.addColorStop(1, '#050505');
    ctx.fillStyle = gr; roundRect(ctx, x, y, sw, G.slotH, 6); ctx.fill();
    if (bnc > 0.02) { ctx.fillStyle = rgba(col, bnc * 0.55); ctx.fill(); }
    // Metallrand in Stufenfarbe
    const rim = ctx.createLinearGradient(0, y, 0, y + G.slotH);
    rim.addColorStop(0, rgba(col.map(v => Math.min(255, v + 50)), 1)); rim.addColorStop(0.5, rgba(col, 0.9)); rim.addColorStop(1, rgba(col.map(v => v * 0.45), 1));
    ctx.strokeStyle = rim; ctx.lineWidth = m >= 20 ? 1.8 : 1.1; ctx.stroke();
    // Glanzkante
    ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(x + 3, y + 1.5, sw - 6, 1);
    if (m >= 20) {
      ctx.save(); roundRect(ctx, x, y, sw, G.slotH, 6); ctx.clip();
      const sx = x - sw + ((time * 0.6 + k * 0.13) % 1.8) * sw * 2.2;
      const sg = ctx.createLinearGradient(sx, 0, sx + sw * 0.5, 0);
      sg.addColorStop(0, 'rgba(255,240,200,0)'); sg.addColorStop(0.5, 'rgba(255,240,200,0.22)'); sg.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = sg; ctx.fillRect(x, y, sw, G.slotH);
      ctx.restore();
      if (Math.random() < 0.03) sparkBurst(slotX(k) + (Math.random() - 0.5) * sw, y + Math.random() * G.slotH, 1, C.gold, 25, 0.6, -20);
    }
    // Wert – gravierte Serifenziffern
    const fs = sw < 34 ? 13 : 15;
    ctx.font = `400 ${fs}px ${SERIF}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.8)'; ctx.fillText(fmtMult(shown), slotX(k), y + G.slotH / 2 + 1.2);
    const tg = ctx.createLinearGradient(0, y + 4, 0, y + G.slotH - 4);
    tg.addColorStop(0, rgba(col.map(v => Math.min(255, v + 70)), 1)); tg.addColorStop(1, rgba(col, 1));
    ctx.fillStyle = bnc > 0.3 ? '#fffbe8' : tg;
    ctx.fillText(fmtMult(shown), slotX(k), y + G.slotH / 2);
    if (sticky && sticky[k]) {
      ctx.fillStyle = rgba(C.gold, 1); ctx.font = '900 11px system-ui';
      ctx.fillText(`+${sticky[k]}`, slotX(k), y - 9);
    }
  }
}

function drawBalls(od) {
  // Zielanzeige
  if (playing && !busy) {
    const ax = G.cx + aim * G.dx * 0.8, ay = G.y0 - 30 + Math.sin(time * 3) * 3;
    ctx.globalCompositeOperation = 'lighter';
    const sk = skin(), sg = od ? C.gold : K.skinColor(sk.glow, time), sc = od ? C.gold : K.skinColor(sk.core, time);
    for (let i = 1; i <= 4; i++) drawGlow(ctx, sg, ax, ay + i * 7 + 6, 4, 0.5 - i * 0.1);
    drawGlow(ctx, sg, ax, ay, 28, 0.55);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(orbSprite(sc), ax - BALL_R, ay - BALL_R, BALL_R * 2, BALL_R * 2);
  }
  for (const b of balls) {
    const sk = skin();
    const col = b.col || (od ? C.gold : K.skinColor(sk.core, time));
    const glowCol = b.col || (od ? C.gold : K.skinColor(sk.glow, time));
    ctx.globalCompositeOperation = 'lighter';
    b.trail.forEach((p, i) => drawGlow(ctx, glowCol, p.x, p.y, BALL_R * 1.8 * (i / b.trail.length), 0.45 * (i / b.trail.length)));
    drawGlow(ctx, glowCol, b.x, b.y, BALL_R * 4, 0.7);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    const sq = b.squash * 0.28;
    ctx.save(); ctx.translate(b.x, b.y); ctx.scale(1 + sq, 1 - sq);
    ctx.drawImage(orbSprite(col), -BALL_R, -BALL_R, BALL_R * 2, BALL_R * 2);
    ctx.restore();
  }
}

const ICONS = L.SYMBOLS.map(s => s.icon);
function drawReels(od) {
  const s = G.reelS, gap = 10, total = s * 3 + gap * 2;
  const x0 = G.cx - total / 2, y = G.reelY;
  const tension = reelsV[2].state === 'spin' && reelsV[2].tension;
  // Gehäuse
  const cab = ctx.createLinearGradient(0, y - 12, 0, y + s + 12);
  cab.addColorStop(0, '#3a3125'); cab.addColorStop(0.08, '#17140f'); cab.addColorStop(0.92, '#0c0a08'); cab.addColorStop(1, '#2c241a');
  ctx.fillStyle = cab; roundRect(ctx, x0 - 12, y - 12, total + 24, s + 24, 18); ctx.fill();
  ctx.strokeStyle = rgba(C.gold, od ? 1 : 0.7); ctx.lineWidth = 1.5; ctx.stroke();
  // Lauflichter am Gehäuse
  const bulbs = 14;
  for (let i = 0; i < bulbs; i++) {
    const bx = x0 - 4 + (i / (bulbs - 1)) * (total + 8);
    const on = (i + Math.floor(time * (tension || od ? 14 : 4))) % 3 === 0;
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, C.gold, bx, y - 12, on ? 7 : 3, on ? 0.8 : 0.2);
    drawGlow(ctx, C.gold, bx, y + s + 12, on ? 7 : 3, on ? 0.8 : 0.2);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  for (let i = 0; i < 3; i++) {
    const r = reelsV[i];
    const x = x0 + i * (s + gap);
    const hot = r.win || (tension && i === 2);
    // Fenster
    const wg = ctx.createLinearGradient(0, y, 0, y + s);
    wg.addColorStop(0, '#05020a'); wg.addColorStop(0.25, '#f3ecff'); wg.addColorStop(0.75, '#f3ecff'); wg.addColorStop(1, '#05020a');
    ctx.fillStyle = '#0b0a09'; roundRect(ctx, x, y, s, s, 10); ctx.fill();
    ctx.save(); roundRect(ctx, x, y, s, s, 10); ctx.clip();
    ctx.globalAlpha = 0.12; ctx.fillStyle = wg; ctx.fillRect(x, y, s, s); ctx.globalAlpha = 1;
    ctx.font = `${s * 0.56}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (r.state === 'spin') {
      const speed = r.tension ? 26 : 30;
      const pos = time * speed;
      const base = Math.floor(pos), off = pos - base;
      for (let j = -1; j <= 1; j++) {
        const icon = ICONS[(base + j + i * 2 + 1000) % ICONS.length];
        const yy = y + s / 2 + (j + off) * s * 0.85;
        ctx.globalAlpha = 0.35; ctx.fillText(icon, x + s / 2, yy - s * 0.12);
        ctx.globalAlpha = 0.75; ctx.fillText(icon, x + s / 2, yy);
        ctx.globalAlpha = 0.35; ctx.fillText(icon, x + s / 2, yy + s * 0.12);
      }
      ctx.globalAlpha = 1;
    } else if (r.state === 'stop') {
      const p = Math.min(1, r.t / 0.3);
      const yy = y + s / 2 + (1 - easeOutBack(p)) * -s * 0.7;
      const icon = L.SYMBOLS.find(z => z.id === r.sym).icon;
      if (r.win) {
        const pul = 1 + 0.12 * Math.sin((r.wt || 0) * 14);
        ctx.save(); ctx.translate(x + s / 2, yy + 2); ctx.scale(pul, pul); ctx.fillText(icon, 0, 0); ctx.restore();
      } else ctx.fillText(icon, x + s / 2, yy + 2);
    } else {
      ctx.fillStyle = 'rgba(233,196,106,0.25)'; ctx.font = `400 ${s * 0.42}px ${SERIF}`;
      ctx.fillText('?', x + s / 2, y + s / 2);
    }
    // Zylinder-Schatten
    const sh = ctx.createLinearGradient(0, y, 0, y + s);
    sh.addColorStop(0, 'rgba(0,0,0,0.75)'); sh.addColorStop(0.3, 'rgba(0,0,0,0)'); sh.addColorStop(0.7, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.75)');
    ctx.fillStyle = sh; ctx.fillRect(x, y, s, s);
    ctx.restore();
    // Rahmen
    if (hot) {
      const hc = r.win ? C.gold : [255, 80 + Math.floor(127 * (1 + Math.sin(time * 20))) % 175, 80];
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, hc, x + s / 2, y + s / 2, s * 1.1, 0.6 + 0.3 * Math.sin(time * 18));
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = rgba(hc, 1); ctx.lineWidth = 3;
    } else { ctx.strokeStyle = 'rgba(233,196,106,0.35)'; ctx.lineWidth = 1; }
    roundRect(ctx, x, y, s, s, 10); ctx.stroke();
  }
  // Gewinnlinie
  if (reelsV[0].win) {
    const ly = y + s / 2;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(time * 16);
    ctx.fillStyle = rgba(C.gold, 1); ctx.fillRect(x0 - 8, ly - 1.5, total + 16, 3);
    for (let i = 0; i < 6; i++) drawGlow(ctx, C.gold, x0 + (i / 5) * total, ly, 18, 0.5);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
}

// ---------- Zeichnen: FX-Layer (ganzer Bildschirm) ----------
// Zeichnet Text, in dem '◈' durch das Taler-Logo ersetzt wird. seg(text, x) zeichnet ein Textstück linksbündig.
function richLine(c2, text, x, y, size, seg) {
  const parts = String(text).split('◈');
  if (parts.length === 1) { c2.textAlign = 'center'; seg(text, x, true); return; }
  const icon = size * 0.95, gap = size * 0.12;
  const pieces = [];
  parts.forEach((p, i) => {
    const t = i > 0 ? p.replace(/^ /, '') : p.replace(/ $/, '');
    if (t) pieces.push({ t, w: c2.measureText(t).width });
    if (i < parts.length - 1) pieces.push({ icon: true, w: icon + gap * (t ? 2 : 1) });
  });
  const total = pieces.reduce((a, p) => a + p.w, 0);
  let cx = x - total / 2;
  c2.textAlign = 'left';
  for (const p of pieces) {
    if (p.icon) {
      if (talerReady) c2.drawImage(talerImg, cx + gap, y - icon / 2 - size * 0.04, icon, icon);
    } else seg(p.t, cx, false);
    cx += p.w;
  }
  c2.textAlign = 'center';
}

function fancyText(c2, text, x, y, size, col, { extrude = true, stroke = true } = {}) {
  c2.font = `400 ${size}px ${SERIF}`;
  c2.textBaseline = 'middle';
  const gr = c2.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, rgba(col.map(v => Math.min(255, v + 60)), 1)); gr.addColorStop(0.55, rgba(col, 1)); gr.addColorStop(1, rgba(col.map(v => v * 0.6), 1));
  richLine(c2, text, x, y, size, (t, tx) => {
    if (extrude) {
      c2.fillStyle = rgba(col.map(v => v * 0.25), 1);
      for (let i = Math.round(size * 0.07); i > 0; i -= 1) c2.fillText(t, tx, y + i);
    }
    if (stroke) { c2.lineWidth = Math.max(3, size * 0.08); c2.strokeStyle = '#070605'; c2.lineJoin = 'round'; c2.strokeText(t, tx, y); }
    c2.fillStyle = gr; c2.fillText(t, tx, y);
  });
}

function godRays(c2, x, y, r, col, a, rot) {
  c2.save(); c2.translate(x, y); c2.rotate(rot);
  c2.globalCompositeOperation = 'lighter';
  const n = 14;
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2;
    const gr = c2.createRadialGradient(0, 0, 0, 0, 0, r);
    gr.addColorStop(0, rgba(col, 0.35 * a)); gr.addColorStop(1, rgba(col, 0));
    c2.fillStyle = gr;
    c2.beginPath(); c2.moveTo(0, 0); c2.arc(0, 0, r, ang, ang + Math.PI / n * 0.9); c2.closePath(); c2.fill();
  }
  c2.restore();
  c2.globalCompositeOperation = 'source-over';
}

function drawFx() {
  const W = G.W, H = G.H;
  const od = S.overdrive > 0;
  fx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
  fx.clearRect(0, 0, W, H);
  fx.globalAlpha = 1; fx.globalCompositeOperation = 'source-over';

  // Overdrive-Ränder
  if (od) {
    fx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 10; i++) {
      const yy = ((time * 260 + i * (H / 10)) % (H + 80)) - 40;
      const fl = 0.5 + 0.5 * Math.sin(time * 30 + i);
      drawGlow(fx, i % 2 ? C.gold : C.mag, 0, yy, 50 + fl * 20, 0.45);
      drawGlow(fx, i % 2 ? C.mag : C.gold, W, H - yy, 50 + fl * 20, 0.45);
    }
    fx.globalAlpha = 1; fx.globalCompositeOperation = 'source-over';
  }

  // Near-Miss / Verlust Vignette
  const vig = (col, a) => {
    const gr = fx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    gr.addColorStop(0, rgba(col, 0)); gr.addColorStop(1, rgba(col, a));
    fx.fillStyle = gr; fx.fillRect(0, 0, W, H);
  };
  if (nearMissV > 0.02) vig([120, 0, 20], 0.65 * nearMissV * (0.75 + 0.25 * Math.sin(time * 12)));
  if (loseV > 0.02) vig([140, 0, 20], 0.7 * loseV);

  // Bodensweep (Etage geschafft)
  if (sweep) {
    const p = sweep.t / sweep.life;
    const x = -W * 0.5 + p * W * 2;
    fx.save(); fx.globalCompositeOperation = 'lighter';
    const gr = fx.createLinearGradient(x - 120, 0, x + 120, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${0.35 * (1 - p)})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    fx.setTransform(G.dpr, 0, -0.35 * G.dpr, G.dpr, 0, 0);
    fx.fillStyle = gr; fx.fillRect(x - 120 - H * 0.35, 0, 240 + H * 0.7, H);
    fx.restore();
    fx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
  }

  drawWheel();
  drawCeleb();

  // Konfetti
  for (const p of confettiP) {
    fx.globalAlpha = Math.min(1, (p.life - p.t) * 2);
    fx.save(); fx.translate(p.x, p.y); fx.rotate(p.rot);
    fx.scale(1, Math.abs(Math.cos(p.t * 6 + p.wob)));
    fx.fillStyle = p.col; fx.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2);
    fx.restore();
  }
  fx.globalAlpha = 1;

  // Münzen
  const cs = chipSprite(), ts = coinSprite();
  for (const c of coins) {
    if (c.t < 0) continue;
    fx.save(); fx.translate(c.x, c.y);
    if (c.bill) {
      fx.rotate(Math.sin(c.spin * 0.7) * 0.6); fx.scale(1, Math.max(0.2, Math.abs(Math.cos(c.spin * 0.5))));
      fx.drawImage(billSprite(c.bill), -c.size, -c.size / 2, c.size * 2, c.size);
    } else {
      fx.scale(Math.max(0.15, Math.abs(Math.cos(c.spin))), 1);
      fx.drawImage(c.taler ? ts : cs, -c.size, -c.size, c.size * 2, c.size * 2);
    }
    fx.restore();
  }

  drawBanner();

  if (flash > 0.01) {
    fx.globalCompositeOperation = 'lighter';
    fx.fillStyle = rgba(flashCol, flash * 0.55); fx.fillRect(0, 0, W, H);
    fx.globalCompositeOperation = 'source-over';
  }
}

function drawBanner() {
  if (!banner || celeb) return;
  const b = banner;
  const p = b.t / b.life;
  const inP = Math.min(1, b.t / 0.55);
  const scale = 0.2 + 0.8 * easeOutElastic(inP);
  const alpha = p > 0.82 ? (1 - p) / 0.18 : 1;
  const cy = G.oy + G.h * 0.34;
  fx.save();
  fx.globalAlpha = alpha;
  godRays(fx, G.W / 2, cy, 190, b.col, alpha * 0.8, time * 0.6);
  fx.translate(G.W / 2, cy); fx.scale(scale, scale);
  const size = Math.min(56, (G.W * 0.92) / (b.text.length * 0.66));
  fx.globalCompositeOperation = 'lighter';
  drawGlow(fx, b.col, 0, 0, size * 3, 0.35);
  fx.globalCompositeOperation = 'source-over';
  fx.globalAlpha = alpha;
  fancyText(fx, b.text, 0, 0, size, b.col);
  if (b.sub) fancyText(fx, b.sub, 0, size * 0.95, 22, C.white, { extrude: false });
  fx.restore();
}

function drawCeleb() {
  if (!celeb) return;
  const c = celeb, W = G.W, H = G.H;
  const tierCol = TIERS[c.tier].col;
  const end = c.dur + c.hold;
  const a = c.t < 0.25 ? c.t / 0.25 : c.t > end ? Math.max(0, 1 - (c.t - end) / c.out) : 1;
  fx.globalAlpha = a * 0.78; fx.fillStyle = '#05020a'; fx.fillRect(0, 0, W, H);
  fx.globalAlpha = a;
  const cy = H * 0.42;
  godRays(fx, W / 2, cy, Math.max(W, H) * 0.8, tierCol, a, time * 0.5);
  godRays(fx, W / 2, cy, Math.max(W, H) * 0.6, C.white, a * 0.4, -time * 0.8);
  fx.globalCompositeOperation = 'lighter';
  drawGlow(fx, tierCol, W / 2, cy, 260, a * 0.7);
  fx.globalCompositeOperation = 'source-over';
  fx.globalAlpha = a;
  const pop = easeOutElastic(Math.min(1, c.t / 0.7));
  const wob = 1 + Math.sin(time * 7) * 0.025 + (c.peaked ? Math.max(0, 0.25 - (c.t - c.dur) * 0.8) : 0);
  const titleSize = Math.min(64, (W * 0.9) / (c.label.length * 0.64));
  fx.save(); fx.translate(W / 2, cy - 60); fx.scale(pop * wob, pop * wob); fx.rotate(Math.sin(time * 3) * 0.03);
  fancyText(fx, c.label, 0, 0, titleSize, tierCol);
  fx.restore();
  const p = Math.min(1, c.t / c.dur);
  const numSize = Math.min(78, 40 + p * 30 + c.tier * 4) * (c.peaked ? wob : 1);
  fx.save(); fx.translate(W / 2, cy + 30);
  fancyText(fx, (c.taler ? fmt : fmtC)(c.shown), 0, 0, numSize, C.gold);
  fx.restore();
  fx.globalAlpha = a * 0.7;
  fx.font = '700 13px system-ui'; fx.fillStyle = '#cbbfe8'; fx.textAlign = 'center';
  fx.fillText(c.t < c.dur ? 'Tippen zum Überspringen' : '', W / 2, H * 0.78);
  fx.globalAlpha = 1;
}

function drawWheel() {
  if (!wheel) return;
  const w = wheel, W = G.W, H = G.H;
  const R = Math.min(W, H) * 0.36 * (0.6 + 0.4 * easeOutBack(w.show));
  const cx = W / 2, cy = H * 0.5;
  fx.globalAlpha = 0.85 * w.show; fx.fillStyle = '#05020a'; fx.fillRect(0, 0, W, H); fx.globalAlpha = 1;
  godRays(fx, cx, cy, R * 2.2, C.gold, 0.7 * w.show, time * 0.4);
  const cols = { mini: [C.cyan, [10, 90, 120]], minor: [C.violet, [40, 20, 110]], major: [C.mag, [110, 10, 80]], grand: [C.gold, [140, 90, 0]] };
  fx.save(); fx.translate(cx, cy); fx.rotate(w.angle);
  for (const s of w.segs) {
    const [c1, c2] = cols[s.id];
    const gr = fx.createRadialGradient(0, 0, R * 0.15, 0, 0, R);
    gr.addColorStop(0, rgba(c2, 1)); gr.addColorStop(1, rgba(c1, 1));
    fx.beginPath(); fx.moveTo(0, 0); fx.arc(0, 0, R, s.a0, s.a1); fx.closePath();
    fx.fillStyle = gr; fx.fill();
    fx.strokeStyle = '#ffe9a0'; fx.lineWidth = 2; fx.stroke();
    const mid = (s.a0 + s.a1) / 2;
    fx.save(); fx.rotate(mid);
    if (s.a1 - s.a0 > 0.3) {
      const narrow = s.a1 - s.a0 < 0.8;
      const txt = narrow ? `${s.mult}x` : `${s.label} ${s.mult}x`;
      fx.font = `900 ${narrow ? 15 : 17}px system-ui`; fx.textAlign = 'right'; fx.textBaseline = 'middle';
      fx.lineWidth = 4; fx.strokeStyle = 'rgba(0,0,0,0.5)'; fx.strokeText(txt, R - 14, 0);
      fx.fillStyle = '#fff'; fx.fillText(txt, R - 14, 0);
    } else {
      fx.fillStyle = rgba(C.gold, 1); fx.font = '900 13px system-ui'; fx.textAlign = 'left'; fx.textBaseline = 'middle';
      fx.fillText('GRAND', R + 22, 0);
    }
    fx.restore();
  }
  fx.restore();
  // Glanz
  fx.save(); fx.beginPath(); fx.arc(cx, cy, R, 0, Math.PI * 2); fx.clip();
  const gl = fx.createLinearGradient(0, cy - R, 0, cy);
  gl.addColorStop(0, 'rgba(255,255,255,0.28)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
  fx.fillStyle = gl; fx.beginPath(); fx.ellipse(cx, cy - R * 0.45, R * 0.95, R * 0.6, 0, 0, Math.PI * 2); fx.fill();
  fx.restore();
  // Metallring + Lauflichter
  const rg = fx.createLinearGradient(0, cy - R, 0, cy + R);
  rg.addColorStop(0, '#fff3b0'); rg.addColorStop(0.5, '#b8860b'); rg.addColorStop(1, '#ffe08a');
  fx.strokeStyle = rg; fx.lineWidth = 14; fx.beginPath(); fx.arc(cx, cy, R + 7, 0, Math.PI * 2); fx.stroke();
  const n = 28;
  fx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2;
    const on = w.done ? Math.floor(time * 8) % 2 === 0 : (i + Math.floor(time * 18)) % 4 === 0;
    drawGlow(fx, on ? C.white : C.gold, cx + Math.cos(ang) * (R + 7), cy + Math.sin(ang) * (R + 7), on ? 11 : 5, on ? 1 : 0.5);
  }
  fx.globalAlpha = 1; fx.globalCompositeOperation = 'source-over';
  // Nabe
  const hub = fx.createRadialGradient(cx - 6, cy - 6, 2, cx, cy, R * 0.17);
  hub.addColorStop(0, '#fff6c8'); hub.addColorStop(1, '#8a5a00');
  fx.fillStyle = hub; fx.beginPath(); fx.arc(cx, cy, R * 0.17, 0, Math.PI * 2); fx.fill();
  fx.fillStyle = '#3a2400'; fx.font = '900 12px system-ui'; fx.textAlign = 'center'; fx.textBaseline = 'middle'; fx.fillText('VAULT', cx, cy);
  // Zeiger (zuckt bei jedem Tick)
  fx.save(); fx.translate(cx, cy - R - 16); fx.rotate(w.kick);
  fx.beginPath(); fx.moveTo(-15, -6); fx.lineTo(15, -6); fx.lineTo(0, 26); fx.closePath();
  fx.fillStyle = '#fff'; fx.fill(); fx.strokeStyle = '#b8860b'; fx.lineWidth = 3; fx.stroke();
  fx.restore();
  fancyText(fx, `GRAND-POOL ${fmtC(meta.grand)}`, cx, cy + R + 40, 18, C.gold, { extrude: false });
}

// ---------- Loop ----------
function update(dt) {
  time += dt;
  updateBalls(dt);
  updateWheel(dt);
  updateCeleb(dt);
  const od = S.overdrive > 0;
  for (let i = rings.length - 1; i >= 0; i--) { rings[i].t += dt; if (rings[i].t > rings[i].life) rings.splice(i, 1); }
  for (let i = beams.length - 1; i >= 0; i--) { beams[i].t += dt; if (beams[i].t > beams[i].life) beams.splice(i, 1); }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i]; p.t += dt; p.vy += p.grav * dt; p.vx *= 1 - dt * 1.5; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.t > p.life) sparks.splice(i, 1);
  }
  for (let i = confettiP.length - 1; i >= 0; i--) {
    const p = confettiP[i]; p.t += dt; p.x += (p.vx + Math.sin(p.t * 3 + p.wob) * 30) * dt; p.y += p.vy * dt; p.rot += p.rv * dt;
    if (p.t > p.life || p.y > G.H + 20) confettiP.splice(i, 1);
  }
  for (let i = coins.length - 1; i >= 0; i--) {
    const c = coins[i]; c.t += dt; c.spin += c.sv * dt;
    if (c.home && c.t > c.delay) {
      const dx = G.bankX - c.x, dy = G.bankY - c.y, d = Math.hypot(dx, dy);
      const acc = 2600;
      c.vx += (dx / d) * acc * dt; c.vy += (dy / d) * acc * dt;
      c.vx *= 1 - dt * 2.2; c.vy *= 1 - dt * 2.2;
      if (d < 26) { coins.splice(i, 1); bumpBank(); continue; }
    } else { c.vy += (c.bill ? 380 : 900) * dt; if (c.bill) c.vx *= 1 - dt * 1.2; }
    c.x += c.vx * dt; c.y += c.vy * dt;
    if (c.t > c.life || c.y > G.H + 40) coins.splice(i, 1);
  }
  for (let i = floats.length - 1; i >= 0; i--) { floats[i].t += dt; if (floats[i].t > floats[i].life) floats.splice(i, 1); }
  for (const [k, v] of pegHeat) { const nv = v - dt * 2.5; if (nv <= 0) pegHeat.delete(k); else pegHeat.set(k, nv); }
  for (let k = 0; k < 9; k++) slotBounce[k] = Math.max(0, slotBounce[k] - dt * 3);
  for (const r of reelsV) { if (r.state === 'stop') r.t += dt; if (r.win) r.wt = (r.wt || 0) + dt; }
  for (const m of motes) { m.y -= m.v * dt * (od ? 4 : 1); m.x += Math.sin(time + m.ph) * 4 * dt; if (m.y < -20) { m.y = G.h + 20; m.x = Math.random() * G.w; } }
  if (od && Math.random() < 0.6) streaks.push({ x: Math.random() * G.w, y: -60, len: 40 + Math.random() * 80, v: 900 + Math.random() * 600, a: 0.15 + Math.random() * 0.2, col: Math.random() < 0.5 ? C.gold : C.mag });
  for (let i = streaks.length - 1; i >= 0; i--) { streaks[i].y += streaks[i].v * dt; if (streaks[i].y > G.h) streaks.splice(i, 1); }
  if (banner) { banner.t += dt; if (banner.t > banner.life) banner = null; }
  if (sweep) { sweep.t += dt; if (sweep.t > sweep.life) sweep = null; }
  const tension = reelsV[2].state === 'spin' && reelsV[2].tension;
  spotV += ((tension ? 1 : 0) - spotV) * Math.min(1, dt * 5);
  flash = Math.max(0, flash - dt * 2.8);
  shake = Math.max(0, shake - dt * 32);
  punch = Math.max(0, punch - dt * 4);
  loseV = Math.max(0, loseV - dt * 0.8);

  // Zähler rollt hoch
  const diff = S.bankroll - shownBank;
  if (Math.abs(diff) > 0.5) {
    const step = diff * Math.min(1, dt * 3.5) + Math.sign(diff) * dt * 20;
    shownBank = Math.abs(step) > Math.abs(diff) ? S.bankroll : shownBank + step;
  } else shownBank = S.bankroll;
  const bank = $('#bank');
  const txt = num(shownBank);
  if (bank.textContent !== txt) {
    bank.textContent = txt;
    const fs = txt.length > 11 ? 24 : txt.length > 9 ? 30 : txt.length > 7 ? 35 : 40;
    if (bank._fs !== fs) { bank._fs = fs; bank.style.fontSize = fs + 'px'; }
  }
  S.stats.peak = Math.max(S.stats.peak, S.bankroll);
  bank.classList.toggle('up', diff > 1);
}

let hudTimer = 0;
const perf = { frames: 0, acc: 0, fps: 60 };
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  update(dt);
  drawBoard();
  drawFx();
  hudTimer += dt;
  if (hudTimer > 0.15) { hudTimer = 0; updateHud(); }
  perf.frames++; perf.acc += dt;
  if (perf.acc > 1) { perf.fps = perf.frames / perf.acc; perf.frames = 0; perf.acc = 0; }
  musicTick(S.heat, S.overdrive > 0, playing && !document.hidden);
  requestAnimationFrame(frame);
}

updateHud();
showStart();
if (zustupfJustBought) setTimeout(() => { toast(`Danke! ${fmt(zustupfJustBought.taler)} in deinem Tresor.`, 3500); confetti(150); sfx.sparkle(); }, 500);
if (premiumJustBought) setTimeout(() => { toast('★ Premium freigeschaltet – viel Spass!', 3500); confetti(200); }, 400);
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}

// Debug-Hooks nur mit ?debug in der URL (zum Testen von Combos, Rad, Shop)
if (new URLSearchParams(location.search).has('debug')) {
  window.__ov = { get S() { return S; }, runCombo, jackpotWheel, showShop, celebrate, startOverdrive, perf, L };
}
