import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

export const CRYPTO_WASM_FILE = "matrix_sdk_crypto_wasm_bg.wasm";
export const HASHES_TITLE = "messenger-front build hashes";

export const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");

const COMPRESSED = /\.(gz|br)$/;

export const holdsOriginal = (file, data, files) => {
  if (!COMPRESSED.test(file)) return false;
  const original = files.find((entry) => entry.path === file.replace(COMPRESSED, ""));
  if (!original) return false;
  try {
    return sha256Hex(file.endsWith(".gz") ? gunzipSync(data) : brotliDecompressSync(data)) === original.sha256;
  } catch {
    return false;
  }
};

export const sriSha384 = (data) => `sha384-${createHash("sha384").update(data).digest("base64")}`;

export const PUSH_BUNDLE_GLOB = "assets/e2ee-push-*.js";

export const pushBundleFile = (code) => `assets/e2ee-push-${sha256Hex(code).slice(0, 10)}.js`;

export const importPushBundleFirst = (importScripts, url) => {
  if (!url) throw new Error("the push bundle was not built, so the service worker cannot import it");
  return [url, ...importScripts.filter((script) => script !== url)];
};

const TAG = /<(script|link)\b[^>]*>/gi;

const attribute = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i").exec(tag)?.[1] ?? null;

const integrityUrl = (tagName, tag) => {
  if (tagName === "script") return /\stype\s*=\s*"module"/i.test(tag) ? attribute(tag, "src") : null;
  const rel = attribute(tag, "rel");
  return rel === "modulepreload" || rel === "stylesheet" ? attribute(tag, "href") : null;
};

export const integrityTargets = (html) => [...html.matchAll(TAG)].flatMap(([tag, name]) => {
  const url = integrityUrl(name.toLowerCase(), tag);
  return url ? [{ tag, url, integrity: attribute(tag, "integrity") }] : [];
});

const tagEnd = (tag) => {
  let at = tag.length - 1;
  if (tag[at - 1] === "/") at -= 1;
  while (at > 0 && /\s/.test(tag[at - 1])) at -= 1;
  return at;
};

export const addHtmlIntegrity = (html, readAsset) => html.replace(TAG, (tag, name) => {
  const url = integrityUrl(name.toLowerCase(), tag);
  if (!url || attribute(tag, "integrity") !== null) return tag;
  const data = readAsset(url);
  if (!data) return tag;
  const withCors = /\scrossorigin\b/i.test(tag) ? tag : tag.replace(/^<(\w+)/, "<$1 crossorigin");
  const at = tagEnd(withCors);
  return `${withCors.slice(0, at)} integrity="${sriSha384(data)}"${withCors.slice(at)}`;
});

export const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const listFiles = (root) => {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const file = path.join(dir, name);
      if (statSync(file).isDirectory()) walk(file);
      else files.push(path.relative(root, file).split(path.sep).join("/"));
    }
  };
  walk(root);
  return files.sort(byCodeUnit);
};

export const hashDist = (root) => listFiles(root).map((file) => ({ path: file, sha256: sha256Hex(readFileSync(path.join(root, file))) }));

const fileLines = (files) => files.map(({ path: file, sha256 }) => `${sha256}  ${file}`);

export const listHash = (files) => sha256Hex(`${fileLines(files).join("\n")}\n`);

export const publicEnv = (env) => Object.fromEntries(
  Object.keys(env).filter((key) => key.startsWith("VITE_")).sort(byCodeUnit).map((key) => [key, env[key] ?? ""]),
);

export const formatHashesFile = ({ tag, commit, node, npm, env }, files) => [
  HASHES_TITLE,
  `tag: ${tag}`,
  `commit: ${commit}`,
  `node: ${node}`,
  `npm: ${npm}`,
  ...Object.entries(env).map(([key, value]) => `env: ${key}=${value}`),
  "",
  ...fileLines(files),
  "",
  `list-sha256: ${listHash(files)}`,
  "",
].join("\n");

export const parseHashesFile = (text) => {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== HASHES_TITLE) throw new Error(`not a hashes file (first line must be "${HASHES_TITLE}")`);
  const header = { env: {} };
  const files = [];
  let list = null;
  let section = "header";
  for (const line of lines.slice(1)) {
    if (!line) {
      if (section === "header") section = "files";
      continue;
    }
    if (section === "header") {
      const env = /^env: ([A-Z0-9_]+)=(.*)$/.exec(line);
      const field = /^(tag|commit|node|npm): (.*)$/.exec(line);
      if (env) header.env[env[1]] = env[2];
      else if (field) header[field[1]] = field[2];
      else throw new Error(`unknown header line: ${line}`);
      continue;
    }
    const entry = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    const total = /^list-sha256: ([0-9a-f]{64})$/.exec(line);
    if (entry) files.push({ path: entry[2], sha256: entry[1] });
    else if (total) list = total[1];
    else throw new Error(`unknown line: ${line}`);
  }
  if (!list) throw new Error("the list-sha256 line is missing");
  if (listHash(files) !== list) throw new Error("list-sha256 does not match the file list");
  for (const key of ["tag", "commit", "node", "npm"]) {
    if (!header[key]) throw new Error(`the ${key} line is missing`);
  }
  return { ...header, files };
};

export const compareHashes = (expected, actual) => {
  const built = new Map(actual.map((file) => [file.path, file.sha256]));
  const wanted = new Map(expected.map((file) => [file.path, file.sha256]));
  const differences = [];
  for (const { path: file, sha256 } of expected) {
    if (!built.has(file)) differences.push(`missing  ${file}`);
    else if (built.get(file) !== sha256) differences.push(`changed  ${file}`);
  }
  for (const { path: file } of actual) {
    if (!wanted.has(file)) differences.push(`extra    ${file}`);
  }
  return differences;
};

export const npmVersion = (env = process.env, nodePath = process.execPath) => {
  const agent = /(?:^|\s)npm\/(\S+)/.exec(env.npm_config_user_agent ?? "")?.[1];
  if (agent) return agent;
  const nodeDir = path.dirname(nodePath);
  const manifest = [
    path.join(nodeDir, "node_modules", "npm", "package.json"),
    path.join(nodeDir, "..", "lib", "node_modules", "npm", "package.json"),
  ].find((file) => existsSync(file));
  if (!manifest) throw new Error(`npm was not found next to ${nodePath}`);
  return JSON.parse(readFileSync(manifest, "utf8")).version;
};
