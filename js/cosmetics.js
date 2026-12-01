// Skins, Tische und Premium-Pass. Reine Optik: nichts davon verändert Chancen oder Gewinne.

// Stripe Payment Link für den Premium-Pass eintragen, z. B. 'https://buy.stripe.com/...'.
// Als Erfolgs-URL im Stripe-Dashboard: https://wreckedangler.github.io/dopaminmaxxer/?premium=ok
export const PREMIUM_URL = '';
export const PREMIUM_PRICE = 'CHF 4.90';

const C = {
  cyan: [62, 242, 255], mag: [255, 62, 207], gold: [255, 210, 62], white: [255, 255, 255],
  red: [255, 77, 94], green: [124, 255, 107], violet: [124, 92, 255], orange: [255, 140, 40],
  lime: [190, 255, 60], ice: [170, 220, 255],
};

// unlock: (meta) => boolean  ·  premium: nur mit Pass
export const ORB_SKINS = [
  { id: 'classic', name: 'Classic', core: C.white, glow: C.cyan, hint: 'Standard' },
  { id: 'ember', name: 'Glut', core: C.orange, glow: C.red, hint: 'Etage 3 erreichen', unlock: m => m.best >= 3 },
  { id: 'toxic', name: 'Gift', core: C.lime, glow: C.green, hint: '10 Runs spielen', unlock: m => m.runs >= 10 },
  { id: 'ice', name: 'Eis', core: C.ice, glow: C.cyan, hint: 'Einen 25x treffen', unlock: m => m.bestHit >= 20 },
  { id: 'gold', name: 'Gold', core: C.gold, glow: C.orange, hint: 'Den Vault knacken', unlock: m => m.wins >= 1 },
  { id: 'plasma', name: 'Plasma', core: C.mag, glow: C.violet, hint: 'Premium', premium: true },
  { id: 'rainbow', name: 'Regenbogen', core: 'rainbow', glow: 'rainbow', hint: 'Premium', premium: true },
  { id: 'void', name: 'Void', core: [40, 20, 60], glow: C.mag, hint: 'Premium', premium: true },
];

export const TABLES = [
  { id: 'neon', name: 'Neon', blobs: [C.mag, C.cyan, C.violet], peg: C.cyan, grid: C.mag, top: '#0d0719', mid: '#140a28', bottom: '#07030d', hint: 'Standard' },
  { id: 'deep', name: 'Tiefsee', blobs: [[20, 120, 200], [40, 220, 200], [20, 60, 140]], peg: [80, 230, 255], grid: [40, 160, 255], top: '#020a14', mid: '#04182a', bottom: '#01050a', hint: 'Etage 5 erreichen', unlock: m => m.best >= 5 },
  { id: 'matrix', name: 'Matrix', blobs: [[20, 200, 80], [60, 255, 120], [10, 80, 40]], peg: [90, 255, 140], grid: [40, 200, 90], top: '#010a04', mid: '#02140a', bottom: '#000502', hint: 'Premium', premium: true },
  { id: 'casino', name: 'Casino Royale', blobs: [[200, 30, 40], [255, 200, 60], [120, 10, 30]], peg: [255, 210, 100], grid: [255, 190, 60], top: '#140405', mid: '#22080a', bottom: '#0a0203', hint: 'Premium', premium: true },
  { id: 'vapor', name: 'Vaporwave', blobs: [[255, 110, 200], [120, 200, 255], [180, 100, 255]], peg: [255, 160, 230], grid: [120, 200, 255], top: '#1a0a2a', mid: '#2a1040', bottom: '#0a0414', hint: 'Premium', premium: true },
];

export function isUnlocked(item, meta) {
  if (item.premium) return !!meta.premium;
  return !item.unlock || item.unlock(meta);
}

export function initPremium(meta, saveMeta) {
  const p = new URLSearchParams(location.search);
  if (p.get('premium') === 'ok' && !meta.premium) {
    meta.premium = true; saveMeta();
    history.replaceState(null, '', location.pathname);
    return true;
  }
  return false;
}

export function currentSkin(meta) {
  const s = ORB_SKINS.find(x => x.id === meta.skin);
  return s && isUnlocked(s, meta) ? s : ORB_SKINS[0];
}
export function currentTable(meta) {
  const t = TABLES.find(x => x.id === meta.table);
  return t && isUnlocked(t, meta) ? t : TABLES[0];
}

// Farbe eines Skins zum Zeitpunkt t (Regenbogen dreht durch, in 24 Stufen für den Sprite-Cache)
export function skinColor(c, t) {
  if (c !== 'rainbow') return c;
  const h = (Math.floor((t * 90) / 15) * 15) % 360;
  const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}

// Welche Items wurden durch den letzten Run neu freigeschaltet?
export function newlyUnlocked(before, after) {
  return [...ORB_SKINS, ...TABLES].filter(i => !i.premium && i.unlock && !i.unlock(before) && i.unlock(after));
}

// ---- Zustupf: festes Angebot, 3 Startboni für freie Runs ----
// Stripe Payment Link eintragen; Erfolgs-URL: https://wreckedangler.github.io/dopaminmaxxer/?zustupf=ok
export const ZUSTUPF_URL = '';
export const ZUSTUPF_PRICE = 'CHF 5.00';
export const ZUSTUPF_BOOSTS = 3;
export const ZUSTUPF_START = 300; // Startgeld mit Bonus (statt 100)
export const ZUSTUPF_MONTHLY_LIMIT = 3;

const monthKey = () => new Date().toISOString().slice(0, 7);
export function zustupfThisMonth(meta) {
  return (meta.zustupfLog || []).filter(d => d.startsWith(monthKey())).length;
}
export function initZustupf(meta, saveMeta) {
  const p = new URLSearchParams(location.search);
  if (p.get('zustupf') !== 'ok') return false;
  meta.zustupfLog = meta.zustupfLog || [];
  meta.zustupfLog.push(new Date().toISOString());
  meta.boosts = (meta.boosts || 0) + ZUSTUPF_BOOSTS;
  saveMeta();
  history.replaceState(null, '', location.pathname);
  return true;
}
