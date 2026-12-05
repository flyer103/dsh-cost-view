#!/usr/bin/env node
// Idempotent local installer for dsh-cost-view.
//
//   node scripts/install.mjs --profile <name> [--dry-run]
//   node scripts/install.mjs --profile <name> --uninstall [--dry-run]
//
// 'dsh plugin --profile <name> add <repo>' records the dependency in the profile
// package.json and appends the bundle to dsh.profile.bundles; the profile's own
// cordis.patch.yml is not touched. Re-running is safe. DSH is never restarted.
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import os from "node:os";
import url from "node:url";

const PACKAGE_NAME = "@flyer103/dsh-cost-view";
const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "..");
const dshHome = process.env.DSH_HOME?.trim()
  ? path.resolve(process.env.DSH_HOME.trim())
  : path.join(os.homedir(), ".dsh");

function fail(message) {
  console.error("dsh-cost-view: " + message);
  process.exit(1);
}

function usage() {
  console.log([
    "Usage:",
    "  node scripts/install.mjs --profile <name> [--dry-run]",
    "  node scripts/install.mjs --profile <name> --uninstall [--dry-run]",
    "",
    "Options:",
    "  --profile <name>  DSH profile to install into (desktop, web, or a profile you created)",
    "  --uninstall       remove the plugin from that profile",
    "  --dry-run         print the planned changes without running anything",
    "  -h, --help        show this help",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = { profile: undefined, uninstall: false, dryRun: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--profile") {
      options.profile = argv[index + 1];
      index += 1;
    } else if (argument.startsWith("--profile=")) {
      options.profile = argument.slice("--profile=".length);
    } else if (argument === "--uninstall") {
      options.uninstall = true;
    } else if (argument === "--dry-run") {
      options.dryRun = true;
    } else if (argument === "-h" || argument === "--help") {
      options.help = true;
    } else {
      fail("unknown argument " + JSON.stringify(argument) + " (try --help)");
    }
  }
  if (options.help) return options;
  if (options.profile === undefined || options.profile === "") {
    fail("--profile <name> is required (for example: --profile web, --profile desktop)");
  }
  if (!/^[A-Za-z0-9._-]+$/.test(options.profile)) {
    fail("invalid profile name " + JSON.stringify(options.profile));
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  usage();
  process.exit(0);
}

function readJson(filename) {
  return JSON.parse(readFileSync(filename, "utf8"));
}

function dshVersion() {
  if (options.dryRun) return "unknown (dry run)";
  const result = spawnSync("dsh", ["--version"], { encoding: "utf8" });
  if (result.error?.code === "ENOENT") {
    fail("the 'dsh' command is not on PATH; install DeepSeek Harness or add its CLI to PATH");
  }
  if (result.status !== 0) return "unknown";
  return result.stdout.trim();
}

function runDshPlugin(args) {
  const result = spawnSync("dsh", ["plugin", "--profile", options.profile, ...args], { stdio: "inherit" });
  if (result.error) fail("could not run dsh: " + result.error.message);
  if (result.status !== 0) {
    fail("dsh plugin " + args.join(" ") + " failed with exit code " + result.status);
  }
}

function profileState(profileDir) {
  const manifestPath = path.join(profileDir, "package.json");
  if (!existsSync(manifestPath)) {
    return { manifestPath, dependency: undefined, bundleListed: false };
  }
  const manifest = readJson(manifestPath);
  return {
    manifestPath,
    dependency: manifest.dependencies?.[PACKAGE_NAME],
    bundleListed: manifest.dsh?.profile?.bundles?.includes(PACKAGE_NAME) === true,
  };
}

function composedRow() {
  const result = spawnSync("dsh", ["--profile", options.profile, "--dump-config"], { encoding: "utf8" });
  if (result.status !== 0) {
    console.log("note: could not run dsh --dump-config to verify the composed row");
    return false;
  }
  return result.stdout.includes("name: '" + PACKAGE_NAME + "'");
}

function nextSteps() {
  console.log("");
  console.log("Next steps:");
  console.log("  1. Restart DSH so the profile reloads: quit and reopen the Desktop app, or restart the dsh web process.");
  console.log("  2. Open a session and pick the 'Cost' (成本) tab after 'Statistics'.");
  console.log("  3. Prices come from prices.json in this repository; edit it, then press Reload in the tab.");
  if (options.dryRun) console.log("  (dry run: nothing above was executed)");
}

const repoManifest = readJson(path.join(repoRoot, "package.json"));
if (repoManifest.name !== PACKAGE_NAME) {
  fail("expected package " + PACKAGE_NAME + " at " + repoRoot + ", found " + JSON.stringify(repoManifest.name));
}
if (repoManifest.dsh?.bundle?.patch === undefined) {
  fail(PACKAGE_NAME + " does not declare dsh.bundle.patch");
}

const profileDir = path.join(dshHome, "profiles", options.profile);
if (!existsSync(profileDir) && options.uninstall) {
  console.log("dsh-cost-view: profile " + options.profile + " does not exist at " + profileDir + "; nothing to remove.");
  process.exit(0);
}

const state = profileState(profileDir);
const installed = state.dependency !== undefined;

console.log("dsh-cost-view installer" + (options.dryRun ? " (dry run)" : ""));
console.log("  package:  " + PACKAGE_NAME + " " + repoManifest.version);
console.log("  repo:     " + repoRoot);
console.log("  profile:  " + options.profile + " (" + profileDir + ")");
console.log("  dsh:      " + dshVersion());
if (!existsSync(profileDir) && !options.uninstall) {
  console.log("");
  console.log("warning: profile " + options.profile + " does not exist yet; dsh plugin will initialize it");
  console.log("         with the default base bundles only. Use the profile you actually run.");
}
console.log("");

if (options.uninstall) {
  if (!installed && !state.bundleListed) {
    console.log(PACKAGE_NAME + " is not installed in profile " + options.profile + "; nothing to do.");
    process.exit(0);
  }
  if (options.dryRun) {
    console.log("dry-run: would run dsh plugin --profile " + options.profile + " remove " + PACKAGE_NAME);
    process.exit(0);
  }
  runDshPlugin(["remove", PACKAGE_NAME]);
  const after = profileState(profileDir);
  if (after.bundleListed) {
    console.log("");
    console.log("warning: dsh plugin remove finished but " + PACKAGE_NAME + " is still listed in");
    console.log("         dsh.profile.bundles of " + after.manifestPath + "; remove that entry by hand.");
  }
  console.log("Removed " + PACKAGE_NAME + " from profile " + options.profile + ". Restart DSH to unload it.");
  process.exit(0);
}

if (installed && state.bundleListed) {
  console.log("Already installed in profile " + options.profile + " (" + state.dependency + "); nothing to do.");
  nextSteps();
  process.exit(0);
}

if (options.dryRun) {
  console.log("dry-run: would run dsh plugin --profile " + options.profile + " add " + repoRoot);
  nextSteps();
  process.exit(0);
}

runDshPlugin(["add", repoRoot]);

const after = profileState(profileDir);
if (after.dependency === undefined) {
  fail("dsh plugin add finished but " + PACKAGE_NAME + " is not in " + after.manifestPath);
}
if (!after.bundleListed) {
  fail("dsh plugin add finished but " + PACKAGE_NAME + " is missing from dsh.profile.bundles in " + after.manifestPath);
}
console.log("");
console.log("Installed " + PACKAGE_NAME + " into profile " + options.profile + ".");
if (composedRow()) {
  console.log("Verified: dsh --profile " + options.profile + " --dump-config composes the dsh-cost-view row.");
} else {
  console.log("note: dsh --dump-config did not show the row; restart DSH and check the Plugins page.");
}
nextSteps();
