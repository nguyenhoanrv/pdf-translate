import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { makeEnv, writeLauncher, LAUNCHER } from "./helpers/env.mjs";

// TWINLEX_APPIMAGE_FILE: the packaged .AppImage under test (the release file, not the binary of the build tree, so AppRun is exercised).
const APPIMAGE = resolve(process.env.TWINLEX_APPIMAGE_FILE ?? "");
const OUT = resolve(process.env.E2E_OUT ?? "out");
let driver;
let stub;

export const config = {
  runner: "local",
  logLevel: "warn",
  specs: ["./specs/*.spec.mjs"],
  maxInstances: 1, // one display, one app at a time
  hostname: "127.0.0.1",
  port: 4444,
  path: "/",
  capabilities: [{ maxInstances: 1, "tauri:options": { application: LAUNCHER } }],
  framework: "mocha",
  reporters: ["spec"],
  mochaOpts: { timeout: 120_000 },
  waitforTimeout: 30_000,

  onPrepare() {
    mkdirSync(OUT, { recursive: true });
    driver = spawn("tauri-driver", [], { stdio: [null, process.stdout, process.stderr] });
    // The fake OpenAI-compatible server (packages/core/tests/support/stub_llm.py), started by the command in TWINLEX_E2E_STUB (it must
    // listen on 127.0.0.1:9911).
    if (process.env.TWINLEX_E2E_STUB) stub = spawn("exec " + process.env.TWINLEX_E2E_STUB, { shell: true, stdio: "inherit" });
  },
  onComplete() {
    driver?.kill();
    stub?.kill();
  },
  beforeSession(_c, _caps, specs) {
    const name = specs[0].split("/").pop().replace(".spec.mjs", "");
    const env = makeEnv(name);
    process.env.E2E_HOME = env.home;
    writeLauncher(env.dirs, APPIMAGE);
  },
  async afterTest(test) {
    // A picture at the end of every test, to look at by eye, not only on failure.
    const file = join(OUT, `${test.parent}-${test.title}`.replace(/[^\w.-]+/g, "_") + ".png");
    try { writeFileSync(file, Buffer.from(await browser.takeScreenshot(), "base64")); } catch {}
  },
};
