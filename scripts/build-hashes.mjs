import { execSync } from "node:child_process";
import path from "node:path";
import { parseArgs } from "node:util";
import { formatHashesFile, hashDist, publicEnv } from "./web-trust.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { tag: { type: "string" }, commit: { type: "string" } },
});

if (!values.tag) {
  console.error("Usage: node scripts/build-hashes.mjs [dist] --tag <tag> [--commit <sha>]");
  process.exit(2);
}
const commit = values.commit ?? process.env.GITHUB_SHA ?? execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();

const header = {
  tag: values.tag,
  commit,
  node: process.version,
  npm: execSync("npm --version", { encoding: "utf8" }).trim(),
  env: publicEnv(process.env),
};

process.stdout.write(formatHashesFile(header, hashDist(path.resolve(positionals[0] ?? "dist"))));
