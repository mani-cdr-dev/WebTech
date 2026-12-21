# webTcinema — Web Technologies Through Cinema (Build Specification)

See the Antigravity Build Prompt & Student Reference Pack used to build this project.
- Static multi-page Vite app (`base: './'`) deployed via `.github/workflows/deploy.yml`
- Authoritative reference data in `src/data/*.json`
- Sandboxed student code execution in `src/lib/sandbox.js` (`<iframe sandbox="allow-scripts">`, never `allow-same-origin`)
- Validators in `src/lib/htmlCheck.js` and `src/lib/jsCheck.js`
- Data integrity runner in `scripts/verify-data.mjs`
