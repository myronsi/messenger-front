import path from "node:path";
import { parseArgs } from "node:util";
import { formatHashesFile, hashDist, npmVersion, publicEnv } from "./web-trust.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { tag: { type: "string" }, commit: { type: "string" } },
});

const commit = values.commit ?? process.env.GITHUB_SHA;
if (!values.tag || !commit) {
  console.error("Usage: node scripts/build-hashes.mjs [dist] --tag <tag> --commit <sha> (--commit defaults to GITHUB_SHA)");
  process.exit(2);
}
const header = {
  tag: values.tag,
  commit,
  node: process.version,
  npm: npmVersion(),
  env: publicEnv(process.env),
};

process.stdout.write(formatHashesFile(header, hashDist(path.resolve(positionals[0] ?? "dist"))));
