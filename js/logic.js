// ORB VAULT – reine Spiellogik (ohne DOM), wird vom Spiel und vom Simulator genutzt.

export const ROWS = 8; // 8 Peg-Reihen -> 9 Landeslots (Binomialverteilung)
export const BASE_SLOTS = [25, 4, 1.1, 0.4, 0.2, 0.4, 1.1, 4, 25];
export const START_BANKROLL = 100;
export const BASE_DROPS = 12;
export const FLOOR_TARGETS = [110, 250, 650, 1800, 5500, 18000, 60000, 200000];
export const ENDLESS_GROWTH = 3; // Zielwachstum pro Etage nach dem Vault
export const FLOORS = FLOOR_TARGETS.length;

export const STAKES = {
  safe: { label: 'Sicher', pct: 0.05, balls: 1 },
  normal: { label: 'Normal', pct: 0.10, balls: 1 },
  allin: { label: 'ALL-IN', pct: 0.10, balls: 5 },
};

export const SYMBOLS = [
  { id: 'cherry', icon: '🍒', w: 40, name: 'Kirsche' },
  { id: 'bell', icon: '🔔', w: 28, name: 'Glocke' },
  { id: 'orb', icon: '🔮', w: 16, name: 'Orb' },
  { id: 'vault', icon: '🏦', w: 10, name: 'Vault' },
  { id: 'diamond', icon: '💎', w: 6, name: 'Diamant' },
];

export const COMBO_TEXT = {
  cherry: 'Kirschen-Payout',
  bell: 'HEAT VOLL – OVERDRIVE!',
  orb: 'SPLITTER-REGEN: 5 Gratis-Orbs',
  vault: 'BONUSRUNDE: 6 Free Drops',
  diamond: 'JACKPOT-RAD!',
};

export const JACKPOTS = [
  { id: 'mini', label: 'MINI', mult: 20, p: 0.70 },
  { id: 'minor', label: 'MINOR', mult: 50, p: 0.22 },
  { id: 'major', label: 'MAJOR', mult: 200, p: 0.07 },
  { id: 'grand', label: 'GRAND', mult: 0, p: 0.01 },
];

// Kleiner, seedbarer Zufallsgenerator (mulberry32)
export function makeRng(seed = (Math.random() * 2 ** 32) >>> 0) {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return rng;
}

export function newRunState() {
  return {
    floor: 0,
    bankroll: START_BANKROLL,
    dropsLeft: BASE_DROPS,
    slots: BASE_SLOTS.slice(),
    dropsPerFloor: BASE_DROPS,
    aimStrength: 0.03,
    cherryMult: 3,
    heatMult: 1,
    overdriveLen: 4,
    splitChance: 0,
    interest: 0,
    reelBoost: 0,
    secondChance: 0,
    heat: 0,
    overdrive: 0,
    reels: [],
    dryStreak: 0,
    upgrades: [],
    stats: { drops: 0, bestHit: 0, combos: 0, jackpots: 0, peak: START_BANKROLL },
  };
}

// Pfad eines Orbs: pro Reihe links/rechts. aim in [-1, 1] verschiebt die Wahrscheinlichkeit.
export function dropPath(rng, aim, strength) {
  const pRight = Math.min(0.85, Math.max(0.15, 0.5 + aim * strength));
  const steps = [];
  let pos = 0;
  for (let r = 0; r < ROWS; r++) {
    const right = rng() < pRight;
    if (right) pos++;
    steps.push(right ? 1 : -1);
  }
  return { steps, slot: pos };
}

export function effectiveAimStrength(s) {
  // Unsichtbarer Pity-Timer: nach 15 Würfen ohne >= 4x wird der Rand wahrscheinlicher.
  return s.aimStrength + (s.dryStreak >= 15 ? 0.14 : 0);
}

function weighted(rng) {
  const total = SYMBOLS.reduce((a, b) => a + b.w, 0);
  let x = rng() * total;
  for (const sym of SYMBOLS) {
    if ((x -= sym.w) < 0) return sym.id;
  }
  return SYMBOLS[0].id;
}

// Walzen füllen sich nacheinander; Walze 2 und 3 "kleben" teilweise an der ersten.
export function rollReel(rng, reels, reelBoost) {
  if (reels.length === 1 && rng() < 0.25 + reelBoost) return reels[0];
  if (reels.length === 2 && reels[0] === reels[1] && rng() < 0.30 + reelBoost) return reels[0];
  return weighted(rng);
}

