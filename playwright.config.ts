import {defineConfig} from "@playwright/test";

export default defineConfig({
  expect: {timeout: 10_000},
  fullyParallel: false,
  outputDir: "test-results/browser",
  reporter: [
    ["line"],
    ["json", {outputFile: "test-results/browser/playwright-report.json"}],
  ],
  testDir: "tests/browser",
  timeout: 60_000,
  use: {
    // Review follows the system color scheme on a first visit (THM-001). The
    // suite was written against the dark first-visit theme, so it emulates a
    // dark system; THM-001 tests set their own scheme per context.
    colorScheme: "dark",
    headless: true,
    trace: "retain-on-failure",
  },
  workers: 1,
});
