import * as L from './logic.js';
import { audioInit, sfx, setMuted, isMuted, musicTick, vib } from './audio.js';

const $ = s => document.querySelector(s);
const canvas = $('#board');
const ctx = canvas.getContext('2d');
const rng = L.makeRng();
const wait = ms => new Promise(r => setTimeout(r, ms));
const fmt = n => Math.round(n).toLocaleString('de-CH');
const fmtMult = m => (m >= 10 ? Math.round(m) : Math.round(m * 10) / 10) + 'x';

// ---------- Meta (persistiert) ----------
const META_DEFAULT = { best: 0, runs: 0, wins: 0, grand: 2500, bestHit: 0, muted: false };
function loadMeta() {
  try { return { ...META_DEFAULT, ...JSON.parse(localStorage.getItem('orbvault') || '{}') }; } catch { return { ...META_DEFAULT }; }
}
function saveMeta() { try { localStorage.setItem('orbvault', JSON.stringify(meta)); } catch { /* ignore */ } }
const meta = loadMeta();
setMuted(meta.muted);

// ---------- Zustand ----------
let S = L.newRunState();
let playing = false;
let busy = false;
let aim = 0;
let shownBank = S.bankroll;
let sticky = null; // Bonusrunde: klebrige Multiplikatoren
const sessionStart = Date.now();
let pauseHintShown = false;

const balls = [];
const parts = [];
const floats = [];
const pegFlash = new Map();
let banner = null;
let flash = 0, shake = 0, zoom = 1, zoomX = 0, zoomY = 0;
let reelsV = [{}, {}, {}];
let wheel = null;
let lastT = performance.now();

// ---------- Geometrie ----------
const G = { w: 0, h: 0, dpr: 1, cx: 0, dx: 0, dy: 0, y0: 0, slotY: 0, slotH: 34, reelY: 0, reelS: 56 };
function resize() {
  const r = canvas.getBoundingClientRect();
  G.dpr = Math.min(window.devicePixelRatio || 1, 3);
  G.w = r.width; G.h = r.height;
  canvas.width = Math.round(r.width * G.dpr);
  canvas.height = Math.round(r.height * G.dpr);
  G.cx = G.w / 2;
  G.dx = Math.min((G.w - 12) / 9, 50);
  G.slotH = Math.max(32, Math.min(44, G.dx * 0.95));
  G.reelS = Math.max(44, Math.min(78, G.h * 0.12));
  G.y0 = 40;
  const avail = G.h - G.y0 - G.slotH - G.reelS - 44;
  G.dy = Math.max(18, Math.min(G.dx * 1.6, avail / (L.ROWS - 0.25)));
  const used = G.y0 + (L.ROWS - 0.25) * G.dy + G.slotH + 18 + G.reelS;
  G.y0 += Math.max(0, (G.h - used - 8) * 0.5);
  G.slotY = G.y0 + (L.ROWS - 1) * G.dy + G.dy * 0.75;
  G.reelY = G.slotY + G.slotH + 18;
}
window.addEventListener('resize', resize);
resize();

const pegX = (r, k) => G.cx + (k - 1 - r / 2) * G.dx;
const pegY = r => G.y0 + r * G.dy;
const slotX = k => G.cx + (k - 4) * G.dx;
const PEG_R = 3.5, BALL_R = 7;

// ---------- Eingabe: Zielen ----------
function setAimFromEvent(e) {
  const r = canvas.getBoundingClientRect();
  const x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
  aim = Math.max(-1, Math.min(1, (x - G.cx) / (G.dx * 3.5)));
}
canvas.addEventListener('pointerdown', e => { audioInit(); setAimFromEvent(e); });
canvas.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') setAimFromEvent(e); });

document.querySelectorAll('.stake').forEach(b => b.addEventListener('click', () => {
  audioInit();
  if (!playing || busy) return;
  doDrop(b.dataset.mode);
}));
$('#mute').addEventListener('click', () => {
  meta.muted = !isMuted(); setMuted(meta.muted); saveMeta(); updateHud();
});
$('#info').addEventListener('click', () => { audioInit(); showInfo(); });