export function heatGain(mult, s) {
  if (mult >= 20) return 100;
  if (mult < 1) return 0;
  return Math.round((8 + mult * 6) * s.heatMult);
}

export function spinJackpot(rng) {
  let x = rng();
  for (const j of JACKPOTS) {
    if ((x -= j.p) < 0) return j;
  }
  return JACKPOTS[0];
}

export const UPGRADES = [
  { id: 'gold_edge', name: 'Goldrand', desc: 'Rand-Slots +15x', rarity: 2, apply: s => { s.slots[0] += 15; s.slots[8] += 15; } },
  { id: 'fat_middle', name: 'Fette Mitte', desc: 'Mitte 0.2x → +0.4x', rarity: 1, apply: s => { s.slots[4] += 0.4; } },
  { id: 'inner_boost', name: 'Innere Verstärker', desc: '0.4x-Slots +0.4x', rarity: 1, apply: s => { s.slots[3] += 0.4; s.slots[5] += 0.4; } },
  { id: 'outer_boost', name: 'Kupferkranz', desc: '1.1x-Slots +0.5x', rarity: 1, apply: s => { s.slots[2] += 0.5; s.slots[6] += 0.5; } },
  { id: 'four_boost', name: 'Silberkranz', desc: '4x-Slots +3x', rarity: 2, apply: s => { s.slots[1] += 3; s.slots[7] += 3; } },
  { id: 'extra_drops', name: 'Mehr Munition', desc: '+3 Würfe pro Etage', rarity: 1, apply: s => { s.dropsPerFloor += 3; s.dropsLeft += 3; } },
  { id: 'magnet', name: 'Magnet-Daumen', desc: 'Zielen wirkt viel stärker', rarity: 2, apply: s => { s.aimStrength += 0.07; } },
  { id: 'cherry_plus', name: 'Glückskirsche', desc: 'Kirschen-Combo zahlt doppelt', rarity: 1, apply: s => { s.cherryMult *= 2; } },
  { id: 'heat_plus', name: 'Brandbeschleuniger', desc: 'Heat steigt 60 % schneller', rarity: 1, apply: s => { s.heatMult *= 1.6; } },
  { id: 'overdrive_long', name: 'Nachbrenner', desc: 'Overdrive +3 Würfe', rarity: 1, apply: s => { s.overdriveLen += 3; } },
  { id: 'splitter', name: 'Splitter-Peg', desc: '+20 % Chance auf Gratis-Zweit-Orb', rarity: 2, apply: s => { s.splitChance += 0.2; } },
  { id: 'interest', name: 'Zinsen', desc: '+10 % Chips am Etagenende', rarity: 2, apply: s => { s.interest += 0.10; } },
  { id: 'lucky_reels', name: 'Gezinkte Walzen', desc: 'Walzen-Treffer viel häufiger', rarity: 2, apply: s => { s.reelBoost += 0.12; } },
  { id: 'second_chance', name: 'Zweite Chance', desc: 'Einmal: Etage verfehlt → 4 Extra-Würfe', rarity: 2, apply: s => { s.secondChance += 1; } },
];

