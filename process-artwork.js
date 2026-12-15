#!/usr/bin/env node
// process-artwork.js — build the artwork gallery from a folder of originals
//
// Requirements: ffmpeg + ffprobe in PATH (brew install ffmpeg)
// Usage:  node process-artwork.js [source-dir] [--force]
//
// source-dir defaults to releases/images/artwork/. Every image directly inside it
// (jpg/png/webp/tif) is one piece; the filename (minus extension) is its title:
//   "You are my I.PNG" → title "You are my I", slug "you-are-my-i"
// Originals are gitignored — they never get committed or served.
//
// For each piece it writes:
//   releases/images/artwork/low/<slug>.jpg   LOW_SIZE px long edge — committed, used in the grid
//   releases/images/artwork/high/<slug>.jpg  HIGH_SIZE px long edge — gitignored, uploaded to R2
//                                            by sync-artwork.sh, shown in the viewer
// and rebuilds releases/artwork.json:
//   - existing entries keep their position and any hand-edited fields (title, year, description)
//   - new pieces are appended
//   - pieces whose original has gone are removed (along with their generated files)
//
// Outputs newer than their original are skipped unless --force is given.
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
const ART_DIR = path.join(ROOT, "releases/images/artwork");
const LOW_DIR = path.join(ART_DIR, "low");
const HIGH_DIR = path.join(ART_DIR, "high");
const MANIFEST = path.join(ROOT, "releases/artwork.json");
const CDN = "https://pub-b2c73c4391b6462980c9e5d8c74b3b8f.r2.dev/artwork";
const IMAGE_EXT = /\.(jpe?g|png|webp|tiff?)$/i;

const args = process.argv.slice(2);
const force = args.includes("--force");
const sourceDir = path.resolve(args.find((a) => !a.startsWith("--")) || ART_DIR);

if (!fs.existsSync(sourceDir)) {
  console.error(`Not found: ${sourceDir}`);
  process.exit(1);
}

const slugify = (title) =>
  title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// Fit the long edge to `size` without upscaling; keep dimensions even.
function scaleFilter(size) {
  return (
    `scale=w='if(gte(iw,ih),min(iw,${size}),-2)':h='if(gte(iw,ih),-2,min(ih,${size}))':flags=lanczos,` +
    // flatten any alpha onto black, then convert to a JPEG-friendly pixel format
    `format=rgba,geq=r='r(X,Y)*alpha(X,Y)/255':g='g(X,Y)*alpha(X,Y)/255':b='b(X,Y)*alpha(X,Y)/255',format=yuvj444p`
  );
}

function render(input, size, quality, output) {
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

const isFresh = (output, input) =>
  fs.existsSync(output) && fs.statSync(output).mtimeMs >= fs.statSync(input).mtimeMs;

const kb = (f) => Math.round(fs.statSync(f).size / 1024) + " KB";

fs.mkdirSync(LOW_DIR, { recursive: true });
fs.mkdirSync(HIGH_DIR, { recursive: true });

// ── Collect originals ────────────────────────────────────────────────────────

const sources = fs
  .readdirSync(sourceDir)
  .filter((f) => IMAGE_EXT.test(f) && !f.startsWith("."))
  .sort((a, b) => a.localeCompare(b))
  .map((file) => {
    const title = path.basename(file, path.extname(file));
    return { file: path.join(sourceDir, file), title, slug: slugify(title) };
  });

const seen = new Map();
for (const s of sources) {
  if (seen.has(s.slug)) {
    console.error(`Two originals map to the slug "${s.slug}": ${seen.get(s.slug)} and ${s.file}`);
    process.exit(1);
  }
  seen.set(s.slug, s.file);
}

// ── Render ───────────────────────────────────────────────────────────────────

const manifest = fs.existsSync(MANIFEST)
  ? JSON.parse(fs.readFileSync(MANIFEST, "utf8"))
  : { cdn: CDN, pieces: [] };
const byId = new Map(manifest.pieces.map((p) => [p.id, p]));

for (const { file, title, slug } of sources) {
  const low = path.join(LOW_DIR, `${slug}.jpg`);
  const high = path.join(HIGH_DIR, `${slug}.jpg`);

  if (!force && isFresh(low, file) && isFresh(high, file)) {
    console.log(`· ${title} (up to date)`);
  } else {
    console.log(`→ ${title} (${slug})`);
    render(file, LOW_SIZE, LOW_QUALITY, low);
    render(file, HIGH_SIZE, HIGH_QUALITY, high);
    console.log(`  low ${kb(low)}, high ${kb(high)}`);
  }

  const entry = byId.get(slug) || { id: slug, title };
  Object.assign(entry, dimensions(high));
  byId.set(slug, entry);
}

// ── Prune pieces whose original is gone ──────────────────────────────────────

const keep = new Set(sources.map((s) => s.slug));
for (const id of byId.keys()) {
  if (keep.has(id)) continue;
  console.log(`✕ ${id} (original removed)`);
  byId.delete(id);
}
for (const dir of [LOW_DIR, HIGH_DIR]) {
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith(".jpg") && !keep.has(path.basename(f, ".jpg"))) {
      fs.unlinkSync(path.join(dir, f));
    }
  }
}

// ── Write manifest: existing order first, new pieces appended ───────────────

const ordered = [
  ...manifest.pieces.map((p) => p.id).filter((id) => byId.has(id)),
  ...sources.map((s) => s.slug).filter((id) => !manifest.pieces.some((p) => p.id === id)),
].map((id) => byId.get(id));

manifest.pieces = ordered;
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
console.log(`\n${ordered.length} pieces in releases/artwork.json`);
console.log("Run ./sync-artwork.sh to upload high-res images to R2.");