// ---------- Effekte ----------
function burst(x, y, n, color, speed = 220, life = 0.9) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random());
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.6, t: 0, life: life * (0.6 + Math.random() * 0.6), color, r: 2 + Math.random() * 3 });
  }
}
function confetti(n) {
  const cols = ['#ffd23e', '#ff3ecf', '#3ef2ff', '#ffffff', '#7cff6b'];
  for (let i = 0; i < n; i++) {
    parts.push({ x: Math.random() * G.w, y: -10 - Math.random() * 100, vx: (Math.random() - 0.5) * 80, vy: 60 + Math.random() * 120, t: 0, life: 2.5 + Math.random(), color: cols[i % cols.length], r: 3 + Math.random() * 3, rect: true, rot: Math.random() * 6 });
  }
}
function floatText(x, y, text, color = '#fff', size = 18) { floats.push({ x, y, text, color, size, t: 0, life: 1.3 }); }
function showBanner(text, sub = '', color = '#ffd23e', life = 1.6) { banner = { text, sub, color, t: 0, life }; }
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._h); toast._h = setTimeout(() => t.classList.add('hidden'), ms);
}

// ---------- Orbs ----------
function launchBall({ stake, free = false, color = null }) {
  return new Promise(resolve => {
    const { steps, slot } = L.dropPath(rng, aim, L.effectiveAimStrength(S));
    const pts = [{ x: G.cx + aim * G.dx * 0.8, y: G.y0 - 30 }];
    let pos = 0;
    for (let r = 0; r < L.ROWS; r++) {
      pts.push({ x: G.cx + (pos - r / 2) * G.dx, y: pegY(r) - PEG_R - BALL_R + 1, r, k: pos + 1 });
      if (steps[r] > 0) pos++;
    }
    pts.push({ x: slotX(slot), y: G.slotY + G.slotH * 0.55, landing: true });
    const lastPos = pos - (steps[L.ROWS - 1] > 0 ? 1 : 0);
    const nearMiss = lastPos === 0 || lastPos === L.ROWS - 1;
    balls.push({ pts, seg: 0, t: 0, x: pts[0].x, y: pts[0].y, slot, stake, free, nearMiss, color, trail: [], resolve });
  });
}

function updateBalls(dt) {
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    const lastSeg = b.seg === b.pts.length - 2;
    const dur = b.seg === 0 ? 0.3 : lastSeg ? 0.24 : 0.19;
    const slowSeg = b.nearMiss && lastSeg;
    b.t += (dt * (slowSeg ? 0.3 : 1)) / dur;
    const a = b.pts[b.seg], c = b.pts[Math.min(b.seg + 1, b.pts.length - 1)];
    const t = Math.min(1, b.t);
    if (b.seg === 0) {
      b.x = a.x + (c.x - a.x) * t;
      b.y = a.y + (c.y - a.y) * t * t;
    } else {
      b.x = a.x + (c.x - a.x) * t;
      const hop = G.dy * 0.38;
      b.y = a.y + (c.y - a.y) * t * t - hop * Math.sin(Math.PI * t) * (1 - t * 0.3);
    }
    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > 10) b.trail.shift();
    if (slowSeg) { zoom += (1.35 - zoom) * Math.min(1, dt * 6); zoomX = b.x; zoomY = b.y; }
    if (b.t >= 1) {
      b.t = 0; b.seg++;
      const p = b.pts[b.seg];
      if (p.landing) { balls.splice(i, 1); onLand(b); continue; }
      if (p.r !== undefined) {
        pegFlash.set(p.r + ',' + p.k, 1);
        sfx.peg(p.r);
        if (b.nearMiss && p.r === L.ROWS - 1) { sfx.heartbeat(); vib([30, 80, 30]); }
      }
    }
  }
  if (!balls.some(b => b.nearMiss && b.seg === b.pts.length - 2)) zoom += (1 - zoom) * Math.min(1, dt * 5);
}

