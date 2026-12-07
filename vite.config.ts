import { defineConfig } from "vitest/config";
import { loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import path from "path";
import { readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";
import {
  addHtmlIntegrity, CRYPTO_WASM_FILE, importPushBundleFirst, PUSH_BUNDLE_GLOB, pushBundleFile, sriSha384,
} from "./scripts/web-trust.mjs";

const { version: packageVersion } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8")) as { version: string };

export const buildInfo = {
  version: process.env.npm_package_version ?? packageVersion,
  commit: (process.env.BUILD_COMMIT || process.env.GITHUB_SHA)?.slice(0, 7) ?? "dev",
};

export const buildInfoPlugin = (): Plugin => ({
  name: "build-info",
  configureServer(server) {
    server.middlewares.use("/version.json", (_req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-cache");
      res.end(JSON.stringify(buildInfo));
    });
  },
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify(buildInfo) });
  },
});

export const cryptoWasmDir = path.join(path.dirname(createRequire(import.meta.url).resolve("@matrix-org/matrix-sdk-crypto-wasm")), "pkg");
export const cryptoWasmIntegrity = sriSha384(readFileSync(path.join(cryptoWasmDir, CRYPTO_WASM_FILE)));

export const htmlIntegrityPlugin = (): Plugin => {
  let base = "/";
  return {
    name: "html-integrity",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      base = config.base;
    },
    writeBundle: {
      order: "pre",
      handler(options, bundle) {
        if (!options.dir || !bundle["index.html"]) return;
        const dir = options.dir;
        const htmlFile = path.join(dir, "index.html");
        const html = addHtmlIntegrity(readFileSync(htmlFile, "utf-8"), (url) => {
          if (!url.startsWith(base)) return null;
          const fileName = url.slice(base.length).split(/[?#]/)[0];
          return fileName in bundle ? readFileSync(path.join(dir, fileName)) : null;
        });
        writeFileSync(htmlFile, html);
      },
    },
  };
};

const PUSH_ENTRY = "e2ee-push.js";
const BROWSER_TARGET = ["chrome107", "edge107", "firefox104", "safari16"];
const CRYPTO_WASM_ASSET = /^assets\/matrix_sdk_crypto_wasm_bg-[\w-]+\.wasm$/;
const CRYPTO_WASM_DEFAULT_URL = 'new URL("./pkg/matrix_sdk_crypto_wasm_bg.wasm", import.meta.url)';

const withoutDefaultWasmUrl = (): Plugin => ({
  name: "crypto-wasm-without-default-url",
  enforce: "pre",
  transform(code, id) {
    if (!id.replaceAll("\\", "/").includes("/@matrix-org/matrix-sdk-crypto-wasm/index.mjs")) return null;
    if (!code.includes(CRYPTO_WASM_DEFAULT_URL)) this.error("the crypto package no longer has the default WASM URL this build removes");
    return code.replace(CRYPTO_WASM_DEFAULT_URL, "undefined");
  },
});

export interface PushScript {
  url?: string;
}

export const pushBundlePlugin = (pushScript: PushScript = {}): Plugin => {
  let base = "/";
  return {
    name: "e2ee-push-bundle",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    generateBundle: {
      order: "post",
      async handler(_options, bundle) {
        if (!bundle["index.html"]) return;
        const wasm = Object.keys(bundle).find((fileName) => CRYPTO_WASM_ASSET.test(fileName));
        if (!wasm) this.error("the crypto WASM is missing from the bundle, so the push bundle cannot load it");
        const { build } = await import("vite");
        const built = await build({
          configFile: false,
          logLevel: "warn",
          root: import.meta.dirname,
          define: {
            __CRYPTO_WASM_URL__: JSON.stringify(`${base}${wasm}`),
            __CRYPTO_WASM_INTEGRITY__: JSON.stringify(cryptoWasmIntegrity),
          },
          resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
          plugins: [withoutDefaultWasmUrl()],
          build: {
            write: false,
            copyPublicDir: false,
            target: BROWSER_TARGET,
            lib: {
              entry: path.resolve(import.meta.dirname, "src/features/e2ee/push/serviceWorkerEntry.ts"),
              formats: ["iife"],
              name: "messengerE2eePush",
              fileName: () => PUSH_ENTRY,
            },
          },
        });
        const outputs = (Array.isArray(built) ? built : [built]) as { output: { type: string; fileName: string; code?: string }[] }[];
        const chunk = outputs.flatMap((result) => result.output).find((file) => file.type === "chunk" && file.fileName === PUSH_ENTRY);
        if (!chunk?.code) this.error("the push bundle was not built");
        const fileName = pushBundleFile(chunk.code);
        this.emitFile({ type: "asset", fileName, source: chunk.code });
        pushScript.url = `${base}${fileName}`;
      },
    },
  };
};

const COMPRESSIBLE = /\.(js|mjs|css|html|json|svg|webmanifest|txt|wasm)$/;
const MIN_COMPRESS_BYTES = 1024;

export const precompressFiles = (dir: string, fileNames: readonly string[]) => {
  for (const fileName of fileNames) {
    if (!COMPRESSIBLE.test(fileName)) continue;
    const file = path.join(dir, fileName);
    const data = readFileSync(file);
    if (data.length < MIN_COMPRESS_BYTES) continue;
    writeFileSync(`${file}.br`, brotliCompressSync(data, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11, [zlibConstants.BROTLI_PARAM_SIZE_HINT]: data.length },
    }));
    writeFileSync(`${file}.gz`, gzipSync(data, { level: 9 }));
  }
};

