// band.js — shared band workspace (band.html). Vanilla JS, no build step.
// Talks to the API in band/api.mjs; file bytes go straight to signed URLs.
"use strict";

const API = "/api/";
const POLL_MS = 15000;
const PEAKS = 600;
const MAX_STEMS = 8;
const STATUS = { final: "Final", placeholder: "Placeholder", open: "Yours to write" };
const SECTIONS = ["Intro", "Verse", "Pre-chorus", "Chorus", "Bridge", "Breakdown", "Solo", "Outro"];
const isPhone = matchMedia("(pointer: coarse)").matches;

let code = "";
let track = null; // the open track, as last returned by the API
let project = null; // the open project, when on a project page
let mixId = ""; // the mix being looked at; stems, markers and comments belong to it
let mode = "mix"; // hear the "mix" itself or its "stems"
let player = null;
let loop = null; // { start, end }
let stemSettings = {}; // { [file id]: { mute, solo, volume } }, kept per device
let lyricsBase = null; // the saved lyrics the textarea is based on

// ── Helpers ─────────────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);

function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (k === "style") el.style.cssText = v;
        else if (k.startsWith("aria-")) el.setAttribute(k, v);
        else el[k] = v;
    }
    el.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
    return el;
}

const fmt = (s) => {
    s = Math.max(0, Math.floor(s || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const fmtExact = (s) => `${fmt(s)}.${String(Math.floor((s % 1) * 100)).padStart(2, "0")}`;
const fmtSize = (b) =>
    b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} KB`;
const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const live = (items) => items.filter((i) => !i.deletedAt);
// Files of a kind; for stems, only the open mix's
const ofKind = (kind) => live(track.files).filter((f) => f.kind === kind && (kind !== "stem" || f.mixId === mixId));
const inMix = (items) => live(items).filter((i) => i.mixId === mixId).sort((a, b) => a.time - b.time);
const mixes = () => ofKind("mix").reverse(); // newest first
const fileById = (id) => track.files.find((f) => f.id === id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const store = {
    get(key) {
        try {
            return JSON.parse(localStorage.getItem(key));
        } catch {
            return null;
        }
    },
    set(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {}
    },
};

// Your name lives in a cookie. Setting it again on every visit renews it
// (Safari drops cookies made by scripts after 7 days otherwise).
const me = {
    get name() {
        const found = document.cookie.split("; ").find((c) => c.startsWith("band-name="));
        return found ? decodeURIComponent(found.slice(10)) : "";
    },
    set name(name) {
        document.cookie = `band-name=${encodeURIComponent(name)}; path=/; max-age=34560000; samesite=lax`;
    },
};
me.name = me.name || store.get("band-me")?.name || "";


let toastTimer;
function toast(message, action) {
    $("toast").replaceChildren(
        message,
        action ? h("button", { textContent: action.label, onclick: () => { $("toast").hidden = true; action.run(); } }) : "",
    );
    $("toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($("toast").hidden = true), action ? 8000 : 5000);
}

async function call(path, body) {
    const res = await fetch(API + path, {
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${code}`, ...(body && { "content-type": "application/json" }) },
        body: body && JSON.stringify({ by: me.name, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong"), { status: res.status });
    return data;
}

// Dialog with groups of fields. Resolves to one object per group, or null.
function ask(title, groups, okLabel = "Save", intro = "") {
    if ($("ask").open) return Promise.resolve(null);
    // "close" fires late, so: a new element each time, or the previous dialog's
    // event would cancel this one, and submitting resolves without waiting for it
    const dialog = h("dialog", { id: "ask" });
    $("ask").replaceWith(dialog);
    return new Promise((resolve) => {
        const inputs = groups.map((g) =>
            g.fields.map((f) => {
                let el;
                if (f.color) el = h("input", { type: "color" });
                else if (f.number) el = h("input", { type: "number", min: f.min, max: f.max, step: "any", inputMode: "decimal" });
                else if (f.options)
                    el = h("select", {}, ...Object.entries(f.options).map(([value, label]) => h("option", { value, textContent: label })));
                else el = h(f.long ? "textarea" : "input", { required: !!f.required, maxLength: f.long ? 4000 : 200, placeholder: f.placeholder || "" });
                if (f.readOnly) Object.assign(el, { readOnly: true, rows: 14 });
                if (f.suggest) el.setAttribute("list", "suggestions");
                el.value = f.value ?? (f.options ? Object.keys(f.options)[0] : "");
                return el;
            }),
        );
        const form = h(
            "form",
            {
                onsubmit(e) {
                    e.preventDefault();
                    resolve(groups.map((g, i) => Object.fromEntries(g.fields.map((f, j) => [f.name, inputs[i][j].value.trim()]))));
                    dialog.close();
                },
            },
            h("h2", { textContent: title }),
            intro && h("p", { className: "intro", textContent: intro }),
            ...groups.map((g, i) => {
                const labels = g.fields.map((f, j) => h("label", {}, f.label, inputs[i][j]));
                return g.heading ? h("fieldset", {}, h("legend", { textContent: g.heading }), ...labels) : h("div", {}, ...labels);
            }),
            h("datalist", { id: "suggestions" }, ...groups.flatMap((g) => g.fields.flatMap((f) => f.suggest || [])).map((value) => h("option", { value }))),
            h("div", { className: "row actions" },
                h("button", { type: "button", textContent: "Cancel", onclick: () => dialog.close() }),
                h("button", { className: "primary", textContent: okLabel })),
        );
        dialog.replaceChildren(form);
        dialog.onclose = () => resolve(null); // cancelled; no effect after a submit
        dialog.showModal();
    });
}

async function askMe() {
    const answer = await ask("Who are you?", [{ fields: [{ name: "name", label: "Your name, shown on your comments and uploads", value: me.name, required: true }] }]);
    if (answer) me.name = answer[0].name;
    showMe();
}
const showMe = () => ($("me").textContent = me.name || "Set your name");

// ── Colours: taken from the artwork, like the release pages ─────────────────

function toHsl(r, g, b) {
    [r, g, b] = [r / 255, g / 255, b / 255];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const l = (max + min) / 2;
    if (!d) return [0, 0, l];
    const sat = d / (1 - Math.abs(2 * l - 1));
    const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [hue * 60, sat, l];
}
function toHex(hue, sat, l) {
    const a = sat * Math.min(l, 1 - l);
    const channel = (n) => {
        const k = (n + hue / 30) % 12;
        return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
    };
    return `#${channel(0)}${channel(8)}${channel(4)}`;
}
const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function luminance(hex) {
    const [r, g, b] = toRgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

// Whatever the artwork or person picks, keep panels dark and the accent visible
function readable({ accent, panel }) {
    const p = toHsl(...toRgb(panel));
    panel = toHex(p[0], p[1], Math.min(p[2], 0.16));
    const a = toHsl(...toRgb(accent));
    for (; contrast(accent, panel) < 4 && a[2] < 0.95; a[2] += 0.03) accent = toHex(...a);
    return { accent, panel };
}

function paletteFrom(image) {
    const size = 64;
    const canvas = h("canvas", { width: size, height: size });
    const g = canvas.getContext("2d");
    g.drawImage(image, 0, 0, size, size);
    const { data } = g.getImageData(0, 0, size, size);
    const pixels = [];
    for (let i = 0; i < data.length; i += 4) pixels.push([...toHsl(data[i], data[i + 1], data[i + 2]), data[i], data[i + 1], data[i + 2]]);
    const average = (list, weight) => {
        const sum = [0, 0, 0];
        let total = 0;
        for (const px of list) {
            const w = weight(px);
            total += w;
            for (let c = 0; c < 3; c++) sum[c] += px[3 + c] * w;
        }
        return toHsl(...sum.map((v) => v / (total || 1)));
    };
    // Accent: the hue with the most vivid pixels
    const vivid = ([, sat, l]) => (sat * (1 - Math.abs(2 * l - 1))) ** 1.5;
    const hues = Array.from({ length: 24 }, () => []);
    for (const px of pixels) hues[Math.floor(px[0] / 15) % 24].push(px);
    const score = (list) => list.reduce((t, px) => t + vivid(px), 0);
    const best = hues.reduce((a, b) => (score(b) > score(a) ? b : a));
    const accent = average(best, vivid);
    const grey = score(best) / pixels.length < 0.002;
    // Panels: a very dark version of the darkest parts
    const dark = average([...pixels].sort((a, b) => a[2] - b[2]).slice(0, pixels.length * 0.4), () => 1);
    return readable({
        accent: grey ? "#d8d8d8" : toHex(accent[0], Math.max(0.5, accent[1]), Math.min(0.68, Math.max(0.5, accent[2]))),
        panel: toHex(dark[0], Math.min(0.6, dark[1]), 0.09),
    });
}

let themedWith = null; // nothing drawn yet, not even "no artwork"
function applyTheme(artwork) {
    const key = artwork ? artwork.id + artwork.accent + artwork.panel : "";
    if (key === themedWith) return; // signed URLs change on every refresh; don't reload the image
    themedWith = key;
    const root = document.documentElement.style;
    for (const name of ["--accent", "--on-accent", "--panel-rgb", "--art"]) root.removeProperty(name);
    if (artwork) {
        root.setProperty("--accent", artwork.accent);
        root.setProperty("--on-accent", luminance(artwork.accent) > 0.18 ? "#0b0b0f" : "#ffffff");
        root.setProperty("--panel-rgb", toRgb(artwork.panel).join(", "));
        root.setProperty("--art", `url("${artwork.url}")`);
    }
    $("track-art").replaceChildren(artwork ? h("img", { src: artwork.url, alt: "Artwork" }) : "+ Artwork");
    $("project-art").replaceChildren(artwork ? h("img", { src: artwork.url, alt: "Artwork" }) : "+ Artwork");
}
const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();

// ── Players: both have time, playing, play(), pause(), seek(), destroy() ────

class MixPlayer {
    constructor(file) {
        this.duration = file.duration;
        this.audio = new Audio();
        this.audio.preload = "metadata";
        this.audio.src = file.url;
        this.pending = null;
        this.audio.onloadedmetadata = () => {
            if (this.pending !== null) this.audio.currentTime = this.pending;
            this.pending = null;
        };
        this.audio.ontimeupdate = () => this.checkLoop();
        this.audio.onerror = async () => {
            // Signed URLs expire; fetch a fresh one, once
            if (this.retried || this.dead) return;
            this.retried = true;
            const at = this.time;
            await refresh();
            const fresh = track && fileById(file.id);
            if (this.dead || !fresh?.url) return;
            this.pending = at;
            this.audio.src = fresh.url;
            this.audio.onplaying = () => (this.retried = false);
            if (this.wanted) this.play();
        };
    }
    get time() {
        return this.pending ?? this.audio.currentTime;
    }
    get playing() {
        return !this.audio.paused && !this.audio.ended;
    }
    checkLoop() {
        if (loop && this.playing && this.audio.currentTime >= loop.end - 0.01) this.audio.currentTime = loop.start;
    }
    async play() {
        this.wanted = true;
        if (loop && (this.time < loop.start || this.time >= loop.end)) this.seek(loop.start);
        await this.audio.play().catch((e) => {
            if (e.name === "NotAllowedError") toast("Press play again to start");
        });
    }
    pause() {
        this.wanted = false;
        this.audio.pause();
    }
    seek(t) {
        // Metadata can be in before its event fires; drop any older pending
        // position then, or the event would jump back to it
        const ready = this.audio.readyState >= 1;
        this.pending = ready ? null : t;
        if (ready) this.audio.currentTime = t;
    }
    loopChanged(at) {
        if (Math.abs(at - this.time) > 0.05) this.seek(at);
    }
    destroy() {
        this.dead = true;
        this.pause();
        this.audio.removeAttribute("src");
        this.audio.load();
    }
}

// Decodes every stem into memory so they stay sample-locked. Phones get mono at a
// lower sample rate: eight 4-minute stems are ~250 MB that way instead of ~700.
class StemPlayer {
    constructor(files) {
        this.duration = Math.max(...files.map((f) => f.duration));
        this.offset = 0;
        this.playing = false;
        this.voices = new Map();
        const Ctx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new Ctx(isPhone ? { sampleRate: 32000 } : {});
        this.output = this.ctx.createGain();
        this.output.connect(this.ctx.destination);
        // iOS: play even when the ring/silent switch is on silent
        if (navigator.audioSession) navigator.audioSession.type = "playback";
        this.ready = this.load(files);
    }
    async load(files) {
        const failed = [];
        for (const [i, file] of files.entries()) {
            if (this.dead) return;
            $("load-status").textContent = `Loading stems ${i + 1}/${files.length}…`;
            try {
                this.voices.set(file.id, await this.decode(file));
            } catch (err) {
                if (this.dead) return;
                console.error(err);
                failed.push(file.name);
            }
        }
        if (this.dead) return;
        this.output.gain.value = Math.min(1, 0.98 / this.summedPeak());
        this.loaded = true;
        $("load-status").textContent = failed.length ? `Couldn't load: ${failed.join(", ")}` : "";
        this.applyGains();
    }
    async decode(file) {
        let res = await fetch(file.url);
        if (res.status === 403) {
            await refresh();
            res = await fetch(fileById(file.id).url);
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const decoded = await this.ctx.decodeAudioData(await res.arrayBuffer());
        // Same length for all, or a shorter stem would loop early and drift off
        const length = Math.ceil(this.duration * this.ctx.sampleRate);
        const channels = isPhone ? 1 : decoded.numberOfChannels;
        const buffer = this.ctx.createBuffer(channels, length, this.ctx.sampleRate);
        for (let c = 0; c < channels; c++) {
            const out = buffer.getChannelData(c);
            out.set(decoded.getChannelData(c).subarray(0, length));
            if (isPhone && decoded.numberOfChannels > 1) {
                const right = decoded.getChannelData(1);
                const n = Math.min(length, right.length);
                for (let i = 0; i < n; i++) out[i] = (out[i] + right[i]) / 2;
            }
        }
        const gain = this.ctx.createGain();
        gain.connect(this.output);
        return { buffer, gain, node: null };
    }
    // Stems that are fine alone often clip when added up (the mix has a limiter,
    // they don't), so find the loudest moment and turn everything down to fit
    summedPeak() {
        const block = new Float32Array(8192);
        const buffers = [...this.voices.values()].map((v) => v.buffer);
        let peak = 0;
        for (let c = 0; c < 2; c++) {
            const inputs = buffers.map((b) => b.getChannelData(Math.min(c, b.numberOfChannels - 1)));
            for (let at = 0; at < (inputs[0]?.length || 0); at += block.length) {
                block.fill(0);
                for (const data of inputs) {
                    const n = Math.min(block.length, data.length - at);
                    for (let i = 0; i < n; i++) block[i] += data[at + i];
                }
                for (let i = 0; i < block.length; i++) peak = Math.max(peak, Math.abs(block[i]));
            }
            if (isPhone) break; // mono
        }
        return peak;
    }
    get time() {
        if (!this.playing) return this.offset;
        let t = this.offset + Math.max(0, this.ctx.currentTime - this.startedAt);
        if (loop && t >= loop.end) t = loop.start + ((t - loop.start) % (loop.end - loop.start));
        return Math.min(t, this.duration);
    }
    async play() {
        this.wanted = true;
        const resumed = this.ctx.resume(); // must be called inside the tap on iOS
        await this.ready;
        await resumed;
        if (!this.wanted || this.dead || this.playing) return;
        if (this.offset >= this.duration) this.offset = 0;
        if (loop && (this.offset < loop.start || this.offset >= loop.end)) this.offset = loop.start;
        this.start();
    }
    start() {
        this.stop();
        this.startedAt = this.ctx.currentTime + 0.05; // one shared start time keeps them in sync
        for (const voice of this.voices.values()) {
            const node = this.ctx.createBufferSource();
            node.buffer = voice.buffer;
            if (loop) Object.assign(node, { loop: true, loopStart: loop.start, loopEnd: loop.end });
            node.connect(voice.gain);
            node.start(this.startedAt, this.offset);
            voice.node = node;
        }
        this.playing = true;
    }
    stop() {
        for (const voice of this.voices.values()) {
            voice.node?.stop();
            voice.node?.disconnect();
            voice.node = null;
        }
        this.playing = false;
    }
    pause() {
        this.wanted = false;
        this.offset = this.time;
        this.stop();
    }
    seek(t) {
        this.offset = t;
        if (this.playing) this.start();
    }
    checkLoop() {
        if (this.playing && !loop && this.time >= this.duration) {
            this.pause();
            this.offset = 0;
        }
    }
    // Call with the time from before the loop changed
    loopChanged(at) {
        this.seek(at);
    }
    applyGains() {
        for (const [id, voice] of this.voices) {
            const volume = audible(id) ? settingsFor(id).volume : 0;
            voice.gain.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.01);
        }
    }
    destroy() {
        this.dead = true;
        this.wanted = false;
        this.stop();
        this.voices.clear();
        this.ctx.close();
        $("load-status").textContent = "";
    }
}

// ── Transport ───────────────────────────────────────────────────────────────

const duration = () => player?.duration || 0;

function listenTo(nextMix, nextMode, { keepTime = true } = {}) {
    const at = player && keepTime ? player.time : 0;
    const wasPlaying = !!player?.wanted && player.playing;
    const newMix = nextMix !== mixId;
    player?.destroy();
    player = null;
    mixId = nextMix;
    mode = nextMode === "stems" && ofKind("stem").length ? "stems" : "mix";
    checkSource.stems = ofKind("stem").map((f) => f.id).join();
    if (newMix) loop = null; // sections move around between mixes
    if (mixId) {
        player = mode === "stems" ? new StemPlayer(ofKind("stem")) : new MixPlayer(fileById(mixId));
        if (loop && loop.end > duration()) loop = null;
        player.seek(Math.min(at, duration()));
        if (wasPlaying) player.play();
    }
    renderMix();
}

// Stay on the open mix if it still exists, else go to the newest
function checkSource() {
    if (!mixes().some((m) => m.id === mixId)) listenTo(mixes()[0]?.id || "", "mix", { keepTime: false });
    else if (mode === "stems" && checkSource.stems !== ofKind("stem").map((f) => f.id).join()) listenTo(mixId, "stems");
}

function seek(t) {
    if (!player) return;
    t = Math.max(0, Math.min(t, duration()));
    if (loop && (t < loop.start || t >= loop.end)) setLoop(null);
    player.seek(t);
}

function setLoop(next) {
    const at = player?.time ?? 0;
    loop = next;
    if (loop) {
        loop.end = Math.min(loop.end, duration());
        if (loop.end - loop.start < 0.2) loop = null;
    }
    player?.loopChanged(loop && (at < loop.start || at >= loop.end) ? loop.start : at);
    renderLoop();
}

function togglePlay() {
    if (!player) return;
    if (player.wanted && (player.playing || player.ready)) player.pause();
    else player.play();
}

function tick() {
    if (player && track) {
        player.checkLoop();
        if (player.audio?.ended) player.wanted = false;
        const t = player.time;
        document.documentElement.style.setProperty("--play", duration() ? Math.min(1, t / duration()) : 0);
        const label = `${fmt(t)} / ${fmt(duration())}`;
        if ($("time").textContent !== label) $("time").textContent = label;
        const icon = player.playing ? "❚❚" : player.wanted ? "…" : "▶";
        if ($("play").textContent !== icon) {
            $("play").textContent = icon;
            $("play").setAttribute("aria-label", player.wanted ? "Pause" : "Play");
        }
        showBubble(t);
        if (composerTime === null && $("composer-time").textContent !== fmt(t)) $("composer-time").textContent = fmt(t);
    }
    requestAnimationFrame(tick);
}

// ── Stem mute / solo ────────────────────────────────────────────────────────

const settingsFor = (id) => ({ mute: false, solo: false, volume: 1, ...stemSettings[id] });
const anySolo = () => ofKind("stem").some((f) => settingsFor(f.id).solo);
const audible = (id) => (anySolo() ? settingsFor(id).solo : !settingsFor(id).mute);

function changeStems(change) {
    for (const f of ofKind("stem")) stemSettings[f.id] = { ...settingsFor(f.id), ...change(f) };
    store.set(`band-stems-${track.id}`, stemSettings);
    renderStems();
    if (mode === "stems") {
        player.applyGains();
        drawMain();
    } else listenTo(mixId, "stems"); // touching the stem mixer means you want to hear stems
}

// ── Rendering ───────────────────────────────────────────────────────────────

function drawPeaks(canvas, peaks, color, widthFraction = 1) {
    const ratio = devicePixelRatio || 1;
    const w = (canvas.width = Math.round(canvas.clientWidth * ratio));
    const height = (canvas.height = Math.round(canvas.clientHeight * ratio));
    if (!w || !peaks?.length) return;
    const g = canvas.getContext("2d");
    const max = Math.max(...peaks, 1);
    const usable = w * widthFraction;
    const bar = 3 * ratio;
    g.fillStyle = color;
    for (let x = 0; x < usable; x += bar) {
        const from = Math.floor((x / usable) * peaks.length);
        const to = Math.max(from + 1, Math.floor(((x + bar) / usable) * peaks.length));
        const size = Math.max(ratio, (Math.max(...peaks.slice(from, to)) / max) * height * 0.92);
        g.fillRect(x, (height - size) / 2, bar - ratio, size);
    }
}

function drawMain() {
    let peaks = [];
    if (mode === "stems") {
        peaks = Array(PEAKS).fill(0);
        for (const f of ofKind("stem")) {
            if (!audible(f.id) || !f.peaks?.length) continue;
            for (let i = 0; i < PEAKS; i++) {
                const at = Math.floor(((i / PEAKS) * duration() * f.peaks.length) / f.duration);
                peaks[i] += f.peaks[at] || 0;
            }
        }
    } else if (mixId) peaks = fileById(mixId).peaks;
    drawPeaks($("wave-canvas"), peaks, accent());
}

function drawStems() {
    const longest = Math.max(0, ...ofKind("stem").map((f) => f.duration));
    for (const canvas of document.querySelectorAll(".stem canvas")) {
        const f = fileById(canvas.dataset.id);
        if (f) drawPeaks(canvas, f.peaks, accent(), f.duration / longest);
    }
}

function renderLoop() {
    const region = $("loop-region");
    region.hidden = $("clear-loop").hidden = !loop;
    if (!loop) return;
    region.style.left = `${(loop.start / duration()) * 100}%`;
    region.style.width = `${((loop.end - loop.start) / duration()) * 100}%`;
    $("clear-loop").textContent = `⟲ ${fmt(loop.start)}–${fmt(loop.end)} ✕`;
}

const percent = (t) => (duration() ? Math.min(100, (t / duration()) * 100) : 0);
const markerLines = () => inMix(track.markers).map((m) => h("div", { className: "marker-line", style: `left:${percent(m.time)}%` }));
const hueOf = (name) => [...name].reduce((sum, ch) => (sum * 31 + ch.codePointAt(0)) % 360, 7);
const avatar = (tag, name, props = {}) =>
    h(tag, { textContent: [...name][0].toUpperCase(), ...props, className: `avatar ${props.className || ""}`, style: `background:hsl(${hueOf(name)} 45% 38%);${props.style || ""}` });

// Everything that depends on which mix is open
function renderMix() {
    renderPlayer();
    renderComments();
    renderStems();
}

function renderPlayer() {
    const mix = mixId && fileById(mixId);
    const all = mixes();
    $("versions").hidden = all.length < 2;
    $("versions").replaceChildren(...all.map((m) => {
        const open = live(track.comments).filter((c) => c.mixId === m.id && !c.done).length;
        return h("button", {
            className: m.id === mixId ? "on" : "", textContent: m.name + (open ? ` · ${open}` : ""),
            title: open ? plural(open, "open comment") : "", "aria-pressed": String(m.id === mixId),
            onclick: () => m.id !== mixId && listenTo(m.id, mode),
        });
    }));
    $("modes").hidden = !ofKind("stem").length;
    for (const m of ["mix", "stems"]) {
        $(`mode-${m}`).className = mode === m ? "on" : "";
        $(`mode-${m}`).setAttribute("aria-pressed", String(mode === m));
    }
    $("play").disabled = $("add-marker").disabled = !mix;
    for (const el of $("composer").elements) el.disabled = !mix;
    $("no-mix").hidden = !!mix;
    $("notes").hidden = $("tempo").hidden = !mix;
    $("tempo").textContent = mix?.bpm ? `${mix.bpm} BPM` : "Set tempo";
    if (mix) {
        $("notes-text").textContent = mix.description || "Add notes about this mix…";
        $("notes-text").className = mix.description ? "" : "dim";
    }

    const markers = inMix(track.markers);
    const total = duration();
    $("marker-strip").replaceChildren(
        ...markers.map((m, i) => {
            const end = markers[i + 1]?.time ?? total;
            return h("div", { className: "marker", style: `left:${percent(m.time)}%;max-width:${Math.max(0, percent(end) - percent(m.time))}%` },
                h("button", { textContent: m.name, title: `${m.name} (${fmt(m.time)})`, onclick: () => seek(m.time) }),
                h("button", { textContent: "⟲", title: `Loop ${m.name}`, "aria-label": `Loop ${m.name}`, onclick: () => { setLoop({ start: m.time, end }); player.play(); } }));
        }),
    );
    if (mix && !markers.length) $("marker-strip").append(h("span", { className: "dim", textContent: "No markers yet" }));
    $("marker-lines").replaceChildren(...markerLines());
    $("edit-markers").hidden = !markers.length;
    const other = all.find((m) => m.id !== mixId && live(track.markers).some((k) => k.mixId === m.id));
    $("copy-markers").hidden = !!markers.length || !other;
    if (other) {
        $("copy-markers").textContent = `Copy markers from ${other.name}`;
        $("copy-markers").onclick = () => edit({ op: "copyMarkers", from: other.id, to: mixId });
    }

    $("pins").replaceChildren(
        ...inMix(track.comments).map((c) => avatar("button", c.by, {
            className: `pin${c.done ? " done" : ""}`,
            style: `left:${percent(c.time)}%`,
            "aria-label": `Comment by ${c.by} at ${fmt(c.time)}: ${c.text}`,
            onclick: () => goToComment(c),
            onpointerenter: (e) => e.pointerType === "mouse" && (hovered = c.id),
            onpointerleave: () => (hovered = null),
        })),
    );
    bubbleFor = null;
    renderLoop();
    drawMain();
}

// Like SoundCloud: a comment pops up under its avatar as playback reaches it
let hovered = null;
let bubbleFor = null;
function showBubble(t) {
    const list = inMix(track.comments);
    const c = list.find((x) => x.id === hovered) || list.filter((x) => !x.done && t >= x.time && t < x.time + 5).pop();
    const key = c ? c.id : "";
    if (key === bubbleFor) return;
    bubbleFor = key;
    const bubble = $("bubble");
    bubble.style.visibility = c ? "visible" : "hidden";
    if (!c) return;
    bubble.replaceChildren(h("b", { textContent: c.by }), ` ${c.text}`);
    // Slides from left- to right-aligned so it never runs off either edge
    bubble.style.left = `${percent(c.time)}%`;
    bubble.style.transform = `translateX(-${percent(c.time)}%)`;
}

function goToComment(c) {
    seek(c.time);
    const el = document.querySelector(`[data-comment="${c.id}"]`);
    el?.classList.add("flash");
    setTimeout(() => el?.classList.remove("flash"), 1200);
}

function renderComments() {
    $("comments").replaceChildren(
        ...inMix(track.comments).map((c) => {
            const el = h("div", { className: `item comment${c.done ? " done" : ""}` },
                avatar("span", c.by),
                h("div", { className: "grow" },
                    h("div", { className: "dim" }, `${c.by} at `, h("button", { className: "link time", textContent: fmt(c.time), title: "Jump here", onclick: () => goToComment(c) }), ` · ${fmtDate(c.createdAt)}`),
                    h("p", { textContent: c.text })),
                h("div", { className: "row" },
                    h("button", { className: "quiet", textContent: c.done ? "Reopen" : "Done", onclick: () => edit({ op: "update", type: "comments", id: c.id, fields: { done: !c.done } }) }),
                    h("button", { className: "quiet", textContent: "Edit", onclick: () => editComment(c) }),
                    h("button", { className: "quiet", textContent: "Delete", onclick: () => remove("comments", c, "Comment") })));
            el.dataset.comment = c.id;
            return el;
        }),
    );
}

function fileActions(f) {
    return h("div", { className: "row stem-actions" },
        h("a", {
            href: f.downloadUrl, textContent: "Download", className: "dim",
            onclick: (e) => (e.currentTarget.href = fileById(f.id).downloadUrl), // latest signed URL
        }),
        h("button", { className: "quiet", textContent: "Edit", onclick: () => editFile(f) }),
        h("button", { className: "quiet", textContent: "Delete", onclick: () => remove("files", f, f.name) }));
}

function renderStems() {
    const stems = ofKind("stem");
    $("stems").replaceChildren(
        ...stems.map((f) => {
            const s = settingsFor(f.id);
            const toggle = (key, label, word) =>
                h("button", {
                    className: s[key] ? "on" : "", textContent: label, title: word,
                    "aria-label": `${word} ${f.name}`, "aria-pressed": String(s[key]),
                    onclick: () => changeStems((o) => (o.id === f.id ? { [key]: !s[key] } : {})),
                });
            const canvas = h("canvas");
            canvas.dataset.id = f.id;
            return h("div", { className: `item stem${audible(f.id) ? "" : " silent"}` },
                h("div", { className: "toggles" }, toggle("mute", "M", "Mute"), toggle("solo", "S", "Solo")),
                h("div", { className: "name" },
                    h("div", {}, f.name + " ", f.status !== "final" && h("span", { className: `badge ${f.status}`, textContent: STATUS[f.status] })),
                    f.description && h("div", { className: "dim", textContent: f.description })),
                h("div", { className: "stem-wave" }, canvas, ...markerLines(), h("div", { className: "playhead" })),
                h("div", { className: "row stem-actions" },
                    h("input", {
                        type: "range", min: 0, max: 1, step: 0.01, value: s.volume, "aria-label": `Volume of ${f.name}`,
                        oninput: (e) => {
                            stemSettings[f.id] = { ...settingsFor(f.id), volume: Number(e.target.value) };
                            store.set(`band-stems-${track.id}`, stemSettings);
                            if (mode === "stems") player.applyGains();
                        },
                    }),
                    fileActions(f)));
        }),
    );
    if (!stems.length) $("stems").append(h("p", { className: "empty", textContent: mixId ? `Up to ${MAX_STEMS} MP3 or M4A stems for this mix, all bounced from the same start point.` : "Add a mix first, then its stems." }));

    const mix = mixId && fileById(mixId);
    $("stems-heading").textContent = mix && mixes().length > 1 ? `Stems for ${mix.name}` : "Stems";
    $("add-stems").disabled = !mix;
    $("mute-placeholders").hidden = !stems.some((f) => f.status === "placeholder");
    $("reset-stems").hidden = !stems.some((f) => settingsFor(f.id).mute || settingsFor(f.id).solo);

    const lengths = stems.map((f) => f.duration);
    const uneven = stems.length > 1 && Math.max(...lengths) - Math.min(...lengths) > 0.5;
    $("stem-warning").hidden = !uneven;
    $("stem-warning").textContent = "These stems have different lengths. If they sound out of time, bounce them again from the same start point.";
    drawStems();
}

function renderFiles() {
    const row = (f) => h("div", { className: "item row" },
        h("div", { className: "grow" },
            f.name + " ",
            h("span", { className: "dim", textContent: `${fmtSize(f.size)} · ${f.by} · ${fmtDate(f.createdAt)}` }),
            f.description && h("p", { className: "dim", textContent: f.description })),
        f.kind === "file" && /\.(pdf|png|jpe?g|txt|mp3|m4a)$/i.test(f.filename) &&
            h("a", { href: f.url, target: "_blank", rel: "noopener", className: "dim", textContent: "Open", onclick: (e) => (e.currentTarget.href = fileById(f.id).url) }),
        fileActions(f));
    $("mixes").replaceChildren(...mixes().map(row));
    if (!mixes().length) $("mixes").append(h("p", { className: "empty", textContent: "MP3 or M4A. Each mix keeps its own stems, markers, comments and notes." }));
    const files = ofKind("file").reverse();
    $("files").replaceChildren(...files.map(row));
    if (!files.length) $("files").append(h("p", { className: "empty", textContent: "PDFs, charts, WAVs, whole sessions. Zip session folders first." }));

    const gone = track.files.filter((f) => f.deletedAt);
    $("deleted").hidden = !gone.length;
    $("deleted-list").replaceChildren(...gone.map((f) =>
        h("div", { className: "item row" },
            h("span", { className: "grow", textContent: `${f.name} (${f.kind}, deleted by ${f.deletedBy})` }),
            h("button", { textContent: "Restore", onclick: () => edit({ op: "restore", type: "files", id: f.id }) }))));
}

function renderNames() {
    $("names").replaceChildren(...[...track.names].reverse().map((n, i) =>
        h("div", { className: "item row" },
            h("span", { className: "grow", textContent: n.title }),
            h("span", { className: "dim", textContent: `${i === 0 ? "Current · " : ""}${n.by}, ${new Date(n.at).toLocaleDateString(undefined, { dateStyle: "medium" })}` }))));
}

function renderLyrics() {
    const dirty = lyricsBase && $("lyrics").value !== lyricsBase.text;
    if (!dirty) {
        lyricsBase = track.lyrics;
        if ($("lyrics").value !== lyricsBase.text) $("lyrics").value = lyricsBase.text;
    }
    lyricsChanged();
}
function lyricsChanged() {
    $("save-lyrics").hidden = $("lyrics").value === lyricsBase.text;
    const versions = track.lyrics.rev ? [...track.lyricsHistory, track.lyrics].reverse() : [];
    $("lyrics-by").textContent = versions.length ? `Version ${track.lyrics.rev} · ${track.lyrics.by}, ${fmtDate(track.lyrics.updatedAt)}` : "";
    $("lyrics-history").hidden = versions.length < 2;
    $("lyrics-versions").replaceChildren(...versions.slice(1).map((v) =>
        h("div", { className: "item row" },
            h("span", { className: "grow", textContent: `Version ${v.rev} · ${v.by}, ${new Date(v.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` }),
            h("button", { textContent: "View", onclick: () => viewLyrics(v.rev) }))));
}

function applyTrack(next) {
    if (!track || track.id !== next.id || next.rev < track.rev) return;
    // The project can change without the track changing
    const version = (t) => [t.rev, t.project?.id, t.project?.rev].join();
    const changed = version(next) !== version(track);
    track = next; // always, to pick up fresh signed URLs
    if (changed) renderTrack();
}

function renderTrack() {
    document.title = track.title;
    $("title").textContent = track.title;
    $("crumb").textContent = track.project?.title || "";
    $("crumb").href = track.project ? `#${code}/project/${track.project.id}` : `#${code}`;
    $("track-colours").hidden = !track.artwork;
    applyTheme(track.artwork || track.project?.artwork);
    const before = player;
    checkSource();
    if (player === before) renderMix(); // else listenTo() has just done it
    renderLyrics();
    renderFiles();
    renderNames();
}

// ── Edits ───────────────────────────────────────────────────────────────────

async function edit(op) {
    const id = track.id;
    try {
        applyTrack(await call(`tracks/${id}/edit`, op));
        return true;
    } catch (err) {
        toast(err.message);
        if (track?.id === id) renderTrack(); // put controls back to what's saved
        return false;
    }
}

async function remove(type, item, label) {
    if (await edit({ op: "delete", type, id: item.id }))
        toast(`${label} deleted`, { label: "Undo", run: () => edit({ op: "restore", type, id: item.id }) });
}

async function editFile(f) {
    const answer = await ask("Edit", [{ fields: [
        { name: "name", label: "Name", value: f.name, required: true },
        { name: "description", label: f.kind === "mix" ? "Notes about this mix" : "Description", value: f.description, long: true },
        ...(f.kind === "stem" ? [{ name: "status", label: "Is this the real part?", value: f.status, options: STATUS }] : []),
    ] }]);
    if (answer) edit({ op: "update", type: "files", id: f.id, fields: answer[0] });
}

async function editComment(c) {
    const answer = await ask("Edit comment", [{ fields: [{ name: "text", label: `At ${fmt(c.time)}`, value: c.text, long: true, required: true }] }]);
    if (answer) edit({ op: "update", type: "comments", id: c.id, fields: answer[0] });
}

async function editMarkers() {
    const markers = inMix(track.markers);
    const at = player.time;
    const answers = await ask("Markers", markers.map((m) => ({ heading: fmt(m.time), fields: [
        { name: "name", label: "Name", value: m.name, required: true },
        { name: "where", label: "Position", options: { keep: `Keep at ${fmt(m.time)}`, move: `Move to ${fmt(at)} (current position)`, delete: "Delete this marker" } },
    ] })));
    for (const [i, { name, where }] of (answers || []).entries()) {
        const m = markers[i];
        if (where === "delete") await remove("markers", m, "Marker");
        else if (where === "move" || name !== m.name)
            await edit({ op: "update", type: "markers", id: m.id, fields: { name, ...(where === "move" && { time: at }) } });
    }
}

// The composer's time freezes at the moment you start typing
let composerTime = null;

async function addComment() {
    const text = $("composer-text").value.trim();
    if (!text || !player) return $("composer-text").focus();
    if (await edit({ op: "add", type: "comments", fields: { text, time: composerTime ?? player.time, mixId } })) {
        $("composer-text").value = "";
        composerTime = null;
    }
}

async function addMarker() {
    const time = player.time; // where you were when you pressed it
    const mix = mixId;
    const answer = await ask(`Marker at ${fmt(time)}`, [{ fields: [{ name: "name", label: "Name", placeholder: "e.g. Verse, Chorus", required: true, suggest: SECTIONS }] }], "Add marker");
    if (answer) edit({ op: "add", type: "markers", fields: { name: answer[0].name, time, mixId: mix } });
}

async function editNotes() {
    const mix = fileById(mixId);
    const answer = await ask(`Notes on ${mix.name}`, [{ fields: [{ name: "description", label: "Where parts came from, what's a placeholder, what changed…", value: mix.description, long: true }] }]);
    if (answer) edit({ op: "update", type: "files", id: mix.id, fields: answer[0] });
}

async function editTempo() {
    const mix = fileById(mixId);
    const answer = await ask(`Tempo of ${mix.name}`, [{ fields: [{ name: "bpm", label: "BPM (leave empty for none)", value: mix.bpm, number: true, min: 20, max: 400 }] }]);
    if (answer) edit({ op: "update", type: "files", id: mix.id, fields: { bpm: answer[0].bpm ? Number(answer[0].bpm) : null } });
}

async function viewLyrics(rev) {
    try {
        const old = await call(`tracks/${track.id}/lyrics/${rev}`);
        const answer = await ask(`Lyrics, version ${rev}`, [{ fields: [{ name: "text", label: `${old.by}, ${fmtDate(old.updatedAt)}`, value: old.text, long: true, readOnly: true }] }], "Restore this version");
        if (!answer || (unsavedLyrics() && !confirm("This replaces your unsaved changes. Carry on?"))) return;
        $("lyrics").value = old.text;
        await saveLyrics(); // as a new version, so nothing is lost
    } catch (err) {
        toast(err.message);
    }
}

// Colours for a track's or project's own artwork. `path` is e.g. "tracks/<id>".
async function editColours(path, artwork, done) {
    const answer = await ask("Artwork colours", [{ fields: [
        { name: "accent", label: "Accent", value: artwork.accent, color: true },
        { name: "panel", label: "Panels (kept dark so text stays readable)", value: artwork.panel, color: true },
        { name: "art", label: "Artwork", options: { keep: "Keep", remove: "Remove" } },
    ] }]);
    if (!answer) return;
    const { art, ...colours } = answer[0];
    try {
        done(await call(`${path}/edit`, art === "remove" ? { op: "removeArtwork" } : { op: "theme", ...readable(colours) }));
    } catch (err) {
        toast(err.message);
    }
}

// Shrinks the image, works out its colours, then uploads it
async function setArtwork(path, file, done) {
    let blob, colours;
    try {
        const image = await createImageBitmap(file);
        const scale = Math.min(1, 1400 / Math.max(image.width, image.height));
        const canvas = h("canvas", { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
        const g = canvas.getContext("2d");
        g.fillStyle = "#000"; // behind transparent images
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.drawImage(image, 0, 0, canvas.width, canvas.height);
        colours = paletteFrom(canvas);
        blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    } catch {
        return toast("Your browser can't read that image. Try a JPEG or PNG.");
    }
    startUpload(path, blob, { kind: "artwork", name: "Artwork", ...colours }, done);
}

async function saveLyrics() {
    const id = track.id;
    const text = $("lyrics").value;
    if (text === lyricsBase.text) return;
    const save = (baseRev) => call(`tracks/${id}/edit`, { op: "lyrics", text, baseRev });
    try {
        let next;
        try {
            next = await save(lyricsBase.rev);
        } catch (err) {
            if (err.status !== 409) throw err;
            const latest = await call(`tracks/${id}`);
            const ok = confirm(`${err.message}.\n\nTheir version:\n\n${latest.lyrics.text.slice(0, 1500)}\n\nReplace it with yours?`);
            if (!ok) return;
            next = await save(latest.lyrics.rev);
        }
        if (track?.id !== id) return;
        lyricsBase = next.lyrics;
        applyTrack(next);
        lyricsChanged();
    } catch (err) {
        toast(err.message);
    }
}

// ── Uploads ─────────────────────────────────────────────────────────────────

let activeUploads = 0;
let uploadQueue = Promise.resolve();

const analysed = new WeakMap(); // stems are read once to check, not again to upload
async function analyse(file) {
    if (analysed.has(file)) return analysed.get(file);
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const audio = await new Offline(1, 1, 22050).decodeAudioData(await file.arrayBuffer());
    const data = audio.getChannelData(0);
    const peaks = [];
    for (let i = 0; i < PEAKS; i++) {
        let max = 0;
        const end = Math.floor(((i + 1) * data.length) / PEAKS);
        for (let j = Math.floor((i * data.length) / PEAKS); j < end; j++) max = Math.max(max, Math.abs(data[j]));
        peaks.push(Math.round(Math.min(1, max) * 100));
    }
    const result = { duration: audio.duration, peaks };
    analysed.set(file, result);
    return result;
}

function putPart(url, blob, onProgress, signal) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest(); // fetch can't report upload progress
        xhr.open("PUT", url);
        xhr.upload.onprogress = (e) => onProgress(e.loaded);
        xhr.onload = () => (xhr.status === 200 ? resolve(xhr.getResponseHeader("etag")) : reject(new Error(`HTTP ${xhr.status}`)));
        xhr.onerror = () => reject(new Error("Connection lost"));
        xhr.onabort = () => reject(new Error("Cancelled"));
        signal.addEventListener("abort", () => xhr.abort());
        xhr.send(blob);
    });
}

// Uploads in parts, several at once, retrying each part by itself. If it still
// fails, "Retry" carries on from the parts that already made it.
function startUpload(path, file, meta, done) {
    const status = h("div", { className: "dim", textContent: "Waiting…" });
    const bar = h("progress", { max: 1, value: 0 });
    const button = h("button", { className: "quiet", textContent: "Cancel" });
    const row = h("div", { className: "upload" }, h("div", { className: "row" }, h("span", { className: "grow", textContent: meta.name }), button), bar, status);
    $("uploads").append(row);

    const abort = new AbortController();
    const base = `${path}/uploads`;
    let session = null;
    let audio = null;
    const etags = new Map();
    const loaded = new Map();
    const cancelled = () => abort.signal.aborted;

    async function sendPart(n) {
        const blob = file.slice((n - 1) * session.partSize, n * session.partSize);
        for (let attempt = 1; ; attempt++) {
            try {
                const { url } = await call(`${base}/${session.fileId}/part`, { uploadId: session.uploadId, n });
                if (cancelled()) throw new Error("Cancelled");
                const etag = await putPart(url, blob, (bytes) => {
                    loaded.set(n, bytes);
                    const sent = [...loaded.values()].reduce((a, b) => a + b, 0);
                    bar.value = file.size ? sent / file.size : 1;
                    status.textContent = `${fmtSize(sent)} of ${fmtSize(file.size)}`;
                }, abort.signal);
                etags.set(n, etag);
                return;
            } catch (err) {
                loaded.delete(n);
                if (cancelled() || attempt >= 6) throw err;
                status.textContent = "Connection trouble, retrying…";
                await sleep(Math.min(30000, 1000 * 2 ** attempt));
                if (cancelled()) throw err;
            }
        }
    }

    async function run() {
        if (cancelled()) return;
        activeUploads++;
        button.textContent = "Cancel";
        button.onclick = cancel;
        try {
            if ((meta.kind === "mix" || meta.kind === "stem") && !audio) {
                status.textContent = "Reading audio…";
                audio = await analyse(file).catch(() => {
                    throw new Error("Your browser can't read this audio file");
                });
            }
            session ||= await call(base, { size: file.size, kind: meta.kind, mixId: meta.mixId });
            const count = Math.max(1, Math.ceil(file.size / session.partSize));
            const todo = Array.from({ length: count }, (_, i) => i + 1).filter((n) => !etags.has(n));
            const worker = async () => {
                while (todo.length && !cancelled()) await sendPart(todo.shift());
            };
            const results = await Promise.allSettled([worker(), worker(), worker()]);
            const failed = results.find((r) => r.status === "rejected");
            if (failed) throw failed.reason;
            if (cancelled()) throw new Error("Cancelled");
            button.hidden = true; // too late to cancel
            status.textContent = "Finishing…";
            const parts = [...etags].sort((a, b) => a[0] - b[0]).map(([n, etag]) => ({ n, etag }));
            done(await call(`${base}/${session.fileId}/complete`, {
                uploadId: session.uploadId, parts, file: { ...meta, ...audio, filename: file.name, size: file.size },
            }));
            row.remove();
            toast(`${meta.name} uploaded`);
        } catch (err) {
            if (cancelled()) return;
            status.textContent = `Failed: ${err.message}`;
            button.hidden = false;
            button.textContent = "Dismiss";
            const retry = h("button", { textContent: "Retry", onclick: () => { retry.remove(); run(); } });
            button.before(retry);
        } finally {
            activeUploads--;
        }
    }
    function cancel() {
        abort.abort();
        row.remove();
        if (session) call(`${base}/${session.fileId}/abort`, { uploadId: session.uploadId }).catch(() => {});
    }
    button.onclick = cancel;
    if (meta.kind === "artwork") run(); // small, so don't wait behind a huge session
    else uploadQueue = uploadQueue.then(run); // one file at a time, in order
}

// "songname - Guitar 1.mp3" (how Logic names stems) → "Guitar 1"
const trackName = (filename) => filename.replace(/\.[^.]+$/, "").split(" - ").pop();

// Encoders can add a few hundredths of a second of silence; more means a different bounce
const LENGTH_TOLERANCE = 0.1;

const explainStems = () =>
    ask("Add stems", [], "Choose files",
        `Stems need to be exactly the same length as the mix, "${fileById(mixId).name}" (${fmtExact(fileById(mixId).duration)}), or they'll play out of time.\n\nBounce every stem from the same start and end point as the mix, even if a part is silent for most of it. MP3 or M4A.`);

// Says what's wrong and returns false if any stem doesn't match its mix
async function stemsMatch(files, mix) {
    const wrong = [];
    toast("Checking lengths…");
    for (const f of files) {
        const audio = await analyse(f).catch(() => null);
        if (!audio) wrong.push(`${f.name}: your browser can't read this file`);
        else if (Math.abs(audio.duration - mix.duration) > LENGTH_TOLERANCE) wrong.push(`${f.name}: ${fmtExact(audio.duration)}`);
    }
    $("toast").hidden = true;
    if (!wrong.length) return true;
    await ask("These stems don't match the mix", [], "OK",
        `"${mix.name}" is ${fmtExact(mix.duration)} long, but:\n\n${wrong.join("\n")}\n\nNothing was uploaded. Bounce them again from the same start and end point as the mix. If they belong to a different version, add that mix first.`);
    return false;
}

async function addFiles(kind, files) {
    if (!files.length) return;
    if (kind !== "file") {
        const bad = files.find((f) => !/\.(mp3|m4a)$/i.test(f.name));
        if (bad) return toast(`${bad.name}: mixes and stems need to be MP3 or M4A. WAVs can go in Files & sessions.`);
    }
    const room = MAX_STEMS - ofKind("stem").length;
    if (kind === "stem" && files.length > room) return toast(`There's room for ${plural(Math.max(0, room), "more stem")} (${MAX_STEMS} max per mix).`);
    const path = `tracks/${track.id}`;
    const forMix = kind === "stem" ? mixId : undefined;
    if (kind === "stem") {
        if (!forMix) return toast("Add a mix first, then its stems.");
        if (!(await stemsMatch(files, fileById(forMix))) || track?.id !== path.slice(7)) return;
    }
    const answers = await ask({ mix: "Add mix", stem: "Add stems", file: "Add files" }[kind], files.map((f) => ({
        heading: `${f.name} (${fmtSize(f.size)})`,
        fields: [
            { name: "name", label: "Name", required: true, value: kind === "file" ? f.name : trackName(f.name) },
            kind === "mix"
                ? { name: "description", label: "Notes about this mix (optional)", long: true, placeholder: "e.g. drums from the original recordings, bass is a placeholder" }
                : { name: "description", label: "Description (optional)" },
        ],
    })), "Upload");
    answers?.forEach((meta, i) => startUpload(path, files[i], { ...meta, kind, mixId: forMix }, (next) => {
        applyTrack(next);
        // Show a mix you've just added
        if (kind === "mix" && track?.id === next.id) listenTo(mixes()[0].id, "mix", { keepTime: false });
    }));
}

// ── Pages ───────────────────────────────────────────────────────────────────

const show = (id) => ["missing", "band-view", "track-view"].forEach((v) => ($(v).hidden = v !== id));

const thumb = (artwork) => (artwork ? h("img", { src: artwork.url, alt: "", loading: "lazy" }) : h("span", { className: "no-art", textContent: "♪" }));

// The band's front page, or one project when `project` is set
function renderList(band) {
    $("band-name").textContent = band.name;
    if (track) return;
    document.title = project?.title || band.name;
    applyTheme(project?.artwork);
    $("project-head").hidden = !project;
    $("projects-section").hidden = !!project;
    if (project) {
        $("project-title").textContent = project.title;
        $("project-colours").hidden = !project.artwork;
        $("delete-project").textContent = project.deletedAt ? "Restore" : "Delete";
    }
    const projects = live(band.projects);
    // Tracks of a deleted project show up as loose tracks, never hidden
    const parent = (t) => projects.find((p) => p.id === t.projectId);
    const shown = band.tracks.filter((t) => (project ? t.projectId === project.id : !parent(t)));
    const inProject = (p) => band.tracks.filter((t) => t.projectId === p.id).length;

    $("projects").replaceChildren(...projects.map((p) =>
        h("a", { className: "project-card", href: `#${code}/project/${p.id}` }, thumb(p.artwork),
            h("div", { textContent: p.title }), h("div", { className: "dim", textContent: plural(inProject(p), "track") }))));
    if (!projects.length) $("projects").append(h("p", { className: "empty", textContent: "Group tracks into an album, EP or project." }));

    const card = (t) => h("a", { className: "track-card", href: `#${code}/${t.id}` },
        t.artwork && thumb(t.artwork),
        h("div", { className: "grow" },
            h("div", { textContent: t.title }),
            h("div", { className: "dim", textContent: [
                `Updated ${fmtDate(t.updatedAt)}`,
                t.mixes && (t.mixes === 1 ? "1 mix" : `${t.mixes} mixes`),
                t.files && plural(t.files, "file"),
                t.comments && plural(t.comments, "open comment"),
            ].filter(Boolean).join(" · ") })));
    $("tracks-heading").textContent = project ? "Tracks" : "Loose tracks & ideas";
    $("tracks").replaceChildren(...shown.map(card));
    if (!shown.length) $("tracks").append(h("p", { className: "empty", textContent: "No tracks here yet." }));
    const goneProjects = project ? [] : band.projects.filter((p) => p.deletedAt);
    if (goneProjects.length)
        $("tracks").append(h("details", {}, h("summary", { textContent: `Deleted projects (${goneProjects.length})` }),
            ...goneProjects.map((p) => h("a", { className: "track-card", href: `#${code}/project/${p.id}` }, p.title))));
}

async function reloadList() {
    const id = project?.id;
    try {
        const band = await call("band");
        if (project?.id !== id) return;
        if (id) project = band.projects.find((p) => p.id === id) || project;
        renderList(band);
    } catch (err) {
        toast(err.message);
    }
}

async function editProject(op) {
    try {
        await call(`projects/${project.id}/edit`, op);
        await reloadList();
        return true;
    } catch (err) {
        toast(err.message);
    }
}

async function refresh() {
    const id = track?.id;
    if (!id) return code && !$("band-view").hidden ? reloadList() : undefined;
    try {
        applyTrack(await call(`tracks/${id}`));
    } catch {} // offline for a moment; the next poll will catch up
}

let currentHash = "";
const unsavedLyrics = () => track && lyricsBase && $("lyrics").value !== lyricsBase.text;

async function navigate() {
    if (location.hash === currentHash) return;
    if (unsavedLyrics() && !confirm("Leave without saving your lyrics?")) {
        history.replaceState(null, "", currentHash);
        return;
    }
    const hash = (currentHash = location.hash);
    const [nextCode = "", ...rest] = hash.slice(1).split("/");
    const projectId = rest[0] === "project" ? rest[1] : null;
    const trackId = projectId ? null : rest[0];
    code = nextCode;
    player?.destroy();
    player = track = project = loop = lyricsBase = composerTime = hovered = null;
    mixId = "";
    mode = "mix";
    $("composer-text").value = $("lyrics").value = "";
    $("band-name").href = `#${code}`;
    try {
        if (!code) throw new Error("No code");
        const [band, opened] = await Promise.all([call("band"), trackId ? call(`tracks/${trackId}`) : null]);
        if (hash !== currentHash) return; // moved on while loading
        if (projectId) {
            project = band.projects.find((p) => p.id === projectId);
            if (!project) throw Object.assign(new Error("Not found"), { status: 404 });
        }
        track = opened;
        renderList(band);
        show(track ? "track-view" : "band-view"); // before rendering, so canvases have a size
        if (track) {
            stemSettings = store.get(`band-stems-${track.id}`) || {};
            renderTrack();
        }
        scrollTo(0, 0);
        if (!me.name) askMe();
    } catch (err) {
        if (hash !== currentHash) return;
        track = project = null;
        applyTheme(null);
        $("missing").textContent = err.status === 404 || !code ? "Nothing here" : "Couldn't load. Check your connection and reload.";
        show("missing");
    }
}

// ── Wiring ──────────────────────────────────────────────────────────────────

$("me").onclick = askMe;
$("play").onclick = togglePlay;
$("clear-loop").onclick = () => setLoop(null);
$("mode-mix").onclick = () => mode !== "mix" && listenTo(mixId, "mix");
$("mode-stems").onclick = () => mode !== "stems" && listenTo(mixId, "stems");
$("edit-notes").onclick = editNotes;
$("tempo").onclick = editTempo;
$("mute-placeholders").onclick = () => changeStems((f) => ({ mute: f.status === "placeholder" || settingsFor(f.id).mute, solo: false }));
$("reset-stems").onclick = () => changeStems(() => ({ mute: false, solo: false }));
$("save-lyrics").onclick = saveLyrics;
$("lyrics").oninput = lyricsChanged;

async function create(type, form, extra, path) {
    try {
        const made = await call(type, { title: form.elements.title.value, ...extra });
        form.reset();
        location.hash = `${code}/${path}${made.id}`;
    } catch (err) {
        toast(err.message);
    }
}
$("new-track").onsubmit = (e) => {
    e.preventDefault();
    create("tracks", e.target, { projectId: project?.id }, "");
};
$("new-project").onsubmit = (e) => {
    e.preventDefault();
    create("projects", e.target, {}, "project/");
};
$("rename-project").onclick = async () => {
    const answer = await ask("Rename project", [{ fields: [{ name: "title", label: "Title", value: project.title, required: true }] }]);
    if (answer) editProject({ op: "rename", title: answer[0].title });
};
$("delete-project").onclick = async () => {
    if (project.deletedAt) return editProject({ op: "restore" });
    if (!confirm(`Delete the project "${project.title}"? Its tracks are kept, and you can restore it from the band page.`)) return;
    if (await editProject({ op: "delete" })) location.hash = code;
};
$("project-colours").onclick = () => editColours(`projects/${project.id}`, project.artwork, reloadList);
$("track-colours").onclick = () => editColours(`tracks/${track.id}`, track.artwork, applyTrack);
$("rename").onclick = async () => {
    const id = track.id;
    const band = await call("band").catch(() => null);
    if (!band) return toast("Couldn't load your projects, try again");
    const now = track.project?.id || "";
    const options = { none: "No project", ...Object.fromEntries(live(band.projects).map((p) => [`p${p.id}`, p.title])) };
    const answer = await ask("Edit track", [{ fields: [
        { name: "title", label: "Title", value: track.title, required: true },
        { name: "where", label: "Project", value: now ? `p${now}` : "none", options },
    ] }]);
    if (!answer || track?.id !== id) return;
    const { title, where } = answer[0];
    const next = where === "none" ? "" : where.slice(1);
    if (title !== track.title && !(await edit({ op: "rename", title }))) return;
    if (next !== now) edit({ op: "move", projectId: next || null });
};

$("composer-text").oninput = (e) => {
    if (!e.target.value) composerTime = null;
    else if (composerTime === null) composerTime = player?.time ?? 0;
};
$("composer-time").onclick = () => {
    composerTime = $("composer-text").value ? player.time : null;
    $("composer-time").textContent = fmt(player.time);
};
// With a keyboard, Enter posts and Shift+Enter starts a new line
$("composer-text").onkeydown = (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing || isPhone) return;
    e.preventDefault();
    $("composer").requestSubmit();
};
$("composer").onsubmit = (e) => {
    e.preventDefault();
    addComment();
};
$("edit-markers").onclick = editMarkers;
$("add-marker").onclick = addMarker;

// Waveform: click to seek, drag to loop
let drag = null;
const timeAt = (e) => {
    const box = $("wave").getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * duration();
};
$("wave").onpointerdown = (e) => {
    if (!player || e.button) return;
    drag = { x: e.clientX, from: timeAt(e), moved: false };
    $("wave").setPointerCapture(e.pointerId);
};
$("wave").onpointermove = (e) => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x) > 8) drag.moved = true;
    if (!drag.moved) return;
    const [start, end] = [drag.from, timeAt(e)].sort((a, b) => a - b);
    const region = $("loop-region");
    region.hidden = false;
    region.style.left = `${(start / duration()) * 100}%`;
    region.style.width = `${((end - start) / duration()) * 100}%`;
};
$("wave").onpointerup = (e) => {
    if (!drag) return;
    const { from, moved } = drag;
    drag = null;
    if (!moved) return seek(from);
    const [start, end] = [from, timeAt(e)].sort((a, b) => a - b);
    setLoop({ start, end });
};
$("wave").onpointercancel = () => {
    drag = null;
    renderLoop();
};

