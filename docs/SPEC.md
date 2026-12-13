# Tambola (Housie) Host Console: Specification

A single-page, host-driven Tambola game. The host calls numbers on a big screen; players mark physical tickets. The host pauses to verify tickets and awards prizes. Everything runs in the browser, so it deploys as a **static site** on free hosting.

Use this document as the complete brief when asking Claude, ChatGPT or any coding assistant to rebuild, extend or fix the game.

## 1. Tech stack
- TypeScript (strict), Vite 5 (Node 18+ is needed to build; do not commit package-lock.json, it is git-ignored to avoid platform-specific native-binary errors), no runtime framework, plain CSS.
- No backend, no database. Settings persist in `localStorage`.
- Build: `npm run build` produces `dist/`. Vite `base: './'` so the same build works on GitHub Pages sub-paths and Cloudflare Pages root.

## 2. Screen layout
- Two columns: **board area = 80%** width (`4fr`), **control panel = 20%** (`1fr`), full viewport height.
- Board area: top status strip (current number as a large disc, previous 6 numbers, count of numbers called), below it a 10-column x 9-row grid with numbers 1-90 (row 1 = 1-10 ... row 9 = 81-90).
- Control panel (top to bottom): title, status line + 8-second countdown bar, **Auto Play**, **Play Next**, **Pause/Resume**, prizes (**Early Five, First Line, Second Line, Third Line, Full House**), then **Restart Game**, **Quit Game**, **Board Settings**.
- Under 760 px width the layout stacks vertically.

## 3. Number visuals ("engraved" style)
- Uncalled number: dim, debossed disc (inner shadow, light 1px text edge) on the board color.
- Called number: raised ivory/brass disc **circled** by a double ring, with dark text engraved via a light lower text-shadow and a dark upper one.
- The most recently called number pulses with a glow in the grid and also appears large in the status strip.

## 4. Game rules and behavior
Numbers 1-90 are shuffled once (Fisher-Yates) and drawn without repeats.

| Control | Behavior |
| --- | --- |
| **First visit** | With no saved game, show a welcome screen with **Play New Game** instead of starting directly. The game state is saved after the host starts. Quit Game and Board Settings are available from the welcome screen. |
| **Play Next** | Calls one number. Enabled only when game is active, **not paused, not in auto mode**. |
| **Auto Play** | Toggle. Turning it on calls a number immediately, then one every **8 seconds**. Turning it off returns to manual mode. |
| **Pause / Resume** | Enabled after the first number. Pause stops the countdown and all calls. Resume continues auto play if it was on; otherwise the host uses Play Next. The countdown resumes where it stopped. |
| **Prize buttons** | Enabled **only while paused** and once enough numbers are called (5 for Early Five and the lines, 15 for Full House). Each can be awarded once; awarded buttons show a tick and the count of numbers called at that time. A toast and a short, rising four-note fanfare (C, E, G, high C, then a held chord; about 1.2 seconds) confirm the award. |
| **Full House** | Asks for confirmation (prevents mis-clicks), then ends the game: success screen with confetti, "Full House! Congratulations to the winners!", list of prizes won, a glowing **Play New Game** button, and a four-second eight-note rising fanfare with a held chord and synthesized applause. |
| **End-screen controls** | On the Full House screen, Quit Game and Board Settings remain available. **Play New Game** starts a fresh game with a brief rising start cue. |
| **Restart / Quit** | Restart is enabled **only while paused**; Quit is enabled while ready, paused, or on a finished-game screen, but disabled during unpaused play. Both open a warning dialog. Restart (confirmed) clears numbers and prizes and starts a fresh game. Quit (confirmed) ends the game and shows "Game ended" with a large, bright, glowing **Play New Game** button. |
| 90th number called | The game stays active but paused, so the host can still award remaining prizes (e.g. Full House completed by the last number), Restart or Quit. Play Next, Auto Play and Pause are disabled. |
| **Reload / tab closed** | A started game is saved in `localStorage` (`tambola-game-v1`) after every action. On reopening it is restored **paused** with a notice; press Resume to continue. Corrupt saved data is ignored. |
| **Timing** | Auto play uses real elapsed time, so browser throttling in background tabs doesn't slow the game. A screen wake lock is requested while auto play runs (where supported). |

### State model (`src/game.ts`, pure logic, no DOM)
- `phase`: `ready` -> `playing` -> `over` | `quit`; `paused: boolean`; `auto: boolean`; `elapsed` (ms since last auto call); `called: number[]`; `awarded: {prizeId: calledCount}`.
- `tick(ms)` is called by the UI every 100 ms; it only advances when `auto && !paused && active`.

