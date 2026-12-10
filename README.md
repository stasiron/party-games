# Party Games

*[Polska wersja README](README.pl.md)*

A party web app with live rooms, player accounts and an offline mode on a Raspberry Pi (PartBox). Everyone joins a room from their own phone by code or QR code. The interface is available in English and Polish.

**[Live demo](https://party-games-3mbd.vercel.app/)**

## Games

Impostor, Mafia, Dark Stories, Never Have I Ever, Truth or Dare, Who Would Rather, Just One, Top Ten, Telepathy, Sing It, Jungle Speed and a "who's fastest" game (`kto-najpredzej`). Each game lives in its own folder in [`src/games/`](src/games).

## Tech stack

- React + Vite
- Firebase Realtime Database for live room state, Firebase Auth and Firestore for accounts and reconnecting
- PWA (manifest and service worker)
- Raspberry Pi build that runs fully offline: a Wi-Fi hotspot, the static app and a local database sync

## Quick start (development)

```bash
npm install
npm run dev
```

The app runs at `http://localhost:5173` by default.

## Build and lint

```bash
npm run build
npm run lint
```

Build for the Raspberry Pi (PartBox):

```bash
npm run build:pi
```

The PWA is **on** in `npm run build` and **off** in `build:pi` (`VITE_ENABLE_PWA=false`), because the Pi hotspot serves plain HTTP.

## Environment variables (Vite)

| Variable | Default | Description |
|---------|-----------|------|
| `VITE_ENABLE_PWA` | `true` (unset = on) | Manifest + service worker |
| `VITE_FIREBASE_*` | values in `client.ts` | Firebase configuration |

`.env.pi` sets `VITE_ENABLE_PWA=false` for the PartBox build.

## Firebase rules

```bash
firebase deploy --only database
firebase deploy --only firestore:rules
```

## Version

Source of truth: `version.json` (shown in the UI after building). Version history (in Polish): [`docs/HISTORIA-WERSJI.txt`](docs/HISTORIA-WERSJI.txt).

## Documentation

- Raspberry Pi deployment (in Polish): [`pi/README.md`](pi/README.md)
- Realtime Database rules: [`database.rules.json`](database.rules.json)

## License

© 2026 Stanislaw Zelasko. All rights reserved. The source code is public for viewing. Contact the author before reusing it.