export const precompressPlugin = (): Plugin => ({
  name: "precompress",
  apply: "build",
  enforce: "post",
  writeBundle(options, bundle) {
    if (options.dir) precompressFiles(options.dir, Object.keys(bundle));
  },
});

// The Capacitor build ("--mode mobile") is served from https://localhost / capacitor://localhost,
// so the API and WebSocket URLs must be absolute and point at the real backend.
const assertAbsoluteMobileUrls = (env: Record<string, string>) => {
  const errors: string[] = [];
  const baseUrl = (env.VITE_API_URL || env.VITE_BASE_URL)?.trim();
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    errors.push("VITE_API_URL must be an absolute http(s) URL (for example https://chat.example.com/api/v2)");
  }
  const wsUrl = env.VITE_WS_URL?.trim();
  if (wsUrl && !/^wss?:\/\//i.test(wsUrl)) {
    errors.push("VITE_WS_URL must be an absolute ws(s) URL when set (for example wss://chat.example.com/api)");
  }
  if (errors.length) {
    throw new Error(`Invalid mobile build configuration (see .env.mobile.example):\n- ${errors.join("\n- ")}`);
  }
};

// VITE_API_MOCK=true serves the API from the contract package with Prism, so UI work can start before an endpoint exists.
const MOCK_API_PORT = 4010;
const mockApiPlugin = (): Plugin => ({
  name: "mock-api",
  apply: "serve",
  configureServer(server) {
    const prism = spawn(
      process.execPath,
      [
        "node_modules/@stoplight/prism-cli/dist/index.js", "mock", "node_modules/@myronsi/messenger-api/dist/openapi.yaml",
        "-p", String(MOCK_API_PORT), "--cors",
      ],
      { stdio: "inherit" },
    );
    server.httpServer?.once("close", () => prism.kill());
    process.once("exit", () => prism.kill());
  },
});

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const isMobile = mode === "mobile";
  const pushScript: PushScript = {};
  const useMockApi = command === "serve" && loadEnv(mode, process.cwd(), "VITE_").VITE_API_MOCK === "true";
  if (isMobile && command === "build") {
    assertAbsoluteMobileUrls(loadEnv(mode, process.cwd(), "VITE_"));
  }

  return {
    build: {
      // Preserve Vite 7's browser targets instead of raising them implicitly with Vite 8.
      target: BROWSER_TARGET,
      rolldownOptions: {
        output: {
          entryFileNames: "assets/[name]-[hash:10].js",
          chunkFileNames: "assets/[name]-[hash:10].js",
        },
      },
    },
    server: {
      host: "::",
      port: 8080,
      watch: { ignored: ['**/playwright-report/**', '**/test-results/**'] },
    },
    define: {
      __APP_VERSION__: JSON.stringify(buildInfo.version),
      __APP_COMMIT__: JSON.stringify(buildInfo.commit),
      __CRYPTO_WASM_INTEGRITY__: JSON.stringify(cryptoWasmIntegrity),
      ...(useMockApi ? { 'import.meta.env.VITE_BASE_URL': JSON.stringify(`http://127.0.0.1:${MOCK_API_PORT}`) } : {}),
    },
    plugins: [
      react(),
      tailwindcss(),
      buildInfoPlugin(),
      htmlIntegrityPlugin(),
      ...(isMobile ? [] : [pushBundlePlugin(pushScript)]),
      ...(useMockApi ? [mockApiPlugin()] : []),
      ...(isMobile ? [] : [precompressPlugin()]),
      VitePWA({
        // The native shell already bundles the assets, a service worker would only serve stale builds there.
        disable: isMobile || Boolean(process.env.VITEST),
        registerType: "autoUpdate",
        injectRegister: false,
        integration: {
          beforeBuildServiceWorker: (options) => {
            options.workbox.importScripts = importPushBundleFirst(options.workbox.importScripts ?? [], pushScript.url);
          },
        },
        includeAssets: ["apple-touch-icon-180x180.png"],
        manifest: {
          id: "/",
          name: "Messenger",
          short_name: "Messenger",
          description: "Messenger",
          lang: "en",
          start_url: "/",
          scope: "/",
          display: "standalone",
          orientation: "portrait",
          background_color: "#ffffff",
          theme_color: "#ffffff",
          icons: [
            { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
            { src: "maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          importScripts: ['/notification-worker.js'],
          // Only the app shell is precached; API, WebSocket and media requests always go to the network.
          globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2,wasm}"],
          globIgnores: ["static/**", "favicon.ico", PUSH_BUNDLE_GLOB],
          manifestTransforms: [(entries) => ({ manifest: [...entries].sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0)) })],
          navigateFallback: "/index.html",
          navigateFallbackDenylist: [/^\/api(\/|$)/, /^\/static\//],
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
      }),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
        "@matrix-crypto-wasm": cryptoWasmDir,
      },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}", "scripts/e2ee-load/*.test.ts"],
    },
  };
});
