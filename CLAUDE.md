# Word Notebook (kelime-defteri)

## Before every merge: run the regression suite

`npm test` must pass before any change is merged. It runs every unit test and every app test (each app
test gets a fresh `wrangler dev` + the mock Anthropic server), about 75 s. The GitHub Action
"Regression tests" runs the same thing on every pull request; do not merge while it is red.

- A new feature or fix adds a test (or assertions to an existing one) and lists it in `test/run.mjs`.
- Never delete, skip or weaken an existing test to get green; fix the code, or ask Ali if the old
  behaviour is meant to change.
- Run a subset while working: `npm test -- tts e2e` (file names containing those words).
- Stop your own `npm run dev` first; the suite needs ports 8787 and 9797.
- Bump `VERSION` in `public/sw.js` and `APP_VERSION` in `public/index.html` together.
