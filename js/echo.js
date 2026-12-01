// ECHO – Sammle Gold, bring es in den Tresor, berühre nie deine Vergangenheit.
import { audioInit, sfx, setMuted, isMuted, musicTick, vib } from './audio.js';

const $ = s => document.querySelector(s);
const canvas = $('#game');
const ctx = canvas.getContext('2d');
const wait = ms => new Promise(r => setTimeout(r, ms));
const num = n => Math.round(n).toLocaleString('de-CH');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SERIF = 'Didot, "Bodoni 72", "Bodoni MT", "Playfair Display", "Times New Roman", Georgia, serif';

// ---------- Spielregeln ----------
const DT = 1 / 60;            // feste Simulationsschritte (deterministisch)
const LOOP_STEPS = 600;       // 10 Sekunden pro Loop
const GRACE = 45;             // Schritte Schonzeit nach jedem Rücksprung
const A = 1.55;               // Arena: Breite 1, Höhe A (Hochformat)
const PR = 0.024;             // Radius Spieler
const GR = 0.021;             // Radius Echo
const HIT = (PR + GR) * 0.68; // Kollisionsabstand (gnädig)
const NEAR = PR + GR + 0.032; // Beinahe-Treffer
const VMAX = 0.9;             // Arena-Breiten pro Sekunde
const VAULT = { x: 0.5, y: A / 2, r: 0.085 };
const COIN_R = 0.026;
const COINS_ON_FIELD = 3;
const ECHO_LIFE = 5;          // höchstens so viele Echos gleichzeitig
const PREVIEW = 70;           // Schritte Vorschau-Spur (~1.2 s)
const quotaFor = L => Math.round(L * (5 + L * 0.6));

const PERKS = [
  { id: 'shield', name: 'Schild', desc: 'Überlebe eine Echo-Berührung', apply: s => { s.perk.shield++; } },
  { id: 'magnet', name: 'Magnet', desc: 'Münzen fliegen dir aus der Nähe zu', apply: s => { s.perk.magnet += 0.07; } },
  { id: 'vault', name: 'Grosser Tresor', desc: 'Tresor +30 % grösser', apply: s => { s.perk.vault *= 1.3; } },
  { id: 'speed', name: 'Schnelle Füsse', desc: '+15 % Tempo', apply: s => { s.perk.speed *= 1.15; } },
  { id: 'erase', name: 'Echo löschen', desc: 'Dein ältestes Echo verschwindet sofort', apply: s => { s.ghosts.shift(); } },
  { id: 'rush', name: 'Goldrausch', desc: '+1 Münze gleichzeitig auf dem Feld', apply: s => { s.perk.coins++; spawnCoin(); } },
  { id: 'greed', name: 'Gier', desc: 'Volle Taschen: +10 % mehr Bonus pro Münze', apply: s => { s.perk.greed += 0.1; } },
  { id: 'calm', name: 'Atempause', desc: 'Nächste Quote −30 %', apply: s => { s.perk.calm = true; } },
];

// ---------- Farben ----------
const GOLD = [233, 196, 106], ROSE = [232, 160, 126], PEARL = [250, 244, 230], RED = [217, 90, 90];
const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

// ---------- Zufall (seedbar, für Daily) ----------
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const today = () => new Date().toISOString().slice(0, 10);
const daySeed = d => [...d].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

// ---------- Speicher ----------
const META0 = { best: 0, bestLoop: 0, runs: 0, daily: {}, muted: false };
let meta;
try { meta = { ...META0, ...JSON.parse(localStorage.getItem('echo') || '{}') }; } catch { meta = { ...META0 }; }
const save = () => { try { localStorage.setItem('echo', JSON.stringify(meta)); } catch { /* ignore */ } };
setMuted(meta.muted);

// ---------- Sprites ----------
const cache = new Map();
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function glow(col) {
  const k = 'g' + col; if (cache.has(k)) return cache.get(k);
  const c = mk(128, 128), g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, rgba(col, 1)); gr.addColorStop(0.2, rgba(col, 0.6)); gr.addColorStop(0.5, rgba(col, 0.15)); gr.addColorStop(1, rgba(col, 0));
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); cache.set(k, c); return c;
}
function pearl(col) {
  const k = 'p' + col; if (cache.has(k)) return cache.get(k);
  const c = mk(96, 96), g = c.getContext('2d');
  const gr = g.createRadialGradient(36, 32, 2, 48, 48, 46);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.3, rgba(mix(col, [255, 255, 255], 0.5))); gr.addColorStop(0.75, rgba(col)); gr.addColorStop(1, rgba(col.map(v => v * 0.35)));
  g.fillStyle = gr; g.beginPath(); g.arc(48, 48, 44, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.ellipse(34, 30, 10, 6, -0.6, 0, Math.PI * 2); g.fill();
  cache.set(k, c); return c;
}
const coinImg = new Image(); coinImg.src = 'icons/taler.svg';
function drawGlow(col, x, y, r, a) { if (a <= 0.004) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(glow(col), x - r, y - r, r * 2, r * 2); }

