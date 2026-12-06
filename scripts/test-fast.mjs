import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const vitest = path.join("node_modules", "vitest", "vitest.mjs");
const args = process.argv.slice(2);
const dir = mkdtempSync(path.join(tmpdir(), "vitest-fast-"));
const report = path.join(dir, "report.json");
const errorsFile = path.join(dir, "errors.json");
const WORKER_FAILURE = /Timeout waiting for worker to respond|Timeout starting \S+ runner|Failed to start \S+ worker|Worker \S+ emitted error|Worker exited unexpectedly/;

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

const run = (extra) => {
  rmSync(errorsFile, { force: true });
  const status = spawnSync(process.execPath, [vitest, "run", "--reporter=default", "--reporter=./scripts/test-fast-errors.mjs", ...extra], {
    stdio: "inherit",
    env: { ...process.env, TEST_FAST_ERRORS: errorsFile },
  }).status ?? 1;
  return { status, errors: readJson(errorsFile) ?? [] };
};

const started = Date.now();
const seconds = () => Math.round((Date.now() - started) / 1000);
const stop = (code, message) => {
  rmSync(dir, { recursive: true, force: true });
  if (message) console.log(`\ntest:fast: ${message}`);
  process.exit(code);
};
const stopOnWorkerFailure = (errors) => {
  if (errors.some((error) => WORKER_FAILURE.test(error.message))) {
    stop(1, "a vitest worker did not start or died (for example \"Timeout waiting for worker to respond\"), so some test files never ran. "
      + "This is not a test result: rerun when no other test suite, typecheck or build uses the CPU.");
  }
};

const shared = run(["--config", "vitest.fast.config.ts", "--reporter=json", `--outputFile.json=${report}`, ...args]);
stopOnWorkerFailure(shared.errors);
const result = readJson(report);
if (!result) stop(shared.status || 1);
const loose = shared.errors.filter((error) => !error.file);
if (loose.length) {
  stop(shared.status || 1, `vitest reported ${loose.length} error(s) outside any test file (see above), so the run is not green.`);
}
const failed = [...new Set([
  ...result.testResults.filter((file) => file.status !== "passed").map((file) => file.name),
  ...shared.errors.map((error) => error.file),
])].map((file) => path.relative(process.cwd(), file));
if (failed.length === 0) {
  if (shared.status !== 0) stop(shared.status, `vitest exited with code ${shared.status} although no test file failed (see above).`);
  stop(0, `all files passed in ${seconds()} s (shared environment).`);
}
console.log(`\ntest:fast: ${failed.length} file(s) failed or threw errors in the shared environment; rechecking them isolated:\n  ${failed.join("\n  ")}\n`);
const isolated = run(failed);
stopOnWorkerFailure(isolated.errors);
stop(isolated.status, isolated.status === 0
  ? `all of them pass in isolation, so the shared run only saw leaked state. Total ${seconds()} s.`
  : "these failures are real; they fail in isolation too.");
