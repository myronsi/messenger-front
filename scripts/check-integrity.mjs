import { readFileSync } from "node:fs";
import path from "node:path";
import { CRYPTO_WASM_FILE, integrityTargets, listFiles, sriSha384 } from "./web-trust.mjs";

const root = path.resolve(process.argv[2] ?? "dist");
const problems = [];
const files = listFiles(root);
const read = (file) => readFileSync(path.join(root, file));

const targets = integrityTargets(read("index.html").toString("utf8"));
if (!targets.some(({ tag }) => tag.startsWith("<script"))) problems.push("index.html has no module script");
for (const { url, integrity } of targets) {
  const file = url.replace(/^\//, "");
  if (!files.includes(file)) problems.push(`index.html links ${url}, which is not in the build`);
  else if (!integrity) problems.push(`index.html has no integrity for ${url}`);
  else if (integrity !== sriSha384(read(file))) problems.push(`index.html has a wrong integrity for ${url}`);
}

const wasmName = CRYPTO_WASM_FILE.replace(/\.wasm$/, "");
const wasm = files.filter((file) => file.startsWith(`assets/${wasmName}`) && file.endsWith(".wasm"));
if (wasm.length !== 1) problems.push(`expected one ${CRYPTO_WASM_FILE} in assets, found ${wasm.length}`);
else {
  const integrity = sriSha384(read(wasm[0]));
  const workers = files.filter((file) => /^assets\/cryptoWorker-[^/]+\.js$/.test(file));
  if (!workers.length) problems.push("the crypto worker chunk is missing");
  for (const worker of workers) {
    if (!read(worker).toString("utf8").includes(integrity)) problems.push(`${worker} does not carry the integrity of ${wasm[0]}`);
  }
}

if (problems.length) {
  console.error(`Integrity check failed:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`Integrity matches (${targets.length} links in index.html, ${wasm[0]}).`);
