// projects/rclone-storage.mjs — manages the online bucket from this computer, with rclone.
// Only what cli.mjs needs. No protection against two people doing it at once.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";

export const REMOTE = process.env.BAND_REMOTE || "bandroom:projects";

export function rclone(args, { input, missing } = {}) {
  const show = args.includes("--progress");
  const run = spawnSync("rclone", args, {
    input,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["pipe", show ? "inherit" : "pipe", show ? "inherit" : "pipe"],
  });
  if (run.error) throw new Error(`Couldn't run rclone: ${run.error.message}`);
  if (run.status === 0) return run.stdout;
  if (missing !== undefined && [3, 4].includes(run.status)) return missing; // not there
  throw new Error(`rclone ${args[0]} failed:\n${run.stderr || ""}`);
}

export function createRcloneStorage(remote = REMOTE) {
  const at = (key) => `${remote}/${key}`;
  return {
    async getJson(key) {
      const data = rclone(["cat", at(key)], { missing: "" });
      return data ? { value: JSON.parse(data), etag: crypto.createHash("md5").update(data).digest("hex") } : null;
    },
    async putJson(key, value, etag) {
      if (((await this.getJson(key))?.etag ?? null) !== etag) return false;
      rclone(["rcat", at(key)], { input: JSON.stringify(value) });
      return true;
    },
    async remove(key) {
      rclone(["deletefile", at(key)], { missing: "" });
    },
    async listDirs(prefix) {
      const out = rclone(["lsf", "--dirs-only", at(prefix)], { missing: "" });
      return out.split("\n").filter(Boolean).map((d) => d.replace(/\/$/, ""));
    },
  };
}
