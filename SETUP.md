# Florida Key Game — desktop release setup (Electron + GitHub Actions)

This patch adds a "builder" to your GitHub repo: push a version tag, and
GitHub's computers build downloadable game installers for Windows, macOS and
Linux and attach them to a GitHub Release. Players just download and run —
no browser, no local server.

Why Electron: the game is a web game (Three.js, WebGPU/WebGL, live radio).
Electron wraps it in Chromium, which gives the best graphics/audio
compatibility. (Alternative considered: Tauri, which makes much smaller apps
but uses the OS web view — WebView2 on Windows — where WebGPU support is
riskier for this game. Not implemented here.)

The game fetches its asset chunks over HTTP, so simply opening
`index.html` from disk won't work. The Electron shell
(`electron/main.cjs`) runs a tiny local web server inside the app and
loads the game from `http://127.0.0.1:<port>/` — that's the whole trick.

## Files in this patch

Copy all of these into the root of your repo (same folder as `index.html`):

- `package.json` + `package-lock.json` — app definition + build config
- `electron/main.cjs` — the desktop app shell
- `.github/workflows/release.yml` — the GitHub builder
- `.gitignore` — updated (adds `node_modules/`, `dist/`, `release/`)
- `SETUP.md` — this file (optional to keep in the repo)

Nothing else in the game changes. The packaged app contains only
`index.html`, `assets/`, `LICENSE` and `NOTICE` — tests, docs, `js/`
source and the 46 MB `map-source.glb` are left out to keep it smaller.

## 1. Test it on your PC first

You need Node.js installed (https://nodejs.org, LTS version). In
PowerShell, inside your repo folder:

```powershell
npm install
npm start
```

The game should open in its own window. F11 toggles fullscreen.

Optional — build the Windows installer locally (slow, downloads Electron):

```powershell
npm run dist:win
```

Installers land in the `release\` folder. You don't need this if you let
GitHub build them (next step).

## 2. Commit and push

```powershell
git add package.json package-lock.json electron .github .gitignore SETUP.md
git commit -m "Add Electron desktop app + GitHub Actions release builder"
git push
```

## 3. Make a release (the magic step)

```powershell
git tag v0.1.0
git push origin v0.1.0
```

That tag triggers GitHub Actions: three builders (Windows, macOS, Linux)
each check out the repo **including the Git LFS assets**, build the
installer, and a final job publishes a GitHub Release with the installers
attached. Watch progress in the repo's **Actions** tab. It takes a while —
the game is ~185 MB.

Download your game from the repo's **Releases** page (right sidebar):

- Windows: `FloridaKeyGame-0.1.0-win-x64.exe` (installer) or the
  `...-portable` one (single exe, no install)
- macOS: `FloridaKeyGame-0.1.0-mac-x64.dmg` / `-arm64.dmg`
- Linux: `FloridaKeyGame-0.1.0-linux-x64.AppImage`

Want a test build without publishing a release? Actions tab →
"Build and Release" → **Run workflow**. The installers appear as
downloadable artifacts on that run instead.

## 4. Next version

Bump `"version"` in `package.json` (e.g. `0.2.0`), commit, push, then tag
`v0.2.0` and push the tag. The tag and the package.json version should
match.

## Good to know / caveats

- **Unsigned app warnings.** The installers are not code-signed (signing
  certificates cost money). Windows SmartScreen will say "Windows
  protected your PC" → click **More info → Run anyway**. macOS Gatekeeper
  may refuse the first open → **right-click the app → Open → Open**. This
  is normal for indie/open-source builds.
- **Size.** Expect installers around 250 MB+ (Electron runtime + ~185 MB
  of game assets). That's the trade-off for full-quality assets.
- **Git LFS bandwidth.** Every Actions build checks out ~229 MB of LFS
  assets, three times per release (once per OS). GitHub's free LFS quota
  is 1 GB storage / 1 GB bandwidth per month, so a few releases a month
  is fine; daily releases would burn through it. (Actions LFS checkout
  counts toward bandwidth.)
- **appId.** `package.json` uses `com.getunskidded.projectfloridakey`.
  You can change it to a domain you own, but do it before your first
  public release — changing it later makes Windows/macOS treat it as a
  different app.
- **Live radio** still needs internet, same as the web version.
