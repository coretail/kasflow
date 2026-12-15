import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(import.meta.url);
const playwrightCli = require.resolve("@playwright/test/cli");
const previewUrl = "http://127.0.0.1:4173/";
const isWindows = process.platform === "win32";
const npmCli = process.env.npm_execpath ?? "npm";
let preview;

function startPreview() {
  const args = [
    "run",
    "preview",
    "--",
    "--host",
    "127.0.0.1",
    "--port",
    "4173",
    "--strictPort",
  ];
  return npmCli.endsWith("npm-cli.js")
    ? spawn(process.execPath, [npmCli, ...args], { stdio: "inherit" })
    : spawn(npmCli, args, { shell: isWindows, stdio: "inherit" });
}

function waitForExit(child) {
  return new Promise((resolve) => child.once("exit", resolve));
}

async function stopPreview() {
  if (!preview.pid || preview.exitCode !== null) return;

  if (isWindows) {
    const connections = execFileSync("netstat", ["-ano"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const listener = connections
      .split(/\r?\n/)
      .find((line) => /\b127\.0\.0\.1:4173\b.*\bLISTENING\b/.test(line));
    const serverPid = Number(listener?.trim().split(/\s+/).at(-1));
    if (Number.isInteger(serverPid) && serverPid > 0) {
      try {
        process.kill(serverPid, "SIGTERM");
      } catch {
        // The preview process may already be exiting.
      }
    }

    preview.kill("SIGTERM");
    await Promise.race([waitForExit(preview), delay(2000)]);
    if (preview.exitCode === null) preview.kill("SIGKILL");
    return;
  }

  try {
    process.kill(-preview.pid, "SIGTERM");
  } catch {
    return;
  }
  await Promise.race([waitForExit(preview), delay(5000)]);
}

async function waitForPreview() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (preview.exitCode !== null) {
      throw new Error(`npm run preview exited with code ${preview.exitCode}`);
    }

    try {
      const response = await fetch(previewUrl);
      if (response.ok) return;
    } catch {
      // Retry until the preview server is ready.
    }

    await delay(250);
  }

  throw new Error(`Preview server did not become ready at ${previewUrl}`);
}

async function assertPreviewPortIsFree() {
  let alreadyRunning = false;
  try {
    await fetch(previewUrl);
    alreadyRunning = true;
  } catch {
    // No preview server is listening yet.
  }
  if (alreadyRunning) {
    throw new Error(
      `Port 4173 is already serving a site; stop it before running ${previewUrl}`,
    );
  }
}

let exitCode = 1;
async function runPlaywright(env = process.env) {
  const testRun = spawn(
    process.execPath,
    [playwrightCli, "test", ...process.argv.slice(2)],
    { env, stdio: "inherit", windowsHide: true },
  );
  return new Promise((resolve, reject) => {
    testRun.once("error", reject);
    testRun.once("exit", (code) => resolve(code ?? 1));
  });
}

if (!isWindows) {
  exitCode = await runPlaywright();
} else {
  try {
    await assertPreviewPortIsFree();
    preview = startPreview();
    preview.on("error", (error) => {
      console.error("Could not start npm run preview:", error);
    });
    await waitForPreview();
    exitCode = await runPlaywright({
      ...process.env,
      KASFLOW_E2E_EXTERNAL_SERVER: "1",
    });
  } catch (error) {
    console.error(error);
  } finally {
    if (preview) await stopPreview();
  }
}

process.exitCode = exitCode;