// File picking and dropping
let pickKind = "file";
for (const button of document.querySelectorAll("[data-add]")) {
    button.onclick = async () => {
        if (button.dataset.add === "stem" && !(await explainStems())) return;
        pickKind = button.dataset.add;
        $("picker").accept = { file: "", artwork: "image/*" }[pickKind] ?? ".mp3,.m4a,audio/mpeg,audio/mp4";
        $("picker").multiple = pickKind !== "artwork";
        $("picker").value = "";
        $("picker").click();
    };
}
$("picker").onchange = () => pick(pickKind, [...$("picker").files]);
function pick(kind, files) {
    if (kind !== "artwork") return addFiles(kind, files);
    if (!files.length) return;
    if (track) setArtwork(`tracks/${track.id}`, files[0], applyTrack);
    else if (project) setArtwork(`projects/${project.id}`, files[0], () => !track && reloadList());
}
for (const section of document.querySelectorAll("[data-drop]")) {
    section.ondragover = () => section.classList.add("dropping");
    section.ondragleave = (e) => {
        if (!section.contains(e.relatedTarget)) section.classList.remove("dropping");
    };
    section.ondrop = (e) => {
        section.classList.remove("dropping");
        const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.());
        if (entries.some((entry) => entry?.isDirectory)) return toast("That's a folder. Zip it first, then add the zip.");
        pick(section.dataset.drop, [...e.dataTransfer.files]);
    };
}
// A near miss shouldn't make the browser open the file and leave the page
for (const type of ["dragover", "drop"]) addEventListener(type, (e) => e.preventDefault());

addEventListener("keydown", (e) => {
    if (!player || $("ask").open || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest("input, textarea, select, button, a, summary")) return;
    if (e.key === " ") togglePlay();
    else if (e.key === "ArrowLeft") seek(player.time - 5);
    else if (e.key === "ArrowRight") seek(player.time + 5);
    else return;
    e.preventDefault();
});
addEventListener("beforeunload", (e) => {
    if (activeUploads || unsavedLyrics()) e.preventDefault();
});
addEventListener("resize", () => {
    if (!track) return;
    drawMain();
    drawStems();
});
addEventListener("hashchange", navigate);
document.addEventListener("visibilitychange", () => !document.hidden && refresh());
setInterval(() => !document.hidden && refresh(), POLL_MS);

showMe();
navigate();
if (!location.hash) show("missing");
requestAnimationFrame(tick);
