#!/usr/bin/env node
// projects/format-audio.mjs — turn a folder of bounced stems into upload-ready MP3s.
//
//   node projects/format-audio.mjs "/path/to/stems" [bitrate, default 192k]
//
// Writes to <folder>/band-ready/ and leaves the originals alone. Every file gets
// the same format, and shorter ones get silence at the END so all lengths match.
// It can't fix a stem that starts late: bounce them all from the same point.
// Requires ffmpeg.

import fs from "node:fs";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

const [dir, bitrate = "192k"] = process.argv.slice(2);
if (!dir || !fs.existsSync(dir)) {
  console.error('Usage: node projects/format-audio.mjs "/path/to/stems" [bitrate]');
  process.exit(1);
}

const files = fs
  .readdirSync(dir)
  .filter((f) => !f.startsWith(".") && /\.(wav|aiff?|flac|mp3|m4a)$/i.test(f))
  .sort();
if (!files.length) {
  console.error("No audio files in that folder");
  process.exit(1);
}

const names = files.map((f) => path.basename(f, path.extname(f)));
const clash = names.find((n, i) => names.indexOf(n) !== i);
if (clash) {
  console.error(`Two files are called "${clash}" with different extensions. Rename or remove one.`);
  process.exit(1);
}

const duration = (f) =>
  Number(
    execFileSync("ffprobe", [
      "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(dir, f),
    ]),
  );
const lengths = files.map(duration);
const longest = Math.max(...lengths);
const out = path.join(dir, "band-ready");
fs.mkdirSync(out, { recursive: true });

async function convert(i) {
  const short = longest - lengths[i];
  await run("ffmpeg", [
    "-v", "error", "-y", "-i", path.join(dir, files[i]),
    "-map", "0:a:0", "-map_metadata", "-1",
    "-af", `apad=whole_dur=${longest}`,
    "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", bitrate,
    path.join(out, names[i] + ".mp3"),
  ]);
  const note = short > 0.05 ? `  (${short.toFixed(1)}s shorter, padded at the end)` : "";
  console.log(`✓ ${names[i]}.mp3${note}`);
}
const queue = files.map((_, i) => i);
const worker = async () => {
  while (queue.length) await convert(queue.shift());
};
await Promise.all([worker(), worker(), worker(), worker()]);
console.log(`\nReady to upload: ${out}`);
