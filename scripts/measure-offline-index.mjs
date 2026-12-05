import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "rolldown";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const count = Number(process.argv[2] ?? 50000);
const dir = mkdtempSync(path.join(tmpdir(), "offline-index-"));
const file = path.join(dir, "indexSize.mjs");

try {
  await build({
    input: path.join(root, "src/shared/offline/indexSize.ts"),
    platform: "node",
    resolve: { alias: { "@": path.join(root, "src") } },
    output: { file, format: "esm" },
    logLevel: "silent",
  });
  const { measureIndexSize, syntheticTexts } = await import(pathToFileURL(file).href);
  const texts = syntheticTexts(count);
  const started = Date.now();
  const prefixes = await measureIndexSize(texts, false);
  const withPieces = await measureIndexSize(texts, true);
  const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  const ratio = withPieces.indexBytes / prefixes.indexBytes;
  const totalRatio = (withPieces.indexBytes + withPieces.recordBytes) / (prefixes.indexBytes + prefixes.recordBytes);
  console.log(`messages: ${count} (English, German, Russian; ${texts.reduce((n, t) => n + t.length, 0) / count | 0} characters on average)`);
  console.log(`prefixes only:       ${prefixes.tokens} tokens, index ${mb(prefixes.indexBytes)}, records ${mb(prefixes.recordBytes)}`);
  console.log(`prefixes and pieces: ${withPieces.tokens} tokens, index ${mb(withPieces.indexBytes)}, records ${mb(withPieces.recordBytes)}`);
  console.log(`index size ratio: ${ratio.toFixed(2)} (pass mark S2: at most 2.00); with records: ${totalRatio.toFixed(2)}`);
  console.log(`result: ${ratio <= 2 ? "PASS, pieces cover every message" : "FAIL, pieces only for the newest 10,000 messages per chat"}`);
  console.log(`took ${Math.round((Date.now() - started) / 1000)} s`);
  process.exitCode = ratio <= 2 ? 0 : 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
