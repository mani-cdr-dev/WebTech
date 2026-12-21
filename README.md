# webTcinema — Web Technologies Through Cinema

A cinema-themed, static gamified practice website where students master HTML, CSS, Forms, and JavaScript.

## Features

- **Lobby (`index.html`)** — Now Showing poster cards driven by `src/modules/registry.js`, studio rank progression, film-strip progress, and Box Office awards.
- **HTML Scramble (`html-play.html`)** — 6 Scenes across Tag Scramble, Syntax Assembler, Pair-Up (tap & flip-card memory), Nest Check, Bug Reel, and the Final Cut Skeleton Boss.
- **CSS Scramble (`css-play.html`)** — 11 Scenes across Property Scramble, Declaration Builder (`CSS.supports()`), Value Matcher, Selector Decoder (`querySelectorAll`), Specificity Duel, and Layout Puzzle (`getComputedStyle` comparison).
- **Forms Match-the-Following (`forms.html`)** — 3-column hand-drawn SVG ink-line desk covering 14 form elements, 22 input types, and 29 attributes, with Director's Notes (`whyNot` rules) and live Code Take validation.
- **JS Scope Studio & Function Workshop (`javascript.html`)** — 35 runtime-verified Predict the Take challenges, Scope Map with live Scope Lens, 8 Type the Scope tasks, Loop Race (`var` vs `let`), Const Court, and 12 Function Workshop forms checked with Acorn AST + sandboxed iframe execution.
- **Reference Library (`reference.html`)** — Searchable, filterable reference with `#hash` deep links, print-friendly cheat-sheet view, and sandboxed Try It editors.

## Local Development

```bash
npm install
npm run verify-data
npm test
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

## Deploying to GitHub Pages

`vite.config.js` uses `base: './'` and `.github/workflows/deploy.yml` builds and deploys `dist/` via GitHub Actions:

1. Create the repository and push the project to the `main` branch (**commit `package-lock.json`** because the workflow uses `npm ci`).
2. Open the repository **Settings ▸ Pages ▸ Build and deployment** and set **Source** to **GitHub Actions**.
3. Push again (or run the workflow manually from the **Actions** tab with **Run workflow**). When the `deploy` job turns green, the site is live at `https://<username>.github.io/<repository>/`.
4. Because `base: './'` is used, relative links work for both project sites (`/<repository>/`) and user sites (`<username>.github.io`).
5. If a build fails, check the failed step in the Actions log — the most common causes are a missing `package-lock.json` or a failing `verify-data` assertion.
