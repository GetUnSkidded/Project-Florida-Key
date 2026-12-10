# Contributing to Florida Key Game

Thanks for helping fix up the island. The full rules live in
[AGENTS.md](AGENTS.md) — this is the short version.

## Before you start

- Read [ARCHITECTURE.md](ARCHITECTURE.md) first. It explains every module
  and why systems work the way they do. Then read only the files relevant
  to your change.
- One system per ES module under `js/core|systems|entities|ui|data`,
  files under 300 lines, no circular imports, no game logic in
  `index.html`. Update ARCHITECTURE.md when files change.

## Making a change

1. Branch from `main`, one fix/feature per PR.
2. Run locally: `python3 -m http.server 8000`, open
   `http://localhost:8000` (needs HTTP, not `file://`).
3. After changing anything in `js/`, rebuild the bundle and commit it:
   `bun build js/main.js --target browser --format iife --outfile assets/js/main.bundle.js`
4. Run the tests from the repo root — all suites plus the drive test
   (currently 8/9; the one failure is a known standing item):
   ```sh
   for f in tests/*.test.mjs tests/*.check.mjs; do node "$f" || echo "FAIL $f"; done
   node tests/driveTest.mjs
   ```
5. Add or extend a test for the behaviour you changed. Don't weaken
   existing regression tests to make a change pass.
6. Large assets ship in ≤8 MiB chunks and are Git LFS tracked — see
   AGENTS.md. Update `js/data/payloadManifest.js` if asset sizes change.

## Visual and audio changes

The game is ~185 MB, so headless screenshot tools time out on it — visual
verification means a real browser. For any visual change, include
before/after screenshots in your PR and say where/when in-game you looked
(location, time of day). For audio changes, say how you listened. Metrics
and unit tests are necessary but not sufficient evidence for how something
looks or sounds; flag anything you couldn't verify.

## Assets and licensing

The source code is licensed under the Apache License, Version 2.0 (see
[LICENSE](LICENSE) and [NOTICE](NOTICE)). By submitting a contribution,
you agree it is provided under those same Apache License 2.0 terms (per
section 5 of the licence); there is no CLA to sign. The Apache grant
covers code only, not bundled third-party assets.

Bundled third-party assets have mixed licences, and some owner-provided
packs have unconfirmed redistribution rights (see README). Don't reuse
bundled assets elsewhere, and don't add new third-party assets without
recording the source and licence in your PR and the in-game credits.

## PR description

State the root cause, the fix, test results (suite counts, drive test),
and what remains unverified. Small, well-evidenced PRs get merged fastest.