export function shopOffer(rng, n = 3) {
  const pool = UPGRADES.slice();
  const out = [];
  while (out.length < n && pool.length) {
    const i = Math.floor(rng() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

export function stakeFor(s, mode) {
  return Math.max(1, Math.round(s.bankroll * STAKES[mode].pct));
}

// Erwartungswert eines Orbs ohne Overdrive (für Info-Anzeige / Simulator)
export function slotProbabilities(pRight = 0.5) {
  const out = [];
  const binom = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
  for (let k = 0; k <= ROWS; k++) out.push(binom(ROWS, k) * pRight ** k * (1 - pRight) ** (ROWS - k));
  return out;
}

export function rtp(slots, pRight = 0.5) {
  return slotProbabilities(pRight).reduce((a, p, i) => a + p * slots[i], 0);
}

// ---- Auflösung (gemeinsam für Spiel und Simulator) ----

// Ein Orb landet in Slot `slot`. Gibt Gewinn und Ereignisse zurück und aktualisiert den Zustand.
export function landOrb(s, slot, stake, opts = {}) {
  const bonusAdd = opts.bonusSticky ? opts.bonusSticky[slot] || 0 : 0;
  let mult = s.slots[slot] + bonusAdd;
  const overdrive = s.overdrive > 0 && !opts.free;
  if (overdrive || opts.forceDouble) mult *= 2;
  const win = Math.round(stake * mult);
  s.bankroll += win;
  s.stats.peak = Math.max(s.stats.peak, s.bankroll);
  s.stats.bestHit = Math.max(s.stats.bestHit, mult);
  const before = s.heat;
  if (s.overdrive <= 0) s.heat = Math.min(100, s.heat + heatGain(mult, s));
  const heatFull = before < 100 && s.heat >= 100;
  if (s.slots[slot] >= 4) s.dryStreak = 0;
  return { mult, win, heatFull, big: mult >= 4, mega: mult >= 20 };
}

// Nach einem bezahlten Wurf (nicht pro Orb) aufrufen
// odWasActive: war Overdrive schon zu Beginn des Wurfs aktiv? (Sonst kein Abzug.)
export function afterPaidDrop(s, odWasActive = true) {
  s.stats.drops++;
  s.dryStreak++;
  if (odWasActive && s.overdrive > 0) s.overdrive--;
}

export function triggerOverdrive(s) {
  s.heat = 0;
  s.overdrive = s.overdriveLen;
}

// Fügt ein Walzensymbol hinzu. Gibt {symbol, combo|null, nearMiss} zurück.
export function addReel(s, rng) {
  const sym = rollReel(rng, s.reels, s.reelBoost);
  s.reels.push(sym);
  if (s.reels.length < 3) return { symbol: sym, combo: null, full: false };
  const [a, b, c] = s.reels;
  const combo = a === b && b === c ? a : null;
  const nearMiss = !combo && (a === b || b === c || a === c);
  if (combo) s.stats.combos++;
  return { symbol: sym, combo, nearMiss, full: true };
}

export function clearReels(s) { s.reels = []; }

export function targetFor(floor) {
  if (floor < FLOOR_TARGETS.length) return FLOOR_TARGETS[floor];
  return Math.round(FLOOR_TARGETS[FLOOR_TARGETS.length - 1] * ENDLESS_GROWTH ** (floor - FLOOR_TARGETS.length + 1));
}
export function floorTarget(s) { return targetFor(s.floor); }
export const isEndless = s => s.floor >= FLOORS;

// Prüft Etagenende. Gibt 'continue' | 'cleared' | 'vault' | 'failed' | 'second' | 'broke' zurück.
// 'vault' = Etage 8 geschafft; danach geht es im Endlos-Modus weiter.
export function checkFloor(s) {
  if (s.bankroll >= floorTarget(s)) {
    return s.floor === FLOORS - 1 ? 'vault' : 'cleared';
  }
  if (s.bankroll < 1) return 'broke';
  if (s.dropsLeft > 0) return 'continue';
  if (s.secondChance > 0) { s.secondChance--; s.dropsLeft = 4; return 'second'; }
  return 'failed';
}

export const HOUSE_EDGE_STEP = 0.8; // Endlos-Modus: Slots pro Etage ×0.8

export function nextFloor(s) {
  s.bankroll = Math.round(s.bankroll * (1 + s.interest));
  if (s.floor + 1 >= FLOORS) s.slots = s.slots.map(v => Math.round(v * HOUSE_EDGE_STEP * 100) / 100);
  s.stats.peak = Math.max(s.stats.peak, s.bankroll);
  s.floor++;
  s.dropsLeft = s.dropsPerFloor;
}

// ---- Tresor / Auszahlungsleiter ----
// Auszahlung beim Aussteigen = Einsatz × Faktor je geschaffter Etage (unabhängig vom Chip-Stand).
export const CASHOUT_LADDER = [1.3, 2.6, 4.6, 7.5, 11.5, 16, 21, 27];
export const CASHOUT_ENDLESS_STEP = 1.16;
export function cashoutMult(floorsCleared) {
  if (floorsCleared <= 0) return 0;
  if (floorsCleared <= CASHOUT_LADDER.length) return CASHOUT_LADDER[floorsCleared - 1];
  return Math.round(CASHOUT_LADDER[CASHOUT_LADDER.length - 1] * CASHOUT_ENDLESS_STEP ** (floorsCleared - CASHOUT_LADDER.length) * 10) / 10;
}
