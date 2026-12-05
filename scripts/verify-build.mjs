import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { byCodeUnit, compareHashes, hashDist, holdsOriginal, parseHashesFile, sha256Hex } from "./web-trust.mjs";

const REPOSITORY = "https://github.com/myronsi/messenger-front";
const LIVE_PARALLEL = 8;

const usage = `Usage: node scripts/verify-build.mjs <tag> [--live <origin>] [--hashes <file>] [--repo <git url>] [--keep]

Builds <tag> from source with the values in its release hashes file and compares every file.
--live <origin>  also downloads every listed file from <origin> and compares it
--hashes <file>  use a hashes file inside the current folder instead of the one attached to the GitHub release
--repo <url>     clone from another repository (default ${REPOSITORY})
--keep           keep the temporary build folder`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    live: { type: "string" },
    hashes: { type: "string" },
    repo: { type: "string", default: `${REPOSITORY}.git` },
    keep: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

const tag = positionals[0];
if (values.help || !tag || !/^v\d+\.\d+\.\d+$/.test(tag)) {
  console.error(usage);
  process.exit(2);
}

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32", ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}`);
};

const capture = (command, args, options = {}) => {
  const result = spawnSync(command, args, { encoding: "utf8", shell: process.platform === "win32", ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
};

const insideCurrentFolder = (file) => {
  const base = process.cwd();
  const resolved = path.resolve(base, file);
  if (!resolved.startsWith(`${base}${path.sep}`)) throw new Error(`${file} is not inside the current folder`);
  return resolved;
};

const readHashesFile = async () => {
  if (values.hashes) return readFileSync(insideCurrentFolder(values.hashes), "utf8");
  const url = `${REPOSITORY}/releases/download/${tag}/messenger-front-${tag}-hashes.txt`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`could not download ${url} (HTTP ${response.status})`);
  return response.text();
};

const buildEnv = (expected) => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("VITE_") && key !== "BUILD_COMMIT"));
  return { ...env, ...expected.env, GITHUB_SHA: expected.commit };
};

const buildFromSource = (expected, folder, recompressed) => {
  run("git", ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "clone", "--quiet", "--depth", "1", "--branch", tag, values.repo, folder]);
  const commit = capture("git", ["-C", folder, "rev-parse", "HEAD"]);
  if (commit !== expected.commit) throw new Error(`${tag} is commit ${commit}, the hashes file names ${expected.commit}`);
  run("npm", ["ci", "--legacy-peer-deps", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: folder });
  run("npm", ["run", "build"], { cwd: folder, env: buildEnv(expected) });
  const dist = path.join(folder, "dist");
  return compareHashes(expected.files, hashDist(dist)).filter((line) => {
    const changed = /^changed {2}(.+)$/.exec(line)?.[1];
    if (!changed || !holdsOriginal(changed, readFileSync(path.join(dist, changed)), expected.files)) return true;
    recompressed.push(changed);
    return false;
  });
};

const compareLive = async (expected, origin) => {
  const differences = [];
  const base = origin.endsWith("/") ? origin : `${origin}/`;
  const queue = [...expected.files];
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const url = new URL(file.path, base);
      try {
        const response = await fetch(url, { headers: { "accept-encoding": "identity" }, redirect: "error" });
        const data = response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
        if (!data) differences.push(`live ${response.status}  ${file.path}`);
        else if (sha256Hex(data) !== file.sha256) differences.push(`live changed  ${file.path}`);
        else if (/\.(gz|br)$/.test(file.path) && !holdsOriginal(file.path, data, expected.files)) differences.push(`live content  ${file.path}`);
      } catch (error) {
        differences.push(`live failed  ${file.path} (${error.message})`);
      }
    }
  };
  await Promise.all(Array.from({ length: LIVE_PARALLEL }, worker));
  return differences.sort(byCodeUnit);
};

const main = async () => {
  const expected = parseHashesFile(await readHashesFile());
  if (expected.tag !== tag) throw new Error(`the hashes file is for ${expected.tag}, not ${tag}`);
  console.log(`${tag}: commit ${expected.commit}, ${expected.files.length} files, built with Node ${expected.node} and npm ${expected.npm}`);
  const npm = capture("npm", ["--version"]);
  if (process.version !== expected.node || npm !== expected.npm) {
    console.warn(`Warning: this is Node ${process.version} with npm ${npm}. Use Node ${expected.node} with npm ${expected.npm} for an exact match: compressed files can differ between versions.`);
  }

  const folder = mkdtempSync(path.join(tmpdir(), "messenger-front-verify-"));
  const recompressed = [];
  let differences;
  try {
    differences = buildFromSource(expected, folder, recompressed);
  } finally {
    if (values.keep) console.log(`Build kept in ${folder}`);
    else rmSync(folder, { recursive: true, force: true });
  }
  if (recompressed.length) {
    console.log(`
${recompressed.length} precompressed file(s) differ only in how they are compressed: they unpack to the expected file.`);
  }
  if (values.live) differences.push(...await compareLive(expected, values.live));

  if (differences.length) {
    console.error(`\n${differences.length} difference(s):\n${differences.map((line) => `  ${line}`).join("\n")}`);
    process.exit(1);
  }
  console.log(`\nAll ${expected.files.length} files match the hashes of ${tag}${values.live ? ` and the files served by ${values.live}` : ""}.`);
};

main().catch((error) => {
  console.error(`verify-build: ${error.message}`);
  process.exit(1);
});
