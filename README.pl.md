# Party Games

*[English version](README.md)*

**[Wersja demo](https://party-games-3mbd.vercel.app/)**

Imprezowa aplikacja webowa (React + Firebase RTDB) z dynamicznymi pokojami, kontami graczy i trybem offline na Raspberry Pi (PartBox).

## Szybki start (dev)

```bash
npm install
npm run dev
```

Aplikacja domyślnie: `http://localhost:5173`

## Build i lint

```bash
npm run build
npm run lint
```

Build pod Malinę (PartBox):

```bash
npm run build:pi
```

PWA (manifest + service worker) jest domyślnie **włączone** w `npm run build`, **wyłączone** w `build:pi` (`VITE_ENABLE_PWA=false`).

## Zmienne środowiskowe (Vite)

| Zmienna | Domyślnie | Opis |
|---------|-----------|------|
| `VITE_ENABLE_PWA` | `true` (brak = wł.) | Manifest + service worker |
| `VITE_FIREBASE_*` | wartości w `client.ts` | Konfiguracja Firebase |

Plik `.env.pi` ustawia `VITE_ENABLE_PWA=false` dla buildu PartBox.

## Firebase (reguły)

```bash
firebase deploy --only database
firebase deploy --only firestore:rules
```

## Wersja

Źródło prawdy: `version.json` (obecnie widoczna w UI po zbudowaniu). Historia wersji: [`docs/HISTORIA-WERSJI.txt`](docs/HISTORIA-WERSJI.txt).

## Dokumentacja

- Deploy Raspberry Pi: [`pi/README.md`](pi/README.md)
- RTDB rules: [`database.rules.json`](database.rules.json)

## Licencja

© 2026 Stanislaw Zelasko. Wszelkie prawa zastrzeżone. Kod jest publiczny do wglądu. Przed ponownym użyciem skontaktuj się z autorem.