function onLand(b) {
  const res = L.landOrb(S, b.slot, b.stake, { free: b.free, bonusSticky: sticky });
  const x = slotX(b.slot), y = G.slotY;
  if (res.mega) {
    sfx.mega(); vib([60, 40, 60, 40, 200]); flash = 1; shake = 18; confetti(160);
    burst(x, y, 70, '#ffd23e', 380, 1.4);
    showBanner('MEGA WIN', `${fmtMult(res.mult)} · +${fmt(res.win)}`, '#ffd23e', 2.2);
    meta.bestHit = Math.max(meta.bestHit, res.mult);
  } else if (res.big) {
    sfx.big(); vib([40, 30, 80]); flash = 0.45; shake = 8;
    burst(x, y, 36, '#ff3ecf', 300);
    floatText(x, y - 20, `+${fmt(res.win)}`, '#ff3ecf', 26);
  } else if (res.mult >= 1) {
    sfx.coin(4); vib(15); burst(x, y, 12, '#3ef2ff', 160);
    floatText(x, y - 14, `+${fmt(res.win)}`, '#3ef2ff', 18);
  } else if (res.win > 0) {
    sfx.coin(1); vib(8); burst(x, y, 5, '#9a8cb8', 100);
    floatText(x, y - 12, `+${fmt(res.win)}`, '#9a8cb8', 14);
  } else {
    sfx.thud();
  }
  if (b.nearMiss && !res.mega) setTimeout(() => sfx.aww(), 120);
  if (res.heatFull) startOverdrive();
  pegFlash.set('slot' + b.slot, 1);
  b.resolve({ ...res, free: b.free, slot: b.slot });
}

function startOverdrive() {
  L.triggerOverdrive(S);
  sfx.overdrive(); vib([20, 20, 20, 20, 120]); flash = 0.6; shake = 10;
  showBanner('OVERDRIVE', `${S.overdrive} Würfe ×2`, '#ff3ecf');
}

// ---------- Walzen ----------
async function spinReel(idx, sym, ms, tension) {
  reelsV[idx] = { state: 'spin', sym, t: 0, tension };
  if (tension) { sfx.drumroll(ms); vib(Array(Math.floor(ms / 120)).fill(25)); }
  await wait(ms);
  reelsV[idx] = { state: 'stop', sym, t: 0, tension };
  sfx.reelStop(); vib(tension ? 50 : 12);
}

async function reelStep(stake) {
  const idx = S.reels.length;
  const tension = idx === 2 && S.reels[0] === S.reels[1];
  const res = L.addReel(S, rng);
  await spinReel(idx, res.symbol, tension ? 1900 : 380, tension);
  if (!res.full) return;
  if (res.combo) {
    await wait(200);
    reelsV.forEach(r => { r.win = true; });
    await runCombo(res.combo, stake);
  } else if (tension) {
    sfx.aww();
    floatText(G.cx, G.reelY - 6, 'SO KNAPP!', '#ff4d5e', 20);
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
    showBanner(`${sym.icon} ${sym.icon} ${sym.icon}`, `+${fmt(win)}`, '#ff4d5e', 1.4);
    sfx.coin(8); burst(G.cx, G.reelY, 30, '#ff4d5e', 260);
    await wait(900);
  } else if (combo === 'bell') {
    showBanner(`${sym.icon} ${sym.icon} ${sym.icon}`, 'HEAT VOLL', '#ffd23e', 1.2);
    await wait(700);
    startOverdrive();
    await wait(900);
  } else if (combo === 'orb') {
    showBanner('SPLITTER-REGEN', '5 Gratis-Orbs', '#3ef2ff', 1.4);
    await wait(800);
    const tasks = [];
    for (let i = 0; i < 5; i++) tasks.push(wait(i * 160).then(() => launchBall({ stake, free: true, color: '#3ef2ff' })));
    await Promise.all(tasks);
  } else if (combo === 'vault') {
    await bonusRound(stake);
  } else if (combo === 'diamond') {
    await jackpotWheel(stake);
  }
}

