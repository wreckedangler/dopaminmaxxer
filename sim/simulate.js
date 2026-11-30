// Balance-Simulator: node sim/simulate.js [runs] [strategie: normal|safe|allin|mix]
import {
  makeRng, newRunState, dropPath, effectiveAimStrength, landOrb, afterPaidDrop, triggerOverdrive,
  addReel, clearReels, checkFloor, nextFloor, shopOffer, stakeFor, spinJackpot, FLOORS, FLOOR_TARGETS, targetFor, rtp, BASE_SLOTS,
} from '../js/logic.js';

const RUNS = Number(process.argv[2] || 20000);
const STRAT = process.argv[3] || 'mix';
const rng = makeRng(12345);

function dropOrbs(s, n, stake, opts = {}) {
  let wins = 0;
  for (let i = 0; i < n; i++) {
    const aim = s.aimStrength > 0.05 ? (rng() < 0.5 ? -1 : 1) : rng() * 2 - 1;
    const { slot } = dropPath(rng, aim, effectiveAimStrength(s));
    const r = landOrb(s, slot, stake, opts);
    wins += r.win;
    if (r.heatFull) triggerOverdrive(s);
    if (!opts.free) resolveReel(s, stake);
    if (!opts.free && s.splitChance && rng() < s.splitChance) {
      const p2 = dropPath(rng, aim, effectiveAimStrength(s));
      landOrb(s, p2.slot, stake, { free: true });
    }
  }
  return wins;
}

const comboCount = {};
let jackpots = {};
function resolveReel(s, stake) {
  const res = addReel(s, rng);
  if (!res.full) return;
  clearReels(s);
  if (!res.combo) return;
  comboCount[res.combo] = (comboCount[res.combo] || 0) + 1;
  if (res.combo === 'cherry') s.bankroll += stake * s.cherryMult;
  if (res.combo === 'bell') triggerOverdrive(s);
  if (res.combo === 'orb') dropOrbs(s, 5, stake, { free: true });
  if (res.combo === 'vault') {
    const sticky = Array(9).fill(0);
    for (let i = 0; i < 6; i++) {
      const { slot } = dropPath(rng, 0, effectiveAimStrength(s));
      landOrb(s, slot, stake, { free: true, bonusSticky: sticky });
      sticky[slot] += 1;
    }
  }
  if (res.combo === 'diamond') {
    const j = spinJackpot(rng);
    jackpots[j.id] = (jackpots[j.id] || 0) + 1;
    s.bankroll += j.id === 'grand' ? 5000 : stake * j.mult;
  }
}

const reached = Array(40).fill(0);
let wonRuns = 0, totalDrops = 0;
for (let r = 0; r < RUNS; r++) {
  const s = newRunState();
  let done = false;
  while (!done) {
    const mode = STRAT === 'mix' ? (s.dropsLeft <= 2 && s.bankroll < 0.8 * targetFor(s.floor) ? 'allin' : 'normal') : STRAT;
    const stake = stakeFor(s, mode);
    const balls = mode === 'allin' ? 5 : 1;
    const od = s.overdrive > 0;
    s.bankroll -= stake * balls;
    s.dropsLeft--;
    dropOrbs(s, balls, stake);
    afterPaidDrop(s, od);
    const st = checkFloor(s);
    if (s.floor > 35) done = true;
    if (st === 'cleared') {
      reached[s.floor + 1]++;
      const offer = shopOffer(rng);
      const pick = offer[Math.floor(rng() * offer.length)];
      pick.apply(s); s.upgrades.push(pick.id);
      nextFloor(s);
    } else if (st === 'vault') {
      reached[s.floor + 1]++; wonRuns++;
      const offer = shopOffer(rng); offer[0].apply(s); nextFloor(s);
    }
    else if (st === 'failed' || st === 'broke') done = true;
  }
  totalDrops += s.stats.drops;
}

console.log(`Basis-RTP pro Orb: ${(rtp(BASE_SLOTS) * 100).toFixed(1)} %`);
console.log(`Runs: ${RUNS}, Strategie: ${STRAT}, Ø Würfe/Run: ${(totalDrops / RUNS).toFixed(1)}`);
for (let f = 1; f <= 14; f++) console.log(`Etage ${f} geschafft: ${((reached[f] / RUNS) * 100).toFixed(1)} %`);
console.log(`Vault geknackt: ${((wonRuns / RUNS) * 100).toFixed(2)} %`);
const fullSets = totalDrops / 3;
for (const [k, v] of Object.entries(comboCount)) console.log(`Combo ${k}: 1 : ${(fullSets / v).toFixed(0)} Walzensätze`);
console.log('Jackpots:', jackpots);
