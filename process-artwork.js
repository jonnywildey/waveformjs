#!/usr/bin/env node
// process-artwork.js — prepare an artwork image for the artwork gallery
//
// Requirements: ffmpeg in PATH (brew install ffmpeg)
// Usage:  node process-artwork.js <image> "<Title>" [--year 2024] [--slug my-slug] [--description "..."]
//
// For each image it writes:
//   releases/images/artwork/<slug>.jpg   low res (LOW_SIZE px long edge) — committed, used in the grid
//   artwork/<slug>.jpg                   high res (HIGH_SIZE px long edge) — gitignored, uploaded
//                                        to R2 by sync-artwork.sh, shown in the viewer
// and adds/updates the entry in releases/artwork.json.
//
// Images are never upscaled. Transparent PNGs are flattened onto black.
//
// Tweak these to taste:
const LOW_SIZE = 800;
const LOW_QUALITY = 5; // ffmpeg -q:v, 2 (best) → 31 (worst)
const HIGH_SIZE = 2400;
const HIGH_QUALITY = 2;

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const LOW_DIR = path.join(ROOT, "releases/images/artwork");
const HIGH_DIR = path.join(ROOT, "artwork");
const MANIFEST = path.join(ROOT, "releases/artwork.json");

function usage() {
  console.error(
    'Usage: node process-artwork.js <image> "<Title>" [--year 2024] [--slug my-slug] [--description "..."]',
  );
  process.exit(1);
}

const positional = [];
const opts = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith("--")) {
    const key = argv[i].slice(2);
    const value = argv[++i];
    if (value === undefined) usage();
    opts[key] = value;
  } else {
    positional.push(argv[i]);
  }
}

const [input, title] = positional;
if (!input || !title) usage();
if (!fs.existsSync(input)) {
  console.error(`Not found: ${input}`);
  process.exit(1);
}

const slug =
  opts.slug ||
  title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

fs.mkdirSync(LOW_DIR, { recursive: true });
fs.mkdirSync(HIGH_DIR, { recursive: true });

// Fit the long edge to `size` without upscaling; keep dimensions even.
function scaleFilter(size) {
  return (
    `scale=w='if(gte(iw,ih),min(iw,${size}),-2)':h='if(gte(iw,ih),-2,min(ih,${size}))':flags=lanczos,` +
    // flatten any alpha onto black, then convert to a JPEG-friendly pixel format
    `format=rgba,geq=r='r(X,Y)*alpha(X,Y)/255':g='g(X,Y)*alpha(X,Y)/255':b='b(X,Y)*alpha(X,Y)/255',format=yuvj444p`
  );
}

function render(size, quality, output) {
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-loglevel", "error",
      "-i", input,
      "-vf", scaleFilter(size),
      "-frames:v", "1",
      "-q:v", String(quality),
      "-update", "1",
      output,
    ],
    { stdio: "inherit" },
  );
}

function dimensions(file) {
  const out = execFileSync(
    "ffprobe",
    [
      "-v", "error",
      "-select_streams", "v:0",
      "-show_entries", "stream=width,height",
      "-of", "csv=p=0:s=x",
      file,
    ],
    { encoding: "utf8" },
  ).trim();
  const [width, height] = out.split("x").map(Number);
  return { width, height };
}

const lowOut = path.join(LOW_DIR, `${slug}.jpg`);
const highOut = path.join(HIGH_DIR, `${slug}.jpg`);

console.log(`→ ${title} (${slug})`);
render(LOW_SIZE, LOW_QUALITY, lowOut);
render(HIGH_SIZE, HIGH_QUALITY, highOut);

const { width, height } = dimensions(highOut);
const kb = (f) => Math.round(fs.statSync(f).size / 1024) + " KB";
console.log(`  low:  ${path.relative(ROOT, lowOut)} (${kb(lowOut)})`);
console.log(`  high: ${path.relative(ROOT, highOut)} (${width}×${height}, ${kb(highOut)})`);

// ── Update manifest ──────────────────────────────────────────────────────────

const manifest = fs.existsSync(MANIFEST)
  ? JSON.parse(fs.readFileSync(MANIFEST, "utf8"))
  : { cdn: "https://pub-b2c73c4391b6462980c9e5d8c74b3b8f.r2.dev/artwork", pieces: [] };

const existing = manifest.pieces.find((p) => p.id === slug);
const entry = existing || { id: slug };
entry.title = title;
if (opts.year) entry.year = Number(opts.year);
if (opts.description) entry.description = opts.description;
entry.width = width;
entry.height = height;
if (!existing) manifest.pieces.push(entry);

fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
console.log(`  ${existing ? "updated" : "added"} in releases/artwork.json`);
console.log("\nRun ./sync-artwork.sh to upload high-res images to R2.");