async function bonusRound(stake) {
  sticky = Array(9).fill(0);
  showBanner('BONUSRUNDE', '6 Free Drops · Treffer kleben', '#ffd23e', 2);
  sfx.clear(); flash = 0.5; confetti(60);
  await wait(1600);
  const before = S.bankroll;
  for (let i = 0; i < 6; i++) {
    floatText(G.cx, 24, `FREE DROP ${i + 1}/6`, '#ffd23e', 16);
    const r = await launchBall({ stake, free: true, color: '#ffd23e' });
    sticky[r.slot] += 1;
    floatText(slotX(r.slot), G.slotY - 26, '+1x KLEBT', '#ffd23e', 13);
    await wait(250);
  }
  const total = S.bankroll - before;
  showBanner('BONUS TOTAL', `+${fmt(total)}`, '#ffd23e', 2);
  if (total >= stake * 15) { sfx.mega(); confetti(100); } else sfx.big();
  await wait(1800);
  sticky = null;
}

// ---------- Jackpot-Rad ----------
function jackpotWheel(stake) {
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
    const start = 0;
    const want = (((-Math.PI / 2 - target - start) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    wheel = { segs, angle: start, from: start, to: start + Math.PI * 2 * 6 + want, t: 0, dur: 5.5, result, stake, resolve, lastTick: 0, done: false };
    showBanner('JACKPOT-RAD', '', '#ffd23e', 1.2);
    sfx.drumroll(5200);
  });
}

function updateWheel(dt) {
  if (!wheel) return;
  const w = wheel;
  if (!w.done) {
    w.t += dt / w.dur;
    const t = Math.min(1, w.t);
    const e = 1 - (1 - t) ** 4;
    w.angle = w.from + (w.to - w.from) * e;
    const tickIdx = Math.floor(w.angle / (Math.PI / 12));
    if (tickIdx !== w.lastTick) { w.lastTick = tickIdx; sfx.tick(); if (t > 0.6) vib(6); }
    if (t >= 1) {
      w.done = true;
      const j = w.result;
      let win = w.stake * j.mult;
      if (j.id === 'grand') { win = meta.grand; meta.grand = 2500; saveMeta(); }
      S.bankroll += win;
      S.stats.jackpots++;
      if (j.id === 'mini') { sfx.big(); flash = 0.5; } else { sfx.mega(); flash = 1; shake = 16; confetti(j.id === 'grand' ? 400 : 160); vib([80, 40, 80, 40, 300]); }
      showBanner(j.label + ' JACKPOT', `+${fmt(win)}`, '#ffd23e', 2.6);
      setTimeout(() => { const r = w.resolve; wheel = null; r(); }, 2600);
    }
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
  if (mode === 'allin') { shake = 6; showBanner('ALL-IN', `${n} × ${fmt(stake)}`, '#ff3ecf', 1); }
  updateHud();

  const tasks = [];
  for (let i = 0; i < n; i++) tasks.push(wait(i * 150).then(() => launchBall({ stake })));
  if (S.splitChance && rng() < S.splitChance) {
    tasks.push(wait(320).then(() => { floatText(G.cx, 30, 'SPLITTER!', '#3ef2ff', 16); return launchBall({ stake, free: true, color: '#3ef2ff' }); }));
  }
  const results = await Promise.all(tasks);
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
    sfx.clear(); confetti(120); flash = 0.5; vib([30, 30, 60]);
    showBanner(`ETAGE ${S.floor + 1} GESCHAFFT`, '', '#7cff6b', 1.6);
    await wait(1500);
    await showShop();
    L.nextFloor(S);
    meta.best = Math.max(meta.best, S.floor);
    saveMeta();
    if (S.floor === L.FLOORS - 1) { showBanner('THE VAULT', `Ziel ${fmt(L.floorTarget(S))}`, '#ffd23e', 2); sfx.heartbeat(); }
    else showBanner(`ETAGE ${S.floor + 1}`, `Ziel ${fmt(L.floorTarget(S))}`, '#3ef2ff', 1.4);
    return;
  }
  if (st === 'won') {
    meta.best = L.FLOORS; meta.wins++; saveMeta();
    showBanner('VAULT GEKNACKT', 'Bonus: Jackpot-Rad', '#ffd23e', 2);
    confetti(300); sfx.mega();
    await wait(2200);
    await jackpotWheel(L.stakeFor(S, 'normal'));
    showEnd(true);
    return;
  }
  // failed oder broke
  sfx.fail(); vib([200]); shake = 10;
  showBanner(st === 'broke' ? 'PLEITE' : 'ZIEL VERFEHLT', `${fmt(S.bankroll)} / ${fmt(L.floorTarget(S))}`, '#ff4d5e', 1.6);
  await wait(1500);
  showEnd(false);
}

