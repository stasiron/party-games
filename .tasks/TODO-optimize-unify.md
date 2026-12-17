# Task: Optymalizacja, usunięcie błędów, deduplikacja i ujednolicenie buildu
Status: PLANNED
Target Branch: refactor/optimize-unify

> Repo: `party-games` (submoduł). Wyjątek: Step 10 działa w repo nadrzędnym `Paty Games`.
> Baseline: commit `3a792ed` (WIP: Dublet, AdminDeckControlContext) na `refactor/optimize-unify`.

## 1. Cel i zakres
- Zero błędów i ostrzeżeń `eslint` (dziś 108 błędów, 36 ostrzeżeń → CI na `main` jest czerwone).
- Naprawić realne bugi znalezione przy analizie (niżej).
- Usunąć zduplikowane moduły (12 shimów re-export w `src/lib/`).
- Jedna wersja: `version.json` = `package.json`, skrypt sprawdzający w CI.
- Spójne skrypty root ↔ submoduł.
- Na koniec przegląd „co jest przekombinowane” (raport, bez zmian w kodzie).

Poza zakresem: dzielenie dużych plików (App.jsx 1229 linii, CmsApp, JustOne, TopTen), wspólny pipeline web/Pi — wrócą jako propozycje w raporcie ze Step 11.

## 2. Zasady dla wszystkich kroków
- **Bez zmiany zachowania.** Refaktor hooków nie może dodać subskrypcji RTDB ani częstszych zapisów (`.cursorrules`: minimalny koszt RTDB/Firestore).
- `react-hooks/exhaustive-deps`: dopisz zależność, jeśli to bezpieczne; jeśli dopisanie powoduje pętlę/ponowną subskrypcję — użyj ref albo `// eslint-disable-next-line react-hooks/exhaustive-deps -- <powód>`. Zawsze z powodem.
- `react-hooks/set-state-in-effect`: preferuj stan pochodny (obliczany w renderze), `key` na komponencie albo inicjalizację leniwą `useState(() => …)`. Nie przenoś logiki do nowych plików.
- `no-unused-vars`: usuń. Jeśli zmienna wygląda na niedokończoną funkcję (np. handler nigdzie niepodpięty) — opisz w commicie, nie podpinaj nowej logiki.
- Nie ruszaj plików spoza listy danego kroku.

## 3. Atomic Implementation Steps

- [ ] **Step 1:** Przywrócić właściwą talię „Kto najprędzej?”. W v1.9.8 (`25fe8b5`) plik został nadpisany treścią „Co wolisz?” (klucz `dilemmas` z parami a/b), a `getKtoNajpredzejCategories` oczekuje klucza `questions` — gra nie ma pytań. Odtworzyć plik z `git show 6a7c61b:src/data/games/kto-najpredzej.json` (kategorie `rozgrzewka`, `impreza`, `bez-hamulcow`, klucz `questions`). Jeśli `catalog.json` / `gameContentLoader.js` wymagają dodatkowych kategorii — nie dodawać, tylko zanotować w commicie. — `src/data/games/kto-najpredzej.json`
  *Agent:* claude-sonnet
  *Depends on:* none
  *Verify:* `node -e "const a=require('./src/data/games/kto-najpredzej.json'),b=require('./src/data/games/who-would-rather.json');if(!a.questions||a.dilemmas||JSON.stringify(a)===JSON.stringify(b))process.exit(1)" && npm run build`

- [ ] **Step 2:** Konfiguracja ESLint: (a) globale `node` dla `vite.config.js`, `eslint.config.js`, `scripts/**`, `pi/**/*.{js,cjs,mjs}` (usuwa `no-undef: process`); (b) `react-refresh/only-export-components` z `allowConstantExport: true` i `allowExportNames` dla hooków/stałych eksportowanych z `src/context/RoomContext.jsx`, `src/context/RoomPlayersContext.jsx`, `src/locales/LocaleContext.jsx`; wyłączenie reguły dla `src/main.jsx` (entry bez eksportów). Nie przenosić kodu między plikami. — `eslint.config.js`
  *Agent:* claude-sonnet
  *Depends on:* none
  *Verify:* `npx eslint vite.config.js src/main.jsx src/context src/locales/LocaleContext.jsx 2>&1 | grep -E "no-undef|only-export-components" ; test $? -eq 1`

