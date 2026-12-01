// Tresor-Ökonomie: Wie viel vom Einsatz kommt im Schnitt zurück? node sim/wallet.js
import {
  makeRng, newRunState, dropPath, effectiveAimStrength, landOrb, afterPaidDrop, triggerOverdrive,
  addReel, clearReels, checkFloor, nextFloor, shopOffer, stakeFor, spinJackpot, targetFor, cashoutMult,
} from '../js/logic.js';
const rng = makeRng(777);
function dropOrbs(s, n, stake, free = false) {
  for (let i = 0; i < n; i++) {
    const { slot } = dropPath(rng, rng() * 2 - 1, effectiveAimStrength(s));
    const r = landOrb(s, slot, stake, { free });
    if (r.heatFull) triggerOverdrive(s);
    if (!free) {
      const res = addReel(s, rng);
      if (res.full) {
        clearReels(s);
        if (res.combo === 'cherry') s.bankroll += stake * s.cherryMult;
        if (res.combo === 'bell') triggerOverdrive(s);
        if (res.combo === 'orb') dropOrbs(s, 5, stake, true);
        if (res.combo === 'vault') { for (let k = 0; k < 6; k++) { const p = dropPath(rng, 0, effectiveAimStrength(s)); landOrb(s, p.slot, stake, { free: true }); } }
        if (res.combo === 'diamond') { const j = spinJackpot(rng); s.bankroll += j.id === 'grand' ? 2500 : stake * j.mult; }
      }
    }
  }
}
function run(cashAfter) { // cashAfter: Etagen, nach denen ausgestiegen wird (Infinity = nie)
  const s = newRunState();
  for (;;) {
    const mode = s.dropsLeft <= 2 && s.bankroll < 0.8 * targetFor(s.floor) ? 'allin' : 'normal';
    const stake = stakeFor(s, mode), balls = mode === 'allin' ? 5 : 1;
    const od = s.overdrive > 0;
    s.bankroll -= stake * balls; s.dropsLeft--;
    dropOrbs(s, balls, stake); afterPaidDrop(s, od);
    const st = checkFloor(s);
    if (st === 'cleared' || st === 'vault') {
      const o = shopOffer(rng); o[Math.floor(rng() * 3)].apply(s); nextFloor(s);
      if (s.floor >= cashAfter || s.floor > 30) return cashoutMult(s.floor) * 100;
    } else if (st === 'failed' || st === 'broke') return 0;
  }
}
for (const k of [1, 2, 3, 4, 5, 6, 8, 10, 14]) {
  let sum = 0, zero = 0; const N = 20000;
  for (let i = 0; i < N; i++) { const r = run(k); sum += r; if (r === 0) zero++; }
  console.log(`Aussteigen nach Etage ${k === Infinity ? 'nie' : k}: Ø Rückfluss ${(sum / N).toFixed(0)} % vom Einsatz · Totalverlust: ${(zero / N * 100).toFixed(0)} %`);
}