// ---------- Overlays ----------
const overlay = $('#overlay');
function openOverlay(html) { overlay.innerHTML = html; overlay.classList.remove('hidden'); }
function closeOverlay() { overlay.classList.add('hidden'); overlay.innerHTML = ''; }

function showStart() {
  openOverlay(`<div class="panel">
    <h1>ORB VAULT</h1>
    <p>Wirf Orbs, triff die Ränder, knack 8 Etagen bis zum Vault.</p>
    <p>Ziehen auf dem Feld = zielen. Schaffst du ein Etagenziel nicht, ist der Run vorbei.</p>
    <div class="stats"><div><b>${meta.best}/${L.FLOORS}</b><span>Beste Etage</span></div><div><b>${meta.bestHit ? fmtMult(meta.bestHit) : '–'}</b><span>Bester Treffer</span></div></div>
    <button class="big" id="go">SPIELEN</button>
    <p style="font-size:12px;margin-top:14px">Nur Spielchips. Kein Echtgeld, nichts zu gewinnen ausser Ruhm.</p>
  </div>`);
  $('#go').onclick = () => { audioInit(); sfx.clear(); closeOverlay(); newRun(); };
}

function showShop() {
  return new Promise(resolve => {
    const offer = L.shopOffer(rng);
    openOverlay(`<div class="panel">
      <h2>UPGRADE WÄHLEN</h2>
      <p>Etage ${S.floor + 2}: Ziel ${fmt(L.FLOOR_TARGETS[S.floor + 1])}${S.interest ? ` · Zinsen +${Math.round(S.interest * 100)} %` : ''}</p>
      <div class="cards">${offer.map((u, i) => `<button class="card r${u.rarity}" data-i="${i}"><b>${u.name}</b><span>${u.desc}</span></button>`).join('')}</div>
    </div>`);
    overlay.querySelectorAll('.card').forEach(btn => btn.onclick = () => {
      const u = offer[Number(btn.dataset.i)];
      u.apply(S); S.upgrades.push(u.id);
      sfx.combo(); vib(20);
      closeOverlay(); resolve();
    });
  });
}

