# Build integrity: SRI and release hashes

The web app is the client that holds end-to-end encryption keys, so anyone should be able to check that the code we serve is the code in this repository. Three things make that possible.

What this does **not** do: whoever controls our web server could still ship other code. The hashes let anyone notice afterwards; they do not prevent it. The Android app (signed, from Play) is the stronger client once it exists.

## Subresource integrity (SRI)

- **Crypto WASM.** `vite.config.ts` computes the SHA-384 of `matrix_sdk_crypto_wasm_bg.wasm` from `@matrix-org/matrix-sdk-crypto-wasm` and defines it as `__CRYPTO_WASM_INTEGRITY__`. The crypto worker (`src/features/e2ee/worker/cryptoWorker.ts`) downloads the file, checks its SHA-384 (`src/features/e2ee/model/wasmIntegrity.ts`), wraps the bytes in a `Blob` of type `application/wasm` and passes its object URL to `initAsync`, then revokes the URL.
- **On a mismatch** the crypto runtime stops in the `integrity-failed` state: no retry and no fallback. The app shows "Encryption could not start safely. Reload the page." as a toast with a **Reload** button and in Settings → History protection. A network error is not a mismatch: the runtime retries as before.
- **Entry files.** After the build is written, the `html-integrity` plugin adds `integrity="sha384-…"` (and `crossorigin`) to the entry `<script type="module">`, the `modulepreload` links and the stylesheets in `index.html`. It runs before the precompression plugin and before the service worker is generated, so `index.html.br`, `index.html.gz` and the precache revision describe the final file. Lazy chunks are covered by the release hashes, not by SRI.
- **Not covered by SRI (L71).** The crypto worker script and the lazy chunks carry no `integrity`: browsers do not support it on `new Worker`, and `import()` of a chunk has no place for it. So whoever controls the web server could serve another worker script that skips the WASM check, and the app would not notice. Only `verify-build --live` detects that: it compares every served file, the worker and the chunks included, with the release's hashes file.
- **Check.** `npm run build` ends with `scripts/check-integrity.mjs`: every module script, preload and stylesheet in `index.html` must carry the right integrity, there must be exactly one crypto WASM, the crypto worker and the push bundle must carry its integrity, and there must be exactly one push bundle `assets/e2ee-push-<hash>.js`, named by the SHA-256 of its content and imported first by `sw.js`.
- **Push bundle.** The service worker's push crypto (`src/features/e2ee/push/serviceWorkerEntry.ts`) is built as `assets/e2ee-push-<hash>.js`. The generated `sw.js` imports it by that name, so the bytes it runs are fixed by `sw.js` itself, and both are in the release hashes. Browsers check no integrity on worker scripts, so the origin's `sw.js` stays the root of trust.

The CSP (`deploy/nginx/security-headers.conf`) already allows `wasm-unsafe-eval` and `blob:` in `connect-src`, which the object URL needs.

## Hashes file per release

The release workflow (`.github/workflows/release-please.yml`) writes `messenger-front-<tag>-hashes.txt` with `scripts/build-hashes.mjs` and attaches it to the GitHub release next to `messenger-front-<tag>-dist.tar.gz`. Production deploys exactly that tarball (`deploy.yml`).

```
messenger-front build hashes
tag: v0.6.43
commit: <full commit SHA>
node: v22.x.y
npm: 10.x.y
env: VITE_BASE_URL=https://…
env: VITE_CLIENT_API_VERSION=…
env: VITE_WS_URL=wss://…

<sha256>  apple-touch-icon-180x180.png
<sha256>  assets/index-….js
…

list-sha256: <SHA-256 over the file lines above>
```

- The header lists every `VITE_*` value the build saw (all public: they end up in the bundle anyway), the commit, and the Node and npm versions.
- The file lines are sorted by path and use the `sha256sum` format, so `sha256sum -c` works on them inside an unpacked `dist`.
- `list-sha256` lets a reader check that no line was dropped or changed.

## Rebuilding a release: `verify-build`

```
node scripts/verify-build.mjs v0.6.43
node scripts/verify-build.mjs v0.6.43 --live https://<web origin>
```

The script downloads the hashes file of the tag from the GitHub release (or reads `--hashes <file>`), clones the tag into a temporary folder, checks that the tag points at the commit in the file, runs `npm ci --legacy-peer-deps --ignore-scripts` and `npm run build` with exactly the header's `VITE_*` values and commit, and compares every file. With `--live` it also downloads each listed file from the origin (with `Accept-Encoding: identity`) and compares it. It exits with 0 when everything matches and with 1 and the list of differences otherwise (`missing`, `changed`, `extra`, `live …`).

Use the Node and npm versions from the header: the script warns when they differ.

- The clone uses `core.autocrlf=false`, so a Windows checkout has the repository's bytes (with CRLF line endings `boot.js`, `index.html` and the chunks come out different).
- The precompressed `.gz` and `.br` files can come out differently on another machine even with the same Node version: Node's zlib output can differ between operating systems and CPUs (v0.6.42 rebuilt on Windows gave 73 precompressed files with other bytes but the same contents). A rebuilt `.gz` or `.br` that unpacks to the listed file counts as a match (the script prints how many). With `--live`, every served `.gz` and `.br` must match the hashes file byte for byte and unpack to the listed file.

## After every release (L73)

Once the release is deployed, rebuild it and compare it with what production serves, with the Node and npm versions from the hashes file's header:

```
npm run verify-build -- vX.Y.Z --live https://messenger.viserix.com
```

Paste the whole output into the notes of that GitHub release, so anyone can see that the release was checked and what the check found. The release notes are public: the release owner decides about that edit.

## Reproducible builds

The build embeds only the version and the commit (`buildInfo` in `vite.config.ts`), so two builds of the same commit with the same values give the same bytes. The service worker's precache list is sorted by URL (`manifestTransforms` in `vite.config.ts`): Workbox otherwise lists the files in the order the file system returns them, which differs between Linux and Windows. The CI `bundle` job proves it on every pull request: it builds, copies the checkout to another folder, builds there again and fails if the two hash lists differ. That second build reuses the installed `node_modules`, so it proves the build, not the install; `verify-build` installs from scratch with `npm ci`, which is why it runs after every release.

## In the app

Settings → About shows the app version and the build commit in **Client**, and in **Build check** the SHA-256 of the entry script this page loads, with a link to the GitHub release that carries the hashes file. That hash should equal the `assets/index-….js` line of the hashes file. The app fetches the entry script a second time to hash it, so the value shows what the server serves now, not the bytes that ran (L72); a later version may add a "matches release" check. Only `verify-build --live` proves what was served.
