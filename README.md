# ORB VAULT

Plinko-Slot-Roguelite fürs Handy. Wirf Orbs durchs Pegfeld, triff die 25x-Ränder, füll die Walzen und knack 8 Etagen bis zum Vault.

Nur Spielchips: kein Echtgeld, keine Käufe, nichts auszahlbar.

## Spielen

Web-App ohne Build-Schritt und ohne Abhängigkeiten. Läuft direkt von GitHub Pages oder jedem statischen Server:

```bash
python3 -m http.server 8000
# http://localhost:8000
```

Aufs Handy: Seite im Browser öffnen → iOS Safari „Teilen → Zum Home-Bildschirm“, Android Chrome „App installieren“. Dann läuft sie im Vollbild und offline.

## Modi

- **Wochenturnier**: Seed aus der Kalenderwoche, alle spielen denselben Zufall. Ergebnis landet in der Online-Rangliste (Supabase-Tabelle `orbvault_scores`, Wertung: Etagen, dann höchster Kontostand).
- **Freies Spiel**: zufälliger Seed, keine Rangliste.
- Nach Etage 8 (Vault) folgt der **Endlos-Modus**: Ziel ×3 pro Etage, alle Slots −20 % pro Etage.

Spielwährung sind ◈ Vault-Taler ohne Geldwert, nichts ist auszahlbar. Echte Franken erscheinen nur bei Käufen im Shop.

## Sammlung & Premium

- Orb-Skins und Tische in `js/cosmetics.js`; ein Teil wird durch Erfolge freigeschaltet, der Rest durch den Premium-Pass. Rein optisch.
- Premium-Kauf: In `js/cosmetics.js` `PREMIUM_URL` auf einen Stripe Payment Link setzen; als Erfolgs-URL `.../dopaminmaxxer/?premium=ok` hinterlegen.
- Achtung: Die Freischaltung per URL ist nicht fälschungssicher. Für echten Verkauf braucht es eine serverseitige Prüfung (Stripe-Webhook → Supabase).

## Tresor & Taler

- Jeder Spieler hat einen Tresor mit ◈ Vault-Talern (Start: 500). Freies Spiel: Einsatz wählen (50–5'000), am Tisch wird mit Chips (◎) gespielt.
- Nach jeder geschafften Etage: auszahlen (Einsatz × Leiter `CASHOUT_LADDER` in `js/logic.js`: 1.3 / 2.6 / 4.6 / 7.5 / 11.5 / 16 / 21 / 27, danach ×1.16 pro Etage) oder weiter. Scheitern = Einsatz weg.
- Ökonomie (`node sim/wallet.js`): Im Schnitt fliessen bei zufälliger Spielweise ~81 % zurück, unabhängig vom Ausstiegszeitpunkt.
- Gratis-Taler: Ist der Tresor unter ◈ 100, gibt es alle 3 Stunden ◈ 200.
- Wochenturnier läuft ohne Tresor mit festem Startkapital.

## Taler-Shop

- Pakete in `js/cosmetics.js` (`PACKS`): CHF 5 / 9 / 19 für ◈ 1'000 / 2'200 / 5'000.
- Pro Paket `url` auf einen Stripe Payment Link setzen, Erfolgs-URL `.../dopaminmaxxer/?zustupf=<id>` (z. B. `?zustupf=p9`).
- Spielerschutz: Monatslimit Standard CHF 30, selbst wählbar bis max. CHF 100 (Erhöhung nach 7 Tagen wirksam, Senkung sofort), Ausgaben-Übersicht, Selbstsperre (1 Woche / 1 Monat / dauerhaft), 18+-Bestätigung beim ersten Kauf. Keine Kaufangebote ausserhalb des Shops.
- Einschränkung: Tresor, Limit und Gutschrift laufen im Browser (localStorage). Für echten Betrieb gehören sie serverseitig hinter einen Stripe-Webhook (Supabase).

## Steuerung

- Auf dem Feld ziehen = zielen (Magnet-Upgrade verstärkt den Effekt)
- **Sicher**: 5 % der Chips · **Drop**: 10 % · **All-in**: 5 Orbs à 10 %
- Etagenziel innerhalb der Würfe erreichen, sonst ist der Run vorbei

## Mechaniken

- 9 Slots mit Binomialverteilung (8 Peg-Reihen), Basis-RTP 91.6 %
- Walzen: jeder bezahlte Orb füllt eine Walze, 3 gleiche lösen Kirschen-Payout, Overdrive, Splitter-Regen, Bonusrunde (klebende Multiplikatoren) oder das Jackpot-Rad aus
- Heat-Meter → Overdrive (Multiplikatoren ×2)
- Jackpot-Rad Mini/Minor/Major/Grand, Grand-Pool wächst mit jedem Einsatz
- 14 Upgrades im Shop zwischen den Etagen
- Wahrscheinlichkeiten offen einsehbar (i-Button), Rad-Felder proportional zur echten Chance

## Balancing

```bash
node sim/simulate.js 20000 mix   # Strategien: normal | safe | allin | mix
```

Stellschrauben in `js/logic.js`: `BASE_SLOTS`, `FLOOR_TARGETS`, `SYMBOLS` (Gewichte), Stickiness in `rollReel`, `UPGRADES`.

## Struktur

- `js/logic.js` – reine Spiellogik (auch vom Simulator genutzt)
- `js/game.js` – Canvas-Rendering, Animationen, Ablauf, Overlays
- `js/audio.js` – synthetisierter Sound + Musik (WebAudio), Haptik
- `sw.js`, `manifest.webmanifest` – PWA/Offline. Bei Releases `VERSION` in `sw.js` erhöhen.
- `?debug` in der URL stellt `window.__ov` zum Testen bereit

Haptik: Android über `navigator.vibrate`. iOS-Safari unterstützt keine Vibration aus Web-Apps; dafür bräuchte es einen nativen Wrapper (z. B. Capacitor).