## 5. Board Settings
Dialog with color pickers for **board color**, **number color** (called discs), **button color**, a **Reset colors** button, and an "Announce numbers aloud" toggle (Web Speech API, e.g. "4, 2. 42"). Text colors are auto-chosen for contrast (luminance check). Saved in `localStorage` under `tambola-settings-v1`.

## 6. Project structure
```
tambola/
  index.html            page skeleton, dialogs
  src/main.ts           UI wiring, rendering, settings, dialogs, timer loop
  src/game.ts           pure game state machine
  src/style.css         layout, engraved discs, panel, overlay, dialogs
  vite.config.ts        base './'
  tsconfig.json         strict TS
  .github/workflows/deploy.yml   GitHub Pages deploy
  docs/SPEC.md          this file
  docs/screenshots/     screenshots below
```

## 7. Run locally
```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # outputs dist/
npm run preview    # serves dist/
```

## 8. Deploy for free

### Option A: GitHub Pages (public repo)
1. Create a public GitHub repo and push this project to the `main` branch.
2. Repo **Settings -> Pages -> Build and deployment -> Source: GitHub Actions**.
3. The included workflow runs on every push to `main` and publishes the site.
4. Live at `https://<username>.github.io/<repo>/` after about a minute (see the Actions tab for progress).

### Option B: Cloudflare Pages (works with private repos)
1. Sign up free at dash.cloudflare.com -> **Workers & Pages -> Create -> Pages -> Connect to Git**.
2. Authorize GitHub and select the repo.
3. Settings: Production branch `main`; Build command `npm run build`; Build output directory `dist`; environment variable `NODE_VERSION` = `20`.
4. **Save and Deploy**. Live at `https://<project>.pages.dev`; every push to `main` redeploys.
5. Cloudflare's dashboard may promote "Workers with static assets" instead of Pages. It is also free and uses the same build command and `dist` folder.

Free plan limits (Cloudflare Pages) at time of writing: 500 builds/month, 20,000 files per site, 25 MiB per file. This game is under 20 KB. Check provider pricing pages for changes.

## 9. Acceptance checklist
- [ ] Board is 80% width, panel 20%.
- [ ] Play Next calls one unique number; disabled in auto mode and while paused.
- [ ] Auto Play calls one number every 8 s; countdown bar visible.
- [ ] Pause halts calls; prizes, Restart and Quit become enabled; Resume restores auto/manual mode.
- [ ] Each prize can be awarded once; Full House asks for confirmation, then shows the congratulations screen.
- [ ] Reloading the page mid-game restores the game, paused.
- [ ] After the 90th number, Full House can still be awarded.
- [ ] Restart and Quit show a confirmation first; Quit shows the glowing Play New Game button.
- [ ] Color settings change board, numbers and buttons live and persist after reload.
- [ ] `npm run build` has no TypeScript errors.

## 10. Prompt to give an AI assistant
> Build the Tambola host console described in the attached SPEC.md using TypeScript, Vite and plain CSS (no framework, no backend). Keep game logic in a pure `Game` class in `src/game.ts` and the UI in `src/main.ts`. Follow the behavior table exactly, including: prizes/Restart/Quit enabled only while paused, an 8-second auto-play interval that survives pause/resume, confirmation dialogs for Restart and Quit, engraved circled called numbers, and customizable colors. Include the GitHub Pages workflow and deployment instructions. Provide the full code for every file.

## 11. Screenshots

| | |
| --- | --- |
| **Ready** ![Ready](screenshots/01-ready.png) | **Manual play** ![Manual](screenshots/02-manual-play.png) |
| **Auto play** (countdown bar) ![Auto](screenshots/03-auto-play.png) | **Paused**: prizes, Restart, Quit enabled ![Paused](screenshots/04-paused.png) |
| **Prize awarded** ![Prize](screenshots/05-prize-awarded.png) | **Board Settings** ![Settings](screenshots/06-settings.png) |
| **Custom colors** ![Custom](screenshots/07-custom-colors.png) | **Restart warning** ![Confirm](screenshots/08-confirm-restart.png) |
| **Full House confirmation** ![Confirm FH](screenshots/11-confirm-full-house.png) | **Full House** ![Full House](screenshots/09-full-house.png) |
| **Quit** ![Quit](screenshots/10-quit.png) | |