function showEnd(won) {
  playing = false; updateButtons();
  meta.runs++; saveMeta();
  openOverlay(`<div class="panel">
    <h2>${won ? 'VAULT GEKNACKT!' : `RUN VORBEI · ETAGE ${S.floor + 1}`}</h2>
    <p>${won ? 'Du hast alle 8 Etagen geschafft.' : `Dir fehlten ${fmt(Math.max(0, L.floorTarget(S) - S.bankroll))} Chips.`}</p>
    <div class="stats">
      <div><b>${fmt(S.bankroll)}</b><span>Chips</span></div>
      <div><b>${S.stats.bestHit ? fmtMult(S.stats.bestHit) : '–'}</b><span>Bester Treffer</span></div>
      <div><b>${S.stats.drops}</b><span>Würfe</span></div>
      <div><b>${meta.best}/${L.FLOORS}</b><span>Rekord-Etage</span></div>
    </div>
    <button class="big" id="again">NOCHMAL</button>
  </div>`);
  $('#again').onclick = () => { sfx.click(); closeOverlay(); newRun(); };
  if (!pauseHintShown && Date.now() - sessionStart > 30 * 60 * 1000) {
    pauseHintShown = true;
    setTimeout(() => toast('Du spielst seit 30 Minuten. Kurze Pause?', 4000), 600);
  }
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
    <button class="ghost" id="close">Schliessen</button>
  </div>`);
  $('#close').onclick = () => closeOverlay();
}

function newRun() {
  S = L.newRunState();
  shownBank = S.bankroll;
  reelsV = [{}, {}, {}];
  sticky = null;
  playing = true; busy = false;
  showBanner('ETAGE 1', `Ziel ${fmt(L.floorTarget(S))} in ${S.dropsLeft} Würfen`, '#3ef2ff', 1.6);
  updateHud(); updateButtons();
}

// ---------- HUD ----------
function updateButtons() {
  const dis = !playing || busy;
  document.querySelectorAll('.stake').forEach(b => { b.disabled = dis; });
  const s = L.stakeFor(S, 'safe'), n = L.stakeFor(S, 'normal');
  $('#st-safe').textContent = fmt(s);
  $('#st-normal').textContent = fmt(n);
  $('#st-allin').textContent = `5×${fmt(n)}`;
}
function updateHud() {
  $('#floor').textContent = S.floor === L.FLOORS - 1 ? 'THE VAULT' : `ETAGE ${S.floor + 1}/${L.FLOORS}`;
  $('#grand').textContent = `GRAND ${fmt(meta.grand)}`;
  $('#target').textContent = `Ziel ${fmt(L.floorTarget(S))}`;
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
  updateButtons();
}

// ---------- Zeichnen ----------
function slotColor(m) {
  if (m >= 20) return '#ffd23e';
  if (m >= 4) return '#ff3ecf';
  if (m >= 1) return '#3ef2ff';
  return '#6b5d88';
}

function draw(dt) {
  const { w, h } = G;
  ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  if (zoom > 1.001) { ctx.translate(zoomX, zoomY); ctx.scale(zoom, zoom); ctx.translate(-zoomX, -zoomY); }

  // Hintergrund-Glow
  const od = S.overdrive > 0;
  const g = ctx.createRadialGradient(G.cx, G.slotY, 10, G.cx, G.slotY, h);
  g.addColorStop(0, od ? 'rgba(255,62,207,0.18)' : 'rgba(62,242,255,0.07)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

  // Zielanzeige
  if (playing && !busy) {
    const ax = G.cx + aim * G.dx * 0.8;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(ax - 1, G.y0 - 30, 2, 18);
    ctx.beginPath(); ctx.arc(ax, G.y0 - 30, BALL_R, 0, Math.PI * 2);
    ctx.fillStyle = od ? '#ffd23e' : '#ffffff'; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0;
  }

  // Pegs
  for (let r = 0; r < L.ROWS; r++) {
    for (let k = 0; k < r + 3; k++) {
      const key = r + ',' + k;
      const f = pegFlash.get(key) || 0;
      ctx.beginPath(); ctx.arc(pegX(r, k), pegY(r), PEG_R + f * 3, 0, Math.PI * 2);
      ctx.fillStyle = f > 0 ? `rgba(255,255,255,${0.5 + f * 0.5})` : 'rgba(180,160,230,0.55)';
      if (f > 0) { ctx.shadowColor = od ? '#ff3ecf' : '#3ef2ff'; ctx.shadowBlur = 16 * f; }
      ctx.fill(); ctx.shadowBlur = 0;
    }
  }

  // Slots
  const sw = G.dx - 4;
  for (let k = 0; k < 9; k++) {
    const m = S.slots[k] + (sticky ? sticky[k] : 0);
    const shown = od ? m * 2 : m;
    const col = slotColor(m);
    const f = pegFlash.get('slot' + k) || 0;
    const x = slotX(k) - sw / 2, y = G.slotY + f * 4;
    ctx.fillStyle = col + (f > 0 ? 'ff' : '33');
    ctx.strokeStyle = col; ctx.lineWidth = 1.5;
    roundRect(x, y, sw, G.slotH, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = f > 0 ? '#0b0614' : col;
    ctx.font = `800 ${sw < 34 ? 10 : 12}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(fmtMult(shown), slotX(k), y + G.slotH / 2);
    if (sticky && sticky[k]) { ctx.fillStyle = '#ffd23e'; ctx.font = '700 9px system-ui'; ctx.fillText(`+${sticky[k]}`, slotX(k), y - 7); }
  }

  // Orbs
  for (const b of balls) {
    const col = b.color || (od ? '#ffd23e' : '#ffffff');
    b.trail.forEach((p, i) => {
      ctx.beginPath(); ctx.arc(p.x, p.y, BALL_R * (i / b.trail.length), 0, Math.PI * 2);
      ctx.fillStyle = col + '30'; ctx.fill();
    });
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 18; ctx.fill(); ctx.shadowBlur = 0;
  }

  // Walzen
  drawReels(dt);

  // Partikel
  for (const p of parts) {
    const a = 1 - p.t / p.life;
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = p.color;
    if (p.rect) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot + p.t * 6); ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;

  // Schwebetexte
  for (const f of floats) {
    const a = 1 - f.t / f.life;
    ctx.globalAlpha = Math.max(0, a);
    ctx.font = `900 ${f.size}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillStyle = f.color; ctx.shadowColor = f.color; ctx.shadowBlur = 10;
    ctx.fillText(f.text, f.x, f.y - f.t * 40);
    ctx.shadowBlur = 0;
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawWheel();
  drawBanner();

  if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${flash * 0.7})`; ctx.fillRect(0, 0, w, h); }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