- [x] **Step 3:** Powłoka aplikacji i lifecycle pokoju: naprawić 5× `react-hooks/immutability` w `useRoomLifecycle.js` (mutacja wartości z hooka/propsów — potencjalne realne bugi, opisać każdy w commicie), `react-hooks/purity` w `App.jsx:448`, 47× nieużywane zmienne w `App.jsx`, 17× `exhaustive-deps` w hookach. Szczególna ostrożność: subskrypcje RTDB, heartbeat, kick/leave, reconnect. — `src/app/App.jsx`, `src/app/RoomScreen.jsx`, `src/app/hooks/useRoomLifecycle.js`, `src/app/hooks/useAccountHandlers.js`, `src/app/hooks/useAdminCommands.js`, `src/app/hooks/useRoomContextValue.js`
  *Agent:* claude-opus-high
  *Depends on:* none
  *Verify:* `npx eslint src/app --max-warnings 0 && npm run build`

- [ ] **Step 4:** Gry (A): **bug** `Impostor.jsx:53` — `impostorFallback` niezdefiniowane (ReferenceError w runtime), `react-hooks/refs` w `JustOne.jsx`, `set-state-in-effect` w Impostor/Telepathy/TopTen, `exhaustive-deps` i nieużywane zmienne. — `src/games/impostor/Impostor.jsx`, `src/games/just-one/JustOne.jsx`, `src/games/mafia/Mafia.jsx`, `src/games/telepathy/Telepathy.jsx`, `src/games/top-ten/TopTen.jsx`
  *Agent:* gemini
  *Depends on:* none
  *Verify:* `npx eslint src/games/impostor src/games/just-one src/games/mafia src/games/telepathy src/games/top-ten --max-warnings 0 && npm run build`

- [ ] **Step 5:** Gry (B): 4× `set-state-in-effect` w `Dublet.jsx`, 1× w `SingIt.jsx`, nieużywane zmienne w TruthOrDare/engine/WhoWouldRather/DeckQuestionGame. — `src/games/dublet/Dublet.jsx`, `src/games/sing-it/SingIt.jsx`, `src/games/truth-or-dare/TruthOrDare.jsx`, `src/games/truth-or-dare/engine.js`, `src/games/who-would-rather/WhoWouldRather.jsx`, `src/games/_shared/DeckQuestionGame.jsx`
  *Agent:* gemini
  *Depends on:* none
  *Verify:* `npx eslint src/games/dublet src/games/sing-it src/games/truth-or-dare src/games/who-would-rather src/games/_shared --max-warnings 0 && npm run build`

- [ ] **Step 6:** Wspólne komponenty, CMS i hooki lib: `set-state-in-effect` (CmsApp ×3, PwaInstallPrompt, LocaleContext, useCategorySelection ×2, usePrivateGameState ×3), `preserve-manual-memoization` w GlobalAppBanner, `no-useless-assignment` + nieużywane w AdminDeckControlPanel, nieużywane w ComingSoonGame. — `src/cms/CmsApp.jsx`, `src/components/AdminDeckControlPanel.jsx`, `src/components/ComingSoonGame.jsx`, `src/components/GlobalAppBanner.jsx`, `src/components/PwaInstallPrompt.jsx`, `src/locales/LocaleContext.jsx`, `src/lib/useCategorySelection.js`, `src/lib/usePrivateGameState.js`
  *Agent:* gemini
  *Depends on:* 2
  *Verify:* `npx eslint src/cms src/components src/locales src/lib/useCategorySelection.js src/lib/usePrivateGameState.js --max-warnings 0 && npm run build`

- [ ] **Step 7:** Jedna wersja. Schemat: semver `MAJOR.MINOR.PATCH` (koniec z 4-członowym `1.9.12.6`). `version.json` zostaje źródłem prawdy (importują go App, ConnectionStatus i testy w root). Dodać `scripts/version.mjs`: `check` (exit 1, gdy `package.json.version !== version.json.version` lub nie-semver) i `set <x.y.z>` (zapisuje oba pliki). Skrypty npm: `version:check`, `version:set`. Ustawić oba pliki na **1.11.0** (do potwierdzenia przez człowieka przed mergem). Zaktualizować sekcję o wersji w `README.md`. — `scripts/version.mjs`, `package.json`, `version.json`, `README.md`
  *Agent:* claude-sonnet
  *Depends on:* 2
  *Verify:* `npm run version:check && npx eslint scripts/version.mjs && node scripts/version.mjs set 9.9.9 && npm run version:check && git checkout -- package.json version.json`

