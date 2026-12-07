import { readFileSync } from "node:fs";
import path from "node:path";
import { CRYPTO_WASM_FILE, integrityTargets, listFiles, pushBundleFile, sriSha384 } from "./web-trust.mjs";

const root = path.resolve("dist");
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
  const workers = files.filter((file) => /^assets\/(cryptoWorker-[^/]+|e2ee-push-[0-9a-f]{10})\.js$/.test(file));
  if (!workers.some((file) => file.includes("/cryptoWorker-"))) problems.push("the crypto worker chunk is missing");
  for (const worker of workers) {
    if (!read(worker).toString("utf8").includes(integrity)) problems.push(`${worker} does not carry the integrity of ${wasm[0]}`);
  }
}

const pushBundles = files.filter((file) => /^assets\/e2ee-push-[0-9a-f]{10}\.js$/.test(file));
if (pushBundles.length !== 1) problems.push(`expected one push bundle in assets, found ${pushBundles.length}`);
else {
  const [bundle] = pushBundles;
  if (pushBundleFile(read(bundle)) !== bundle) problems.push(`${bundle} does not carry the hash of its content`);
  const imported = /importScripts\(\s*"([^"]+)"/.exec(read("sw.js").toString("utf8"))?.[1];
  if (imported !== `/${bundle}`) problems.push(`sw.js does not import /${bundle} first (found ${imported ?? "no script"})`);
}

if (problems.length) {
  console.error(`Integrity check failed:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`Integrity matches (${targets.length} links in index.html, ${wasm[0]}).`);