const ICONS = L.SYMBOLS.map(s => s.icon);
function drawReels() {
  const s = G.reelS, gap = 10;
  const total = s * 3 + gap * 2;
  const x0 = G.cx - total / 2;
  const tension = reelsV[2].state === 'spin' && reelsV[2].tension;
  for (let i = 0; i < 3; i++) {
    const r = reelsV[i];
    const x = x0 + i * (s + gap), y = G.reelY;
    ctx.fillStyle = '#160d26';
    ctx.strokeStyle = r.win ? '#ffd23e' : tension && i === 2 ? `hsl(${(performance.now() / 4) % 360},100%,60%)` : '#3a2a5a';
    ctx.lineWidth = r.win || (tension && i === 2) ? 3 : 1.5;
    if (r.win || (tension && i === 2)) { ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 18; }
    roundRect(x, y, s, s, 12); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
    ctx.save(); roundRect(x, y, s, s, 12); ctx.clip();
    ctx.font = `${s * 0.55}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (r.state === 'spin') {
      const off = (performance.now() / (r.tension ? 55 : 35)) % 1;
      const base = Math.floor(performance.now() / (r.tension ? 55 : 35));
      for (let j = -1; j <= 1; j++) ctx.fillText(ICONS[(base + j + i * 2 + 100) % ICONS.length], x + s / 2, y + s / 2 + (j + off) * s * 0.8);
    } else if (r.state === 'stop') {
      const icon = L.SYMBOLS.find(z => z.id === r.sym).icon;
      ctx.fillText(icon, x + s / 2, y + s / 2 + 2);
    } else {
      ctx.fillStyle = '#3a2a5a'; ctx.font = `800 ${s * 0.35}px system-ui`; ctx.fillText('?', x + s / 2, y + s / 2);
    }
    ctx.restore();
  }
}

function drawBanner() {
  if (!banner) return;
  const b = banner;
  const p = b.t / b.life;
  const inS = Math.min(1, b.t / 0.18);
  const scale = 0.6 + 0.4 * (1 - (1 - inS) ** 3) + (inS >= 1 ? Math.sin(b.t * 10) * 0.02 : 0);
  const alpha = p > 0.8 ? (1 - p) / 0.2 : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(G.cx, G.h * 0.36); ctx.scale(scale, scale);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const size = Math.min(44, G.w / (b.text.length * 0.62));
  ctx.font = `900 ${size}px system-ui, sans-serif`;
  ctx.lineWidth = 6; ctx.strokeStyle = '#0b0614'; ctx.strokeText(b.text, 0, 0);
  ctx.fillStyle = b.color; ctx.shadowColor = b.color; ctx.shadowBlur = 24; ctx.fillText(b.text, 0, 0);
  if (b.sub) {
    ctx.shadowBlur = 0; ctx.font = '800 20px system-ui, sans-serif';
    ctx.strokeText(b.sub, 0, size * 0.85); ctx.fillStyle = '#fff'; ctx.fillText(b.sub, 0, size * 0.85);
  }
  ctx.restore();
}

function drawWheel() {
  if (!wheel) return;
  const R = Math.min(G.w, G.h) * 0.36;
  const cx = G.cx, cy = G.h * 0.5;
  ctx.fillStyle = 'rgba(6,3,12,0.82)'; ctx.fillRect(0, 0, G.w, G.h);
  const colors = { mini: '#3ef2ff', minor: '#7c5cff', major: '#ff3ecf', grand: '#ffd23e' };
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(wheel.angle);
  for (const s of wheel.segs) {
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, s.a0, s.a1); ctx.closePath();
    ctx.fillStyle = colors[s.id]; ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = '#0b0614'; ctx.lineWidth = 2; ctx.stroke();
    const mid = (s.a0 + s.a1) / 2;
    ctx.save(); ctx.rotate(mid);
    ctx.fillStyle = '#0b0614'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    if (s.a1 - s.a0 > 0.3) { ctx.font = '900 16px system-ui'; ctx.fillText(`${s.label} ${s.mult}x`, R - 12, 0); }
    else { ctx.fillStyle = colors[s.id]; ctx.font = '900 12px system-ui'; ctx.textAlign = 'left'; ctx.fillText('GRAND', R + 6, 0); }
    ctx.restore();
  }
  ctx.beginPath(); ctx.arc(0, 0, R * 0.16, 0, Math.PI * 2); ctx.fillStyle = '#0b0614'; ctx.fill();
  ctx.restore();
  // Zeiger oben
  ctx.beginPath(); ctx.moveTo(cx - 14, cy - R - 18); ctx.lineTo(cx + 14, cy - R - 18); ctx.lineTo(cx, cy - R + 8); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.shadowColor = '#fff'; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffd23e'; ctx.font = '800 13px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(`GRAND-POOL ${fmt(meta.grand)}`, cx, cy + R + 30);
}

// ---------- Loop ----------
function update(dt) {
  updateBalls(dt);
  updateWheel(dt);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.t += dt;
    p.vy += (p.rect ? 60 : 600) * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.t > p.life) parts.splice(i, 1);
  }
  for (let i = floats.length - 1; i >= 0; i--) { floats[i].t += dt; if (floats[i].t > floats[i].life) floats.splice(i, 1); }
  for (const [k, v] of pegFlash) { const nv = v - dt * 4; if (nv <= 0) pegFlash.delete(k); else pegFlash.set(k, nv); }
  if (banner) { banner.t += dt; if (banner.t > banner.life) banner = null; }
  flash = Math.max(0, flash - dt * 2.5);
  shake = Math.max(0, shake - dt * 30);

  // Zähler rollt hoch
  const diff = S.bankroll - shownBank;
  if (Math.abs(diff) > 0.5) {
    const step = diff * Math.min(1, dt * 4) + Math.sign(diff) * dt * 20;
    shownBank = Math.abs(step) > Math.abs(diff) ? S.bankroll : shownBank + step;
    if (diff > 0 && Math.random() < 0.5) sfx.tick();
  } else shownBank = S.bankroll;
  const bank = $('#bank');
  bank.textContent = fmt(shownBank);
  bank.classList.toggle('up', diff > 1);
}

let hudTimer = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  update(dt);
  draw(dt);
  hudTimer += dt;
  if (hudTimer > 0.15) { hudTimer = 0; updateHud(); }
  musicTick(S.heat, S.overdrive > 0, playing && !document.hidden);
  requestAnimationFrame(frame);
}

updateHud();
showStart();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Debug-Hooks nur mit ?debug in der URL (zum Testen von Combos, Rad, Shop)
if (new URLSearchParams(location.search).has('debug')) {
  window.__ov = { get S() { return S; }, runCombo, jackpotWheel, showShop, L };
}