- [ ] **Step 8:** Usunąć 12 shimów re-export z `src/lib/` (`roomAccess`, `roomCleanup`, `roomIndex`, `roomPassword`, `roomPublicSync`, `useRoomSnapshot`, `useRoomGameState`, `useRoomSettings` → `src/lib/room/*`; `justOneState`, `telepathyState`, `topTenState` → `src/games/*/state.js`; `roomPrivateState` → `src/games/impostor/privateState.js`) i przepiąć ~49 importów na właściwe ścieżki. Sprawdzić też `tests/helpers` w root tylko do odczytu i zanotować w commicie, jeśli importują shimy. — `src/lib/*.js` (12 plików shim), importujące pliki w `src/**`
  *Agent:* claude-sonnet
  *Depends on:* 3, 4, 5, 6
  *Verify:* `! grep -lE "^export \* from '\.\.?/(room|games)/" src/lib/*.js && npm run lint && npm run build`

- [ ] **Step 9:** CI na zielono i szczelnie: w `.github/workflows/ci.yml` dodać `npm run version:check`, lint z `--max-warnings 0` (`npm run lint -- --max-warnings 0`). Uruchomić pełne `npm run lint && npm run build && npm run build:pi` i dopisać wynik do commita. — `.github/workflows/ci.yml`
  *Agent:* claude-sonnet
  *Depends on:* 7, 8
  *Verify:* `npm run version:check && npm run lint -- --max-warnings 0 && npm run build && npm run build:pi`

- [ ] **Step 10:** **Repo root `Paty Games`** (osobna gałąź od `main` w root): (a) `package.json` — skrypty `lint`, `build`, `build:pi`, `verify` (= version:check + lint + build) delegujące `--prefix party-games`, ujednolicić wcięcia (dziś mieszane taby/spacje); (b) testy: `import … assert { type: 'json' }` → `with { type: 'json' }` w `tests/lobby.spec.js`, `tests/pi-health.spec.js`, `tests/settings.spec.js` (Node 22+ nie wspiera `assert`); (c) `tests/helpers/room.js` importuje nieistniejący `party-games/src/data/gameContent.js` — przepiąć na istniejący loader/`catalog.json`; (d) zaktualizować wskaźnik submodułu po merge'u Step 9. Uwaga: root ma własne niezacommitowane zmiany (`.cursorrules`, `docs/GAME_UI_PATTERNS.md`) — commitować je osobno, przed tym krokiem. — `package.json`, `tests/*.spec.js`, `tests/helpers/room.js`, `party-games` (gitlink)
  *Agent:* claude-sonnet
  *Depends on:* 9
  *Verify:* `npm run verify && npx playwright test --list`

- [ ] **Step 11:** Przegląd „przekombinowania” (tylko raport, zero zmian w `src/`). Ocenić i uszeregować wg zysk/ryzyko: rozmiar i odpowiedzialności `App.jsx`, `CmsApp.jsx`, `JustOne.jsx`, `TopTen.jsx`, `useRoomLifecycle.js`; nakładające się hooki stanu (`useRoomGameState`, `useRtdbSync`, `usePrivateGameState`, `useRoomSnapshot`); `bugReport.js` + `bugReportDiagnostics.js` (~840 linii); `themeSurface.js` (462); jednorazowe skrypty w `scripts/` (`extract-room-lifecycle`, `patch-app-lifecycle`, `reorder-app-hooks`); 7 identycznych plików-zaślepek `comingSoon` w `src/data/games/`; dwujęzyczność treści gier (talie tylko PL?); rozmiar chunków (`firebase` 485 kB, `LocaleContext` 98 kB). Wynik: lista propozycji gotowa do zamiany na kolejny plan. — `.tasks/REVIEW-optimize-unify.md`
  *Agent:* claude-opus-high
  *Depends on:* 9
  *Verify:* `test -s .tasks/REVIEW-optimize-unify.md && git diff --quiet HEAD~1 -- src`

## Handoff
- **Stan:** PLANNED. Gałąź `refactor/optimize-unify` (submoduł) z baseline WIP `3a792ed`. Baseline: `npm run build` OK, `eslint` 108 błędów / 36 ostrzeżeń.
- **Równolegle od razu:** Step 1, 2, 3, 4, 5. Po Step 2: 6 i 7. Po 3–6: 8. Potem 9 → (10 ‖ 11).
- **Do decyzji człowieka:** numer wersji (proponuję 1.11.0, bo `main` miał już commit „v1.10.0”).
- **Ryzyka:**
  - Testy e2e (`tests/helpers/firebase.js`) działają na **produkcyjnej** bazie RTDB i `clearAllRooms()` kasuje wszystkie pokoje. Nie uruchamiać e2e jako weryfikacji kroków; docelowo przepiąć na emulator (propozycja w Step 11).
  - Step 3 dotyka lifecycle pokoju — po merge'u ręczny smoke test: utwórz pokój, dołącz z 2. urządzenia, kick, wyjście, reconnect.
