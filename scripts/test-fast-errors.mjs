import { writeFileSync } from "node:fs";

const describe = (error) => [error?.message, error?.cause?.message].filter(Boolean).join(": ") || String(error);

export default class TestFastErrors {
  onTestRunEnd(_testModules, unhandledErrors = []) {
    const file = process.env.TEST_FAST_ERRORS;
    if (!file) return;
    writeFileSync(file, JSON.stringify(unhandledErrors.map((error) => ({ message: describe(error), file: error?.VITEST_TEST_PATH ?? null }))));
  }
}
