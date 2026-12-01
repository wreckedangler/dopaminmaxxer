# ECHO

**Sammle Gold, bring es in den Tresor – und berühre nie deine Vergangenheit.**

Handy-Web-App (PWA), ohne Build-Schritt und ohne Abhängigkeiten.

## Regeln

- Ziehen bewegt deine Perle durch die Arena (Desktop: Pfeiltasten/WASD).
- Goldmünzen landen in deiner **Tasche**. Erst im **Tresor** in der Mitte sind sie gesichert – mit Bonus für volle Taschen (+15 % pro zusätzlicher Münze).
- Alle **10 Sekunden** springt die Zeit zurück: Dein letzter Durchgang läuft ab jetzt als **Echo** mit. Berührst du ein Echo, ist der Run vorbei und die Tasche verloren.
- Münzen sind in Loop *n* jeweils *n* wert. Knapp an einem Echo vorbei = Zeitlupe und Bonus.
- **Daily Echo:** gleiche Münzpositionen für alle an einem Tag.

## Dateien

- `js/echo.js` – Spiel (feste 60-Hz-Simulation, deterministisch, Aufzeichnung der Bewegungen)
- `js/audio.js` – synthetisierter Sound und Musik
- `icons/taler.svg` – Goldmünze

## Testen

```bash
python3 -m http.server 8000
```

`?debug` stellt `window.__echo` bereit.

Das frühere Spiel ORB VAULT liegt im Branch `orb-vault`.