// ---------- Layout ----------
const V = { w: 0, h: 0, dpr: 1, ax: 0, ay: 0, s: 1 }; // s = Pixel pro Arena-Einheit
let bg = null;
function resize() {
  const r = canvas.getBoundingClientRect();
  V.dpr = Math.min(window.devicePixelRatio || 1, 2);
  V.w = r.width; V.h = r.height;
  canvas.width = Math.round(V.w * V.dpr); canvas.height = Math.round(V.h * V.dpr);
  const pad = 14;
  V.s = Math.min((V.w - pad * 2), (V.h - pad * 2) / A);
  V.ax = (V.w - V.s) / 2; V.ay = (V.h - V.s * A) / 2;
  buildBg();
}
const X = x => V.ax + x * V.s, Y = y => V.ay + y * V.s;
function buildBg() {
  const w = Math.max(1, Math.round(V.w)), h = Math.max(1, Math.round(V.h));
  bg = mk(w, h); const g = bg.getContext('2d');
  // Arena-Boden: schwarzer Lack mit Marmoradern
  const fx = V.ax, fy = V.ay, fw = V.s, fh = V.s * A;
  const fl = g.createRadialGradient(fx + fw / 2, fy + fh * 0.4, 10, fx + fw / 2, fy + fh / 2, fh * 0.8);
  fl.addColorStop(0, '#191612'); fl.addColorStop(1, '#070606');
  g.fillStyle = fl; rr(g, fx, fy, fw, fh, 18); g.fill();
  g.save(); rr(g, fx, fy, fw, fh, 18); g.clip();
  for (let i = 0; i < 12; i++) {
    let x = fx + Math.random() * fw, y = fy + Math.random() * fh;
    g.strokeStyle = `rgba(${i % 3 ? '255,240,210' : '233,196,106'},${0.03 + Math.random() * 0.04})`; g.lineWidth = 0.5 + Math.random() * 1.4;
    g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 5; j++) { const nx = x + (Math.random() - 0.3) * fw * 0.5, ny = y + (Math.random() - 0.5) * fh * 0.3; g.quadraticCurveTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60, nx, ny); x = nx; y = ny; }
    g.stroke();
  }
  // feines Raster wie Intarsien
  g.strokeStyle = 'rgba(233,196,106,0.04)'; g.lineWidth = 1;
  for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(fx + fw * i / 8, fy); g.lineTo(fx + fw * i / 8, fy + fh); g.stroke(); }
  for (let i = 1; i < 11; i++) { g.beginPath(); g.moveTo(fx, fy + fh * i / 11); g.lineTo(fx + fw, fy + fh * i / 11); g.stroke(); }
  for (let i = 0; i < fw * fh / 80; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`; g.fillRect(fx + Math.random() * fw, fy + Math.random() * fh, 1, 1); }
  g.restore();
  // Goldrahmen
  const br = g.createLinearGradient(fx, fy, fx + fw, fy + fh);
  br.addColorStop(0, '#fff1c4'); br.addColorStop(0.3, '#c99a2e'); br.addColorStop(0.6, '#f0d27f'); br.addColorStop(1, '#8c6417');
  g.strokeStyle = br; g.lineWidth = 2; rr(g, fx, fy, fw, fh, 18); g.stroke();
  g.strokeStyle = 'rgba(233,196,106,0.25)'; g.lineWidth = 1; rr(g, fx + 6, fy + 6, fw - 12, fh - 12, 13); g.stroke();
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
window.addEventListener('resize', resize);
resize();

// ---------- Zustand ----------
let st = null;          // aktueller Run
let mode = 'free';
const fx = { parts: [], rings: [], floats: [], banner: null, flash: 0, flashCol: GOLD, shake: 0, slow: 0 };

function newRun(m) {
  mode = m;
  const seed = m === 'daily' ? daySeed(today()) : (Math.random() * 2 ** 32) >>> 0;
  st = {
    rng: makeRng(seed), step: 0, loop: 1, alive: true,
    px: 0.5, py: A * 0.78, tx: 0.5, ty: A * 0.78,
    rec: new Float32Array(LOOP_STEPS * 2), ghosts: [],
    coins: [], pocket: 0, pocketCoins: 0, banked: 0, nearCd: 0, streak: 0, bestBank: 0, nears: 0,
    loopBank: 0, quota: quotaFor(1), invul: 0, reason: '', perks: [],
    perk: { shield: 0, magnet: 0, vault: 1, speed: 1, coins: 0, greed: 0, calm: false },
  };
  for (let i = 0; i < COINS_ON_FIELD; i++) spawnCoin();
  banner('LOOP 1', `Bring ${quotaFor(1)} Gold in den Tresor`);
  playing = true;
  updateHud();
}

function spawnCoin() {
  for (let tries = 0; tries < 40; tries++) {
    const x = 0.08 + st.rng() * 0.84, y = 0.08 + st.rng() * (A - 0.16);
    if (Math.hypot(x - VAULT.x, y - VAULT.y) < VAULT.r * (st.perk ? st.perk.vault : 1) + 0.08) continue;
    if (Math.hypot(x - st.px, y - st.py) < 0.18) continue;
    if (st.coins.some(c => Math.hypot(c.x - x, c.y - y) < 0.12)) continue;
    st.coins.push({ x, y, born: 0, value: st.loop });
    return;
  }
}

// ---------- Eingabe ----------
let playing = false;
let drag = null;
canvas.addEventListener('pointerdown', e => { audioInit(); drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture?.(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!drag || !st) return;
  const dx = (e.clientX - drag.x) / V.s * 1.15, dy = (e.clientY - drag.y) / V.s * 1.15;
  drag = { x: e.clientX, y: e.clientY };
  st.tx = clamp(st.tx + dx, PR, 1 - PR); st.ty = clamp(st.ty + dy, PR, A - PR);
});
const endDrag = () => { drag = null; };
canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
const keys = new Set();
window.addEventListener('keydown', e => keys.add(e.key));
window.addEventListener('keyup', e => keys.delete(e.key));

// ---------- Simulation ----------
function stepSim() {
  const s = st;
  // Tastatur (Desktop)
  const kx = (keys.has('ArrowRight') || keys.has('d') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') ? 1 : 0);
  const ky = (keys.has('ArrowDown') || keys.has('s') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('w') ? 1 : 0);
  if (kx || ky) { s.tx = clamp(s.px + kx * 0.2, PR, 1 - PR); s.ty = clamp(s.py + ky * 0.2, PR, A - PR); }
  // Bewegung Richtung Ziel, begrenzt auf VMAX
  const dx = s.tx - s.px, dy = s.ty - s.py, d = Math.hypot(dx, dy), maxd = VMAX * s.perk.speed * DT;
  if (d > maxd) { s.px += dx / d * maxd; s.py += dy / d * maxd; } else { s.px = s.tx; s.py = s.ty; }
  s.rec[s.step * 2] = s.px; s.rec[s.step * 2 + 1] = s.py;

  // Echos prüfen
  let nearest = 9;
  s.invul = Math.max(0, s.invul - DT);
  s.safe = Math.hypot(VAULT.x - s.px, VAULT.y - s.py) < VAULT.r * s.perk.vault;
  if (s.step >= GRACE && !s.safe) {
    for (const g of s.ghosts) {
      const gx = g[s.step * 2], gy = g[s.step * 2 + 1];
      const dist = Math.hypot(gx - s.px, gy - s.py);
      if (dist < nearest) nearest = dist;
      if (dist < HIT && s.invul <= 0) {
        if (s.perk.shield > 0) {
          s.perk.shield--; s.invul = 1.2;
          sfx.stamp(); vib([40, 40, 40]); fx.flash = 0.4; fx.flashCol = PEARL;
          ring(s.px, s.py, PEARL, 0.18, 0.6, 4); float(s.px, s.py - 0.06, 'SCHILD!', PEARL, 22);
        } else { s.reason = 'echo'; die(); return; }
      }
    }
  }
  s.nearest = nearest;
  s.nearCd = Math.max(0, s.nearCd - DT);
  if (nearest < NEAR && s.nearCd <= 0) {
    s.nearCd = 0.7; s.nears++; s.streak++;
    const bonus = s.loop;
    s.pocket += bonus;
    fx.slow = 0.32; sfx.heartbeat(); vib(25);
    float(s.px, s.py - 0.06, `KNAPP! +${bonus}`, ROSE, 20);
    ring(s.px, s.py, ROSE, 0.09, 0.4);
  }

  // Münzen
  for (let i = s.coins.length - 1; i >= 0; i--) {
    const c = s.coins[i];
    c.born += DT;
    if (s.perk.magnet > 0) {
      const md = Math.hypot(s.px - c.x, s.py - c.y);
      if (md < s.perk.magnet && md > 0.001) { c.x += (s.px - c.x) / md * 0.9 * DT; c.y += (s.py - c.y) / md * 0.9 * DT; }
    }
    if (Math.hypot(c.x - s.px, c.y - s.py) < PR + COIN_R) {
      s.coins.splice(i, 1);
      s.pocket += c.value; s.pocketCoins++;
      sfx.coin(3); vib(12);
      burst(c.x, c.y, 14, GOLD, 0.35);
      float(c.x, c.y - 0.04, `+${c.value}`, GOLD, 18);
      spawnCoin();
    }
  }

  // Tresor: Tasche abliefern
  if (s.pocket > 0 && Math.hypot(VAULT.x - s.px, VAULT.y - s.py) < VAULT.r * s.perk.vault) bank();

  s.step++;
  if (s.step >= LOOP_STEPS) nextLoop();
}

function bank() {
  const s = st;
  const mult = 1 + (0.15 + s.perk.greed) * Math.max(0, s.pocketCoins - 1);
  const gain = Math.round(s.pocket * mult);
  s.banked += gain; s.loopBank += gain; s.bestBank = Math.max(s.bestBank, gain);
  if (s.loopBank >= s.quota && s.loopBank - gain < s.quota) { sfx.clear(); float(VAULT.x, VAULT.y + 0.14, 'QUOTE ERFÜLLT', [190, 220, 160], 20); }
  const big = gain >= 10 * s.loop;
  ring(VAULT.x, VAULT.y, GOLD, 0.35, 0.7, 4);
  burst(VAULT.x, VAULT.y, big ? 70 : 30, GOLD, big ? 0.7 : 0.45);
  float(VAULT.x, VAULT.y - 0.12, `+${num(gain)}${mult > 1 ? `  ×${mult.toFixed(2).replace(/0$/, '')}` : ''}`, GOLD, big ? 30 : 22);
  if (big) { sfx.mega(); fx.flash = 0.5; fx.shake = 8; vib([40, 30, 90]); } else { sfx.big(); vib([20, 20, 40]); }
  s.pocket = 0; s.pocketCoins = 0;
  updateHud(true);
}

function nextLoop() {
  const s = st;
  if (s.loopBank < s.quota) { s.reason = 'quota'; die(); return; }
  s.ghosts.push(s.rec);
  while (s.ghosts.length > ECHO_LIFE) s.ghosts.shift();
  s.rec = new Float32Array(LOOP_STEPS * 2);
  s.step = 0; s.loop++;
  for (const c of s.coins) c.value = s.loop; // Münzen werden mehr wert
  s.loopBank = 0;
  s.quota = Math.round(quotaFor(s.loop) * (s.perk.calm ? 0.7 : 1)); s.perk.calm = false;
  fx.flash = 0.55; fx.flashCol = PEARL;
  sfx.whooshUp(); vib([15, 30, 15]);
  playing = false; drag = null;
  showPerks();
}

function showPerks() {
  const pool = PERKS.filter(p => !(p.id === 'erase' && st.ghosts.length < 2));
  const pick = [];
  while (pick.length < 3 && pool.length) pick.push(pool.splice(Math.floor(st.rng() * pool.length), 1)[0]);
  open(`<div class="panel">
    <div class="tag">Loop ${st.loop - 1} geschafft</div>
    <h2>Wähle eine Fähigkeit</h2>
    <div class="perks">${pick.map((p, i) => `<button class="perk" data-i="${i}"><b>${p.name}</b><span>${p.desc}</span></button>`).join('')}</div>
    <p>Nächster Loop: <b>${st.quota}</b> Gold in den Tresor · ${st.ghosts.length} Echo${st.ghosts.length > 1 ? 's' : ''}</p>
  </div>`);
  sfx.sparkle();
  overlay.querySelectorAll('.perk').forEach(btn => btn.onclick = () => {
    const p = pick[Number(btn.dataset.i)];
    p.apply(st); st.perks.push(p.name);
    sfx.combo(); vib(20); close();
    banner(`LOOP ${st.loop}`, `Bring ${st.quota} Gold in den Tresor`);
    updateHud(); last = performance.now(); acc = 0; playing = true;
  });
}

async function die() {
  const s = st;
  s.alive = false; playing = false;
  sfx.boom(); sfx.fail(); vib([200, 60, 120]);
  fx.shake = 16; fx.flash = 0.7; fx.flashCol = RED;
  ring(s.px, s.py, RED, 0.3, 0.8, 5);
  burst(s.px, s.py, 50, ROSE, 0.6);
  if (s.reason === 'quota') float(VAULT.x, VAULT.y - 0.14, `QUOTE VERFEHLT ${s.loopBank}/${s.quota}`, RED, 22);
  if (s.pocket > 0) { burst(s.px, s.py, 25, GOLD, 0.5); float(s.px, s.py - 0.05, `−${s.pocket} verloren`, RED, 20); }
  s.lost = s.pocket; s.pocket = 0;
  updateHud();
  await wait(1400);
  showEnd();
}

// ---------- Effekte ----------
function burst(x, y, n, col, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
    fx.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.5 + Math.random() * 0.6, col, r: 0.006 + Math.random() * 0.01 });
  }
}
function ring(x, y, col, r1, life, w = 2.5) { fx.rings.push({ x, y, col, r1, life, t: 0, w }); }
function float(x, y, text, col, size) { fx.floats.push({ x, y, text, col, size, t: 0, life: 1.1 }); }
function banner(text, sub) { fx.banner = { text, sub, t: 0, life: 1.6 }; }
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }

// ---------- HUD ----------
function updateHud(bump) {
  if (!st) return;
  $('#banked').textContent = num(st.banked);
  $('#loop').textContent = st.loop;
  $('#pocket').textContent = st.loopBank >= st.quota ? `✓ ${num(st.loopBank)}` : `${num(st.loopBank)}/${num(st.quota)}`;
  $('#pocket').classList.toggle('done', st.loopBank >= st.quota);
  $('#pocket').classList.toggle('full', st.loopBank < st.quota && st.step > LOOP_STEPS * 0.7);
  if (bump) $('#banked').animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
}

// ---------- Zeichnen ----------
let time = 0;
function draw() {
  ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, V.w, V.h);
  ctx.save();
  if (fx.shake > 0) ctx.translate((Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake);
  ctx.drawImage(bg, 0, 0, V.w, V.h);
  if (!st) { ctx.restore(); return; }
  const s = st, S = V.s;

  // Tresor
  const vx = X(VAULT.x), vy = Y(VAULT.y), vr = VAULT.r * S * s.perk.vault;
  const loaded = s.pocket > 0;
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(GOLD, vx, vy, vr * (loaded ? 3.2 : 2.2), loaded ? 0.35 + 0.15 * Math.sin(time * 6) : 0.15);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.save(); ctx.translate(vx, vy); ctx.rotate(time * (loaded ? 1.2 : 0.25));
  ctx.strokeStyle = rgba(GOLD, 0.9); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, vr, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, l = i % 6 === 0 ? 0.22 : 0.1; ctx.beginPath(); ctx.moveTo(Math.cos(a) * vr, Math.sin(a) * vr); ctx.lineTo(Math.cos(a) * vr * (1 - l), Math.sin(a) * vr * (1 - l)); ctx.stroke(); }
  ctx.rotate(-time * (loaded ? 2.4 : 0.5));
  ctx.strokeStyle = rgba(GOLD, 0.5); ctx.beginPath(); ctx.arc(0, 0, vr * 0.68, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * vr * 0.6, Math.sin(a) * vr * 0.6); ctx.stroke(); }
  ctx.restore();
  ctx.fillStyle = rgba(GOLD, loaded ? 0.95 : 0.5); ctx.font = `400 ${Math.round(S * 0.032)}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(s.safe ? 'SICHER' : 'TRESOR', vx, vy + vr + S * 0.03);

  // Münzen
  for (const c of s.coins) {
    const pop = Math.min(1, c.born / 0.3), bob = Math.sin(time * 4 + c.x * 10) * 0.004;
    const r = COIN_R * S * (0.6 + 0.4 * pop) * (1 + 0.06 * Math.sin(time * 5 + c.y * 9));
    ctx.globalCompositeOperation = 'lighter'; drawGlow(GOLD, X(c.x), Y(c.y + bob), r * 2.6, 0.35); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (coinImg.complete) ctx.drawImage(coinImg, X(c.x) - r, Y(c.y + bob) - r, r * 2, r * 2);
    if (c.value > 1) { ctx.fillStyle = rgba(PEARL, 0.9); ctx.font = `600 ${Math.round(S * 0.022)}px -apple-system, sans-serif`; ctx.fillText(`×${c.value}`, X(c.x), Y(c.y) + r + S * 0.018); }
  }

  // Echos: Spur + Kopf
  const n = s.ghosts.length;
  s.ghosts.forEach((g, i) => {
    const age = n > 1 ? i / (n - 1) : 1;                 // 0 = ältestes, 1 = jüngstes
    const col = mix([150, 105, 60], ROSE, age);
    const fade = (s.step < GRACE ? s.step / GRACE : 1) * (n >= ECHO_LIFE && i === 0 ? 0.55 : 1);
    const st0 = Math.max(0, s.step - 26);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let k = st0 + 1; k <= s.step; k++) {
      const a = (k - st0) / 26;
      ctx.strokeStyle = rgba(col, 0.5 * a * fade); ctx.lineWidth = GR * S * 1.4 * a;
      ctx.beginPath(); ctx.moveTo(X(g[(k - 1) * 2]), Y(g[(k - 1) * 2 + 1])); ctx.lineTo(X(g[k * 2]), Y(g[k * 2 + 1])); ctx.stroke();
    }
    // Vorschau: wohin fährt das Echo als Nächstes?
    ctx.fillStyle = rgba(col, 1);
    for (let k = s.step + 4; k < Math.min(LOOP_STEPS, s.step + PREVIEW); k += 4) {
      const a = 1 - (k - s.step) / PREVIEW;
      ctx.globalAlpha = 0.55 * a * fade;
      ctx.beginPath(); ctx.arc(X(g[k * 2]), Y(g[k * 2 + 1]), GR * S * 0.28 * (0.5 + a), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const gx = X(g[s.step * 2]), gy = Y(g[s.step * 2 + 1]);
    ctx.globalCompositeOperation = 'lighter'; drawGlow(col, gx, gy, GR * S * 3, 0.55 * fade); ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.9 * fade;
    ctx.drawImage(pearl(col), gx - GR * S, gy - GR * S, GR * S * 2, GR * S * 2);
    ctx.globalAlpha = 1;
  });

  // Spieler
  if (s.alive) {
    const px = X(s.px), py = Y(s.py);
    const st0 = Math.max(0, s.step - 20);
    for (let k = st0 + 1; k < s.step; k++) {
      const a = (k - st0) / 20;
      ctx.strokeStyle = rgba(GOLD, 0.7 * a); ctx.lineWidth = PR * S * 1.5 * a;
      ctx.beginPath(); ctx.moveTo(X(s.rec[(k - 1) * 2]), Y(s.rec[(k - 1) * 2 + 1])); ctx.lineTo(X(s.rec[k * 2]), Y(s.rec[k * 2 + 1])); ctx.stroke();
    }
    const danger = clamp(1 - (s.nearest - HIT) / 0.12, 0, 1);
    if (danger > 0) { ctx.strokeStyle = rgba(RED, danger * 0.8); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, PR * S * (1.8 + danger), 0, Math.PI * 2); ctx.stroke(); }
    ctx.globalCompositeOperation = 'lighter'; drawGlow(GOLD, px, py, PR * S * 4.5, 0.8); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    if (s.perk.shield > 0 || s.invul > 0) { ctx.strokeStyle = rgba(PEARL, s.invul > 0 ? 0.4 + 0.4 * Math.sin(time * 30) : 0.6); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, PR * S * 1.7, 0, Math.PI * 2); ctx.stroke(); }
    if (s.perk.magnet > 0) { ctx.strokeStyle = rgba(GOLD, 0.12); ctx.setLineDash([3, 5]); ctx.beginPath(); ctx.arc(px, py, s.perk.magnet * S, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
    ctx.drawImage(pearl(PEARL), px - PR * S, py - PR * S, PR * S * 2, PR * S * 2);
    if (s.pocket > 0) {
      ctx.fillStyle = rgba(GOLD, 1); ctx.font = `400 ${Math.round(S * 0.03)}px ${SERIF}`;
      ctx.fillText(num(s.pocket), px, py - PR * S - S * 0.025);
    }
  }

  // Partikel, Ringe, Texte
  ctx.globalCompositeOperation = 'lighter';
  for (const p of fx.parts) drawGlow(p.col, X(p.x), Y(p.y), p.r * S * 2.5, 1 - p.t / p.life);
  for (const r of fx.rings) {
    const p = r.t / r.life;
    ctx.globalAlpha = (1 - p) ** 1.4; ctx.strokeStyle = rgba(r.col, 1); ctx.lineWidth = r.w * (1 - p) + 0.5;
    ctx.beginPath(); ctx.arc(X(r.x), Y(r.y), r.r1 * S * (1 - (1 - p) ** 3), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  for (const f of fx.floats) {
    const p = f.t / f.life;
    ctx.globalAlpha = p > 0.7 ? (1 - p) / 0.3 : 1;
    ctx.font = `400 ${f.size}px ${SERIF}`; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(5,4,3,0.85)';
    const y = Y(f.y) - p * 30;
    ctx.strokeText(f.text, X(f.x), y); ctx.fillStyle = rgba(f.col); ctx.fillText(f.text, X(f.x), y);
  }
  ctx.globalAlpha = 1;

  // Zeitlupe: Vignette
  if (fx.slow > 0) {
    const vg = ctx.createRadialGradient(V.w / 2, V.h / 2, V.w * 0.3, V.w / 2, V.h / 2, V.h * 0.7);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(60,10,10,${Math.min(0.5, fx.slow * 1.5)})`);
    ctx.fillStyle = vg; ctx.fillRect(0, 0, V.w, V.h);
  }
  ctx.restore();

  // Banner
  if (fx.banner) {
    const b = fx.banner, p = b.t / b.life;
    const a = p < 0.12 ? p / 0.12 : p > 0.75 ? (1 - p) / 0.25 : 1;
    const sc = 0.9 + 0.1 * Math.min(1, p / 0.12);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(V.w / 2, V.ay + V.s * A * 0.3); ctx.scale(sc, sc);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const gr = ctx.createLinearGradient(0, -30, 0, 30);
    gr.addColorStop(0, '#fff3cf'); gr.addColorStop(0.45, '#f0d27f'); gr.addColorStop(0.55, '#c99a2e'); gr.addColorStop(1, '#8c6417');
    ctx.font = `400 ${Math.round(V.s * 0.13)}px ${SERIF}`; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(5,4,3,0.8)';
    ctx.strokeText(b.text, 0, 0); ctx.fillStyle = gr; ctx.fillText(b.text, 0, 0);
    ctx.font = `500 ${Math.round(V.s * 0.033)}px -apple-system, sans-serif`; ctx.fillStyle = 'rgba(236,224,190,0.9)';
    ctx.fillText(b.sub, 0, V.s * 0.085);
    ctx.restore();
  }

  if (fx.flash > 0.01) { ctx.fillStyle = rgba(fx.flashCol, fx.flash * 0.5); ctx.fillRect(0, 0, V.w, V.h); }
}

// ---------- Loop ----------
let last = performance.now(), acc = 0, tickSec = -1;
function frame(now) {
  const real = Math.min(0.05, (now - last) / 1000); last = now;
  time += real;
  const scale = fx.slow > 0 ? 0.35 : 1;
  fx.slow = Math.max(0, fx.slow - real);
  if (st && st.alive && playing) {
    acc += real * scale;
    while (acc >= DT && st.alive && playing) { stepSim(); acc -= DT; }
    // Zeitbalken + Ticken in den letzten 2 Sekunden
    const p = st.step / LOOP_STEPS;
    $('#timerfill').style.width = (p * 100) + '%';
    $('#timer').classList.toggle('late', p > 0.8);
    const sec = Math.floor(st.step / 60);
    if (p > 0.8 && sec !== tickSec) { tickSec = sec; sfx.tick(); }
    if (Math.random() < 0.2) updateHud();
  }
  const fdt = real * (st && !st.alive ? 0.4 : scale);
  for (let i = fx.parts.length - 1; i >= 0; i--) { const q = fx.parts[i]; q.t += fdt; q.x += q.vx * fdt; q.y += q.vy * fdt; q.vx *= 1 - fdt * 2; q.vy *= 1 - fdt * 2; if (q.t > q.life) fx.parts.splice(i, 1); }
  for (let i = fx.rings.length - 1; i >= 0; i--) { fx.rings[i].t += fdt; if (fx.rings[i].t > fx.rings[i].life) fx.rings.splice(i, 1); }
  for (let i = fx.floats.length - 1; i >= 0; i--) { fx.floats[i].t += real; if (fx.floats[i].t > fx.floats[i].life) fx.floats.splice(i, 1); }
  if (fx.banner) { fx.banner.t += real; if (fx.banner.t > fx.banner.life) fx.banner = null; }
  fx.flash = Math.max(0, fx.flash - real * 2.5);
  fx.shake = Math.max(0, fx.shake - real * 30);
  draw();
  musicTick(st ? Math.min(100, st.ghosts.length * 8) : 0, st ? st.ghosts.length >= 8 : false, playing && !document.hidden);
  requestAnimationFrame(frame);
}

// ---------- Overlays ----------
const overlay = $('#overlay');
const open = html => { overlay.innerHTML = html; overlay.classList.remove('hidden'); };
const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };

function showStart() {
  const d = meta.daily[today()];
  open(`<div class="panel">
    <h1>ECHO</h1>
    <div class="tag">Berühre nie deine Vergangenheit</div>
    <div class="rules">
      <div><i class="me"></i>Ziehen, um dich zu bewegen</div>
      <div><i class="coin"></i>Sammle Goldmünzen in deine Tasche</div>
      <div><i class="vault"></i>Bring sie in den Tresor, erst dann gehören sie dir. Im Tresor bist du sicher</div>
      <div><i class="ghost"></i>Alle 10 Sekunden wird dein letzter Durchgang zum Echo. Berührung = Ende</div>
      <div><i class="quota"></i>Jeder Loop hat eine Quote. Nicht erreicht = Ende. Geschafft = neue Fähigkeit</div>
    </div>
    <button class="big" id="go">SPIELEN</button>
    <button class="ghostbtn" id="daily">DAILY ECHO${d ? ` · heute ${num(d)}` : ''}</button>
    <p>Rekord: <b>${num(meta.best)}</b> · bester Loop: <b>${meta.bestLoop}</b></p>
    <p class="fine">Prototyp · v2</p>
  </div>`);
  $('#go').onclick = () => { audioInit(); sfx.clear(); close(); newRun('free'); };
  $('#daily').onclick = () => { audioInit(); sfx.clear(); close(); newRun('daily'); };
}

function showEnd() {
  const s = st;
  meta.runs++;
  const newBest = s.banked > meta.best;
  if (newBest) meta.best = s.banked;
  meta.bestLoop = Math.max(meta.bestLoop, s.loop);
  if (mode === 'daily') meta.daily[today()] = Math.max(meta.daily[today()] || 0, s.banked);
  save();
  open(`<div class="panel">
    <h2 class="dead">${s.reason === 'quota' ? 'Quote verfehlt' : 'Vergangenheit berührt'}</h2>
    <p>Loop ${s.loop}${s.reason === 'quota' ? ` · ${s.loopBank} von ${s.quota} Gold` : ''}</p>${s.perks.length ? `<p class="fine">${s.perks.join(' · ')}</p>` : ''}
    <div class="score"><img src="icons/taler.svg" alt="">${num(s.banked)}</div>
    ${newBest ? '<p class="newbest">NEUER REKORD</p>' : `<p>Rekord: ${num(meta.best)}</p>`}
    ${s.lost ? `<p class="lost">${num(s.lost)} Gold in der Tasche verloren</p>` : ''}
    <div class="stats">
      <div><b>${s.nears}</b><span>Knapp vorbei</span></div>
      <div><b>${num(s.bestBank)}</b><span>Grösste Ablieferung</span></div>
    </div>
    <button class="big" id="again">NOCHMAL</button>
    <button class="ghostbtn" id="menu">MENÜ</button>
  </div>`);
  $('#again').onclick = () => { sfx.click(); close(); newRun(mode); };
  $('#menu').onclick = () => { sfx.click(); showStart(); };
  if (newBest) { sfx.sparkle(); }
}

document.addEventListener('visibilitychange', () => { last = performance.now(); });
showStart();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}
if (new URLSearchParams(location.search).has('debug')) {
  window.__echo = { get st() { return st; }, newRun, LOOP_STEPS, A, VAULT };
}
