import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const webDir = NodePath.resolve(import.meta.dirname, "..");
const repoRoot = NodePath.resolve(webDir, "..", "..");
const lockfilePath = NodePath.join(repoRoot, "pnpm-lock.yaml");
const nodeModulesDir = NodePath.join(repoRoot, "node_modules");
const modulesYamlPath = NodePath.join(nodeModulesDir, ".modules.yaml");
const stampPath = NodePath.join(nodeModulesDir, ".t3-custom-frontend-lock.sha256");

const PREFIX = "__T3_CUSTOM_FRONTEND_REBUILD__";

const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^vite_(?:http|ws)_url$/i.test(key)) {
    delete env[key];
  }
}

function runVp(args, cwd) {
  const options = {
    cwd,
    env,
    stdio: ["ignore", "inherit", "inherit"],
  };
  let result = NodeChildProcess.spawnSync("vp", args, options);
  if (
    // oxlint-disable-next-line t3code/no-global-process-runtime -- standalone Node script run directly via vp node
    process.platform === "win32" &&
    (result.error?.code === "ENOENT" || result.error?.code === "EINVAL")
  ) {
    result = NodeChildProcess.spawnSync(
      env.ComSpec || env.COMSPEC || "cmd.exe",
      ["/d", "/s", "/c", ["vp", ...args].join(" ")],
      options,
    );
  }
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

function statMtimeMs(filePath) {
  try {
    return NodeFS.statSync(filePath).mtimeMs;
  } catch {
    return null;
  }
}

function readLockHash() {
  try {
    return NodeCrypto.createHash("sha256").update(NodeFS.readFileSync(lockfilePath)).digest("hex");
  } catch {
    return null;
  }
}

function readStamp() {
  try {
    return NodeFS.readFileSync(stampPath, "utf8").trim();
  } catch {
    return null;
  }
}

function writeStamp(hash) {
  if (!hash) return;
  try {
    NodeFS.writeFileSync(stampPath, `${hash}\n`, "utf8");
  } catch {
    // Best-effort cache marker inside node_modules.
  }
}

const lockHash = readLockHash();
const modulesMtime = statMtimeMs(modulesYamlPath);
const lockMtime = statMtimeMs(lockfilePath);
const stamp = readStamp();

const needsInstall =
  modulesMtime === null ||
  (stamp !== null && lockHash !== null && stamp !== lockHash) ||
  (stamp === null && lockMtime !== null && lockMtime > modulesMtime);

let exitCode = 0;

if (needsInstall) {
  console.log(`${PREFIX}:INSTALLING`);
  exitCode = runVp(["i"], repoRoot);
  if (exitCode === 0) {
    writeStamp(lockHash);
  }
} else if (stamp === null && modulesMtime !== null) {
  writeStamp(lockHash);
}

if (exitCode === 0) {
  console.log(`${PREFIX}:BUILDING`);
  exitCode = runVp(["build"], webDir);
}

console.log(`${PREFIX}:EXIT:${exitCode}`);
process.exitCode = exitCode;
