// projects.js — shared band workspace (projects.html). Vanilla JS, no build step.
// Talks to the API in projects/api.mjs; file bytes go straight to signed URLs.
"use strict";

// The local server (which always has a port) has its own API; the live site uses the
// address in projects.html
const API = location.port ? "/api/" : document.querySelector("meta[name=projects-api]").content;
const POLL_MS = 15000;
const PEAKS = 600;
const MAX_STEMS = 8;
const STATUS = { final: "Final", placeholder: "Placeholder" };
const KIND_NAMES = { mix: "Mix", stem: "Part", file: "File" };
const SECTIONS = ["Intro", "Verse", "Pre-chorus", "Chorus", "Bridge", "Breakdown", "Solo", "Outro"];
// Stored as emoji, shown as icons: [icon, label, colour]. Only the heart can be added
// now; the others are here for reactions people have already left
const REACTIONS = {
    "🔥": ["flame", "Fire", "#ff9b51"],
    "❤️": ["heart", "Love it", "#ff7d9c"],
    "👏": ["thumb", "Nice playing", "#7ee0a1"],
    "😂": ["laugh", "Funny", "#ffd166"],
    "🤔": ["question", "Not sure about this", "#8fd3ff"],
};
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
// 24×24 line icons, based on Feather (MIT) and Lucide (ISC). A leading "*" means filled.
const ICONS = {
    repeat: "M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3",
    flag: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7",
    settings: `${circle(12, 12, 3)}M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z`,
    headphones: "M3 18v-6a9 9 0 0 1 18 0v6M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z",
    folder: "M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z",
    tag: "M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82zM7 7h.01",
    mic: "M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8",
    disc: circle(12, 12, 10) + circle(12, 12, 3),
    reset: "M1 4v6h6M3.51 15a9 9 0 1 0 2.13-9.36L1 10",
    speed: "M3.5 18.5a10 10 0 1 1 17 0M12 14l4.5-5",
    music: `M9 18V5l12-2v13${circle(6, 18, 3)}${circle(18, 16, 3)}`,
    image: `M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z${circle(8.5, 8.5, 1.5)}M21 15l-5-5L5 21`,
    eye: `M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z${circle(12, 12, 3)}`,
    download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
    pencil: "M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z",
    trash: "M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
    check: "M20 6L9 17l-5-5",
    sliders: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
    plus: "M12 5v14M5 12h14",
    grip: "M4 9h16M4 15h16",
    copy: "M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
    note: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8",
    comment: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
    todo: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
    close: "M18 6L6 18M6 6l12 12",
    select: "M4 4v16M20 4v16M8 12h8M10.5 9.5L8 12l2.5 2.5M13.5 9.5L16 12l-2.5 2.5",
    more: `*${circle(5, 12, 1.8)}${circle(12, 12, 1.8)}${circle(19, 12, 1.8)}`,
    play: "*M7 4.5l12.5 7.5L7 19.5z",
    pause: "*M6.5 5h3.5v14H6.5zM14 5h3.5v14H14z",
    flame: "M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z",
    heart: "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z",
    thumb: "M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3",
    laugh: `${circle(12, 12, 10)}M18 13a6 6 0 0 1-12 0zM9 8.5h.01M15 8.5h.01`,
    question: `${circle(12, 12, 10)}M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01`,
};
function icon(name, colour) {
    const make = (tag, attrs) => {
        const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
        return el;
    };
    const filled = ICONS[name][0] === "*";
    const svg = make("svg", { viewBox: "0 0 24 24", class: `icon${filled ? " filled" : ""}`, "aria-hidden": "true" });
    if (colour) svg.style.color = colour;
    svg.append(make("path", { d: ICONS[name].replace("*", "") }));
    return svg;
}
// The icon for a reaction, or the emoji itself if someone typed another one
const reactionIcon = (emoji) => (REACTIONS[emoji] ? icon(REACTIONS[emoji][0], REACTIONS[emoji][2]) : emoji);
// Bright enough for dark text on them, and to stand out on dark panels
const COLOURS = ["#ff9b71", "#ffd166", "#7ee0a1", "#6fd3ff", "#c3a6ff", "#ff8fc0", "#b8e986", "#f5b7ff"];
// A comment that's just an emoji (projects/api.mjs has the same rule)
const isReaction = (c) => c.text.length <= 8 && /\p{Extended_Pictographic}/u.test(c.text) && !/[\p{L}\p{N}]/u.test(c.text);
const isPhone = matchMedia("(pointer: coarse)").matches;

let code = "";
let track = null; // the open track, as last returned by the API
let project = null; // the open project, when on a project page
let mixId = ""; // the mix being looked at; stems, markers and comments belong to it
let mode = "mix"; // what the player has: the "stems" if there are any, else the "mix" file
let wantOriginal = false; // asked to hear the mix file even though there are stems
let player = null;
let recorder = null; // while recording a part (projects-record.js)
let loop = null; // { start, end }
let speed = 1; // of playback, with the pitch kept; back to normal on each track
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
const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
// "2026-12-24" in this timezone, and the day a file is from (older uploads only have createdAt)
const dayOf = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
const fileDay = (f) => f.date || dayOf(new Date(f.createdAt));
const fmtDay = (day) => fmtDate(`${day}T00:00`); // without a time it would be read as UTC
const newestFirst = (a, b) => fileDay(b).localeCompare(fileDay(a)) || b.createdAt.localeCompare(a.createdAt);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const live = (items) => items.filter((i) => !i.deletedAt);
// Files of a kind; for stems, only the open mix's
const ofKind = (kind) => live(track.files).filter((f) => f.kind === kind && (kind !== "stem" || f.mixId === mixId));
const inMix = (items) => live(items).filter((i) => i.mixId === mixId).sort((a, b) => a.time - b.time);
const mixes = () => ofKind("mix").sort(newestFirst);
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
        action ? h("button", { title: action.hint || action.label, textContent: action.label, onclick: () => { $("toast").hidden = true; action.run(); } }) : "",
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
                else if (f.date) el = h("input", { type: "date", required: true });
                else if (f.number) el = h("input", { type: "number", min: f.min, max: f.max, step: "any", inputMode: "decimal" });
                else if (f.options)
                    el = h("select", {}, ...Object.entries(f.options).map(([value, label]) => h("option", { value, textContent: label })));
                else el = h(f.long ? "textarea" : "input", { required: !!f.required, maxLength: f.max || (f.long ? 4000 : 200), placeholder: f.placeholder || "" });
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
                h("button", { type: "button", textContent: "Cancel", title: "Close without saving", onclick: () => dialog.close() }),
                h("button", { className: "primary", textContent: okLabel, title: okLabel })),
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

// Reads an image's colours: up to five accents, best first, and a panel colour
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
    // Panels: a very dark version of the darkest parts
    const dark = average([...pixels].sort((a, b) => a[2] - b[2]).slice(0, pixels.length * 0.4), () => 1);
    const panel = toHex(dark[0], Math.min(0.6, dark[1]), 0.09);
    // Accents: vividness counts cubed, so glowing letters beat a big dull sky
    const vivid = ([, sat, l]) => (sat * (1 - Math.abs(2 * l - 1))) ** 3;
    const hues = Array.from({ length: 24 }, () => ({ list: [], score: 0 }));
    for (const px of pixels) {
        const hue = hues[Math.floor(px[0] / 15) % 24];
        hue.list.push(px);
        hue.score += vivid(px) / pixels.length;
    }
    const accents = [];
    for (const { list, score } of hues.sort((a, b) => b.score - a.score)) {
        if (score < 0.0003 || accents.length === 5) break;
        const [hue, sat, l] = average(list, vivid);
        const apart = accents.every((a) => Math.abs(((hue - a.hue + 540) % 360) - 180) > 25);
        if (apart) accents.push({ hue, hex: toHex(hue, Math.max(0.6, sat), Math.min(0.68, Math.max(0.55, l))) });
    }
    if (!accents.length) accents.push({ hex: "#d8d8d8" }); // black and white
    const choices = accents.map((a) => readable({ accent: a.hex, panel }));
    return { ...choices[0], choices: choices.map((c) => c.accent) };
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
    const addArtwork = () => h("span", {}, icon("image"), " Add artwork");
    $("track-art").replaceChildren(artwork ? h("img", { src: artwork.url, alt: "Artwork" }) : addArtwork());
    $("project-art").replaceChildren(artwork ? h("img", { src: artwork.url, alt: "Artwork" }) : addArtwork());
}
const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();

// ── Players: both have time, playing, play(), pause(), seek(), destroy() ────

// The panel over the waveform while parts download. No title hides it; a null
// fraction means it failed, and offers another go.
function showLoading(title, detail, fraction) {
    $("loading").hidden = !title;
    if (!title) return;
    if ($("loading-title").textContent !== title) $("loading-title").textContent = title; // read out once
    $("loading-detail").textContent = detail;
    $("loading-bar").hidden = fraction === null;
    $("loading-bar").value = fraction ?? 0;
    $("loading-retry").hidden = fraction !== null;
}

const PITCH_DELAY = 0.045; // seconds pitch-worklet.js holds the sound back, on average

let stallMs = 15000; // give up on a download when nothing at all has arrived for this long

class MixPlayer {
    constructor(file) {
        this.duration = file.duration;
        this.audio = new Audio();
        this.audio.preload = "metadata";
        this.audio.src = file.url;
        this.speedChanged();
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
    speedChanged() {
        // Browsers keep the pitch by themselves here. The default is for when the file reloads.
        this.audio.defaultPlaybackRate = this.audio.playbackRate = speed;
    }
    destroy() {
        this.dead = true;
        this.pause();
        this.audio.removeAttribute("src");
        this.audio.load();
    }
}

async function download(file, signal, onProgress) {
    // An expired URL answers 403 locally, but R2's answer can't be read, so that throws
    let res = await fetch((fileById(file.id) || file).url, { signal }).catch(() => null);
    if ((!res || res.status === 403) && !signal.aborted) {
        await refresh(); // for a new URL
        res = await fetch(fileById(file.id).url, { signal });
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const chunks = [];
    let bytes = 0;
    for (const reader = res.body.getReader(); ; ) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        onProgress((bytes += value.length));
    }
    return new Blob(chunks).arrayBuffer();
}

// Decodes every stem into memory so they stay sample-locked. Phones get mono at a
// lower sample rate: eight 4-minute stems are ~250 MB that way instead of ~700.
class StemPlayer {
    constructor(files) {
        this.duration = Math.max(...files.map((f) => f.duration));
        this.offset = 0;
        this.speed = 1; // what it's really playing at
        this.playing = false;
        this.voices = new Map();
        const Ctx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new Ctx(isPhone ? { sampleRate: 32000 } : {});
        this.output = this.ctx.createGain();
        this.output.connect(this.ctx.destination);
        // iOS: play even when the ring/silent switch is on silent
        if (navigator.audioSession) navigator.audioSession.type = "playback";
        this.files = files;
        this.ready = null; // loading waits for the first play, to spare people's phone data
    }
    async load() {
        // After a failure, only what's missing
        const missing = this.files.filter((f) => !this.voices.has(f.id));
        const total = missing.reduce((sum, f) => sum + f.size, 0);
        const got = new Map();
        // A lost connection often just goes quiet instead of failing. Watch all the
        // downloads as one, since some wait their turn while others run.
        const abort = new AbortController();
        let lastByte = Date.now();
        const watchdog = setInterval(() => {
            if (this.dead || Date.now() - lastByte > stallMs) abort.abort();
        }, 500);
        const progress = () => {
            lastByte = Date.now();
            const bytes = [...got.values()].reduce((a, b) => a + b, 0);
            if (!this.dead && bytes < total) showLoading("Downloading parts…", `${fmtSize(bytes)} of ${fmtSize(total)}`, bytes / total);
        };
        showLoading("Downloading parts…", fmtSize(total), 0);
        // Download together, but decode one at a time to keep memory down
        const downloads = missing.map((f) =>
            download(f, abort.signal, (bytes) => { got.set(f.id, bytes); progress(); }).catch((err) => console.warn(f.name, err.message)));
        Promise.all(downloads).then(() => clearInterval(watchdog));
        const failed = [];
        for (const [i, file] of missing.entries()) {
            const data = await downloads[i];
            if (this.dead) return;
            if (got.size === missing.length && [...got.values()].reduce((a, b) => a + b, 0) >= total)
                showLoading("Getting parts ready…", `${i + 1} of ${missing.length}`, 1);
            try {
                if (!data) throw new Error("not downloaded");
                this.voices.set(file.id, await this.decode(data));
            } catch {
                failed.push(file.name);
            }
            if (this.dead) return;
        }
        if (failed.length) {
            this.wanted = false;
            this.ready = null; // so the next play tries again
            showLoading(`Couldn't download ${failed.join(", ")}`, "Check your connection.", null);
            return;
        }
        this.output.gain.value = Math.min(1, 0.98 / this.summedPeak());
        this.loaded = true;
        this.applyGains();
        showLoading(null);
    }
    async decode(data) {
        const decoded = await this.ctx.decodeAudioData(data);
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
        let t = this.offset + Math.max(0, this.ctx.currentTime - this.startedAt - (this.pitch ? PITCH_DELAY : 0)) * this.speed;
        if (loop && t >= loop.end) t = loop.start + ((t - loop.start) % (loop.end - loop.start));
        return Math.min(t, this.duration);
    }
    async play() {
        this.wanted = true;
        const resumed = this.ctx.resume(); // must be called inside the tap on iOS
        await (this.ready ||= this.load());
        await resumed;
        if (!this.wanted || !this.loaded || this.dead || this.playing) return;
        if (this.offset >= this.duration) this.offset = 0;
        if (loop && (this.offset < loop.start || this.offset >= loop.end)) this.offset = loop.start;
        this.start();
    }
    start() {
        this.stop();
        this.output.disconnect();
        if (this.speed === 1) this.output.connect(this.ctx.destination);
        else {
            const channels = isPhone ? 1 : 2;
            this.pitch = new AudioWorkletNode(this.ctx, "pitch", {
                channelCount: channels, channelCountMode: "explicit", outputChannelCount: [channels], processorOptions: { speed: this.speed },
            });
            this.output.connect(this.pitch).connect(this.ctx.destination);
        }
        this.startedAt = this.ctx.currentTime + 0.05; // one shared start time keeps them in sync
        for (const voice of this.voices.values()) {
            const node = this.ctx.createBufferSource();
            node.buffer = voice.buffer;
            node.playbackRate.value = this.speed;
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
        this.pitch?.port.postMessage("stop");
        this.pitch?.disconnect();
        this.pitch = null;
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
    async speedChanged() {
        const wanted = speed;
        if (wanted !== 1) await (this.pitchReady ||= this.ctx.audioWorklet.addModule("pitch-worklet.js?v=e5485b25"));
        if (this.dead || speed !== wanted || this.speed === wanted) return;
        const at = this.time;
        this.speed = wanted;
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
        showLoading(null);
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
        setSpeed(speed);
        if (wasPlaying) player.play();
    }
    renderMix();
}

// Stay on the open mix if it still exists, else go to the newest
function checkSource() {
    const busy = mode === "mix" && player?.playing; // don't cut in while it's playing
    if (!mixes().some((m) => m.id === mixId)) listenTo(mixes()[0]?.id || "", "stems", { keepTime: false });
    else if (!wantOriginal && !busy && checkSource.stems !== ofKind("stem").map((f) => f.id).join()) listenTo(mixId, "stems");
}

function seek(t) {
    if (!player) return;
    if (recorder?.busy) return recorder.interrupt();
    t = Math.max(0, Math.min(t, duration()));
    if (loop && (t < loop.start || t >= loop.end)) setLoop(null);
    player.seek(t);
}

function setLoop(next) {
    if (next && recorder?.busy) return recorder.interrupt();
    const at = player?.time ?? 0;
    loop = next;
    if (loop) {
        loop.end = Math.min(loop.end, duration());
        if (loop.end - loop.start < 0.2) loop = null;
    }
    player?.loopChanged(loop && (at < loop.start || at >= loop.end) ? loop.start : at);
    renderLoop();
}

async function setSpeed(next) {
    if (recorder?.busy) {
        renderSpeed(); // put the slider back
        return recorder.interrupt();
    }
    speed = next;
    renderSpeed();
    const changing = player;
    try {
        await changing?.speedChanged();
    } catch (err) {
        if (changing.dead) return;
        console.warn(err);
        toast("Couldn't change the speed. Reload the page and try again.");
        changing.pitchReady = null;
        setSpeed(1);
    }
}

function togglePlay() {
    if (!player) return;
    if (recorder?.busy) return recorder.interrupt();
    if (player.wanted && (player.playing || player.ready)) player.pause();
    else player.play();
}

// The song split up at its markers. Sections with the same name share a colour.
let sections = [];
function findSections() {
    const markers = inMix(track.markers).filter((m) => m.time < duration());
    const key = (m) => m.name.toLowerCase().replace(/[\s\d]+$/, "");
    const names = [...new Set(markers.map(key))];
    sections = markers.map((m, i) => ({
        name: m.name, start: m.time, end: markers[i + 1]?.time ?? duration(),
        colour: COLOURS[names.indexOf(key(m)) % COLOURS.length],
    }));
    if (sections[0]?.start > 0.5) sections.unshift({ name: "", start: 0, end: sections[0].start });
}
const sectionAt = (t) => sections.find((s) => t >= s.start && t < s.end);

function toggleLoop() {
    if (loop) return setLoop(null);
    const s = player && sectionAt(player.time);
    if (!s) return;
    setLoop({ start: s.start, end: s.end });
    player.play();
}

let shownSection = null; // not undefined, which means no section here
function showSection(t) {
    const s = sectionAt(t);
    const key = loop ? loop : s;
    if (key === shownSection) return;
    shownSection = key;
    // While looping, a lit button that stops it takes the Loop menu's place
    $("loop").hidden = !loop;
    $("loop-menu").hidden = !!loop;
    if (loop) {
        $("loop-menu").open = false;
        const looped = sections.find((x) => Math.abs(x.start - loop.start) < 0.05 && Math.abs(x.end - loop.end) < 0.05);
        const label = `Looping ${looped?.name || `${fmt(loop.start)}–${fmt(loop.end)}`} · Stop`;
        $("loop").replaceChildren(icon("repeat"), h("span", { className: "word", textContent: ` ${label}` }));
        $("loop").setAttribute("aria-label", label);
    }
    $("loop-section").hidden = !s;
    if (s) $("loop-section").replaceChildren(icon("repeat"), ` Loop ${s.name || "this bit"}`);
    for (const el of document.querySelectorAll(".section")) el.classList.toggle("current", s === sections[el.dataset.index]);
}

function tick() {
    if (player && track) {
        player.checkLoop();
        if (player.audio?.ended) player.wanted = false;
        const t = player.time;
        document.documentElement.style.setProperty("--play", duration() ? Math.min(1, t / duration()) : 0);
        const label = `${fmt(t)} / ${fmt(duration())}`;
        if ($("time").textContent !== label) {
            $("time").textContent = label;
            $("wave").setAttribute("aria-valuenow", Math.floor(t));
            $("wave").setAttribute("aria-valuemax", Math.floor(duration()));
            $("wave").setAttribute("aria-valuetext", label);
        }
        const face = player.playing ? "pause" : player.wanted ? "more" : "play";
        if ($("play").dataset.face !== face) {
            $("play").dataset.face = face;
            $("play").replaceChildren(icon(face));
            $("play").title = player.wanted ? "Pause" : "Play";
            $("play").setAttribute("aria-label", $("play").title);
        }
        showBubble(t);
        showSection(t);
        recorder?.tick(t);
        if (composerTime === null && $("composer-time").textContent !== fmt(t)) $("composer-time").textContent = fmt(t);
    }
    requestAnimationFrame(tick);
}

// ── Stem mute / solo ────────────────────────────────────────────────────────

const settingsFor = (id) => ({ mute: false, volume: 1, ...stemSettings[id] });
const audible = (id) => !settingsFor(id).mute;

function changeStems(change) {
    for (const f of ofKind("stem")) stemSettings[f.id] = { ...settingsFor(f.id), ...change(f) };
    store.set(`band-stems-${track.id}`, stemSettings);
    renderStems();
    if (mode === "stems") {
        player.applyGains();
        drawMain();
    } else {
        wantOriginal = false;
        listenTo(mixId, "stems");
    } // touching the stem mixer means you want to hear stems
}

// ── Downloading the parts: mixed into an MP3, or all of them in a zip ────────

let making = null; // the AbortController of the download being made

const safeName = (name) => name.replace(/[\\/:*?"<>|]/g, "-").replace(/^\.+/, "") || "Untitled";

// "Song (no Bass).mp3", or "Song (Drums + Bass).mp3" when most parts are off
function mp3Name(parts) {
    const off = ofKind("stem").filter((f) => !parts.includes(f));
    let which = off.length < parts.length ? off.map((f) => `no ${f.name}`).join(", ") : parts.map((f) => f.name).join(" + ");
    if (which.length > 80) which = plural(parts.length, "part");
    return `${safeName(`${track.title}${which && ` (${which})`}`)}.mp3`;
}

// Like download(), but gives up when nothing has arrived for a while
async function getPart(f, signal, onBytes) {
    const stalled = new AbortController();
    signal.addEventListener("abort", () => stalled.abort());
    let timer;
    const heard = (bytes) => {
        clearTimeout(timer);
        timer = setTimeout(() => stalled.abort(), stallMs);
        onBytes(bytes);
    };
    heard(0);
    try {
        return await download(f, stalled.signal, heard);
    } catch {
        throw new Error(`Couldn't get ${f.name}. Check your connection and try again.`);
    } finally {
        clearTimeout(timer);
    }
}

// Adds the parts up one at a time, which keeps memory low enough for phones
async function mixParts(parts, volumes, signal, onStep) {
    // What the player has already decoded is good enough to use, except on phones
    const decoded = !isPhone && player?.loaded && [44100, 48000].includes(player.ctx.sampleRate) ? player : null;
    const rate = decoded ? decoded.ctx.sampleRate : 44100;
    const buffers = parts.map((f) => decoded?.voices.get(f.id)?.buffer);
    const length = Math.ceil(Math.max(...ofKind("stem").map((f) => f.duration)) * rate);
    const sides = [new Float32Array(length), new Float32Array(length)];
    const total = parts.reduce((sum, f) => sum + f.size, 0);
    const decoder = new OfflineAudioContext(1, 1, rate); // also converts to this rate
    let before = 0;
    for (const [i, f] of parts.entries()) {
        const onBytes = (bytes) => onStep(`Getting ${f.name}…`, (before + bytes) / total);
        buffers[i] ||= await decoder.decodeAudioData(await getPart(f, signal, onBytes)).catch(() => {
            throw new Error(`Your browser can't read ${f.name}`);
        });
        signal.throwIfAborted();
        for (const [c, side] of sides.entries()) {
            const data = buffers[i].getChannelData(Math.min(c, buffers[i].numberOfChannels - 1));
            const n = Math.min(length, data.length);
            for (let k = 0; k < n; k++) side[k] += data[k] * volumes[i];
        }
        buffers[i] = null;
        before += f.size;
    }
    return { left: sides[0], right: sides[1], rate };
}

function encodeMp3(mix, signal, onStep) {
    return new Promise((resolve, reject) => {
        const worker = new Worker("mp3-worker.js?v=9450ec7d");
        const end = (settle, value) => {
            worker.terminate();
            settle(value);
        };
        signal.addEventListener("abort", () => end(reject, signal.reason));
        worker.onerror = () => end(reject, new Error("Couldn't make the MP3"));
        worker.onmessage = ({ data }) => (data.mp3 ? end(resolve, data.mp3) : onStep("Making the MP3…", data.progress));
        worker.postMessage(mix, [mix.left.buffer, mix.right.buffer]);
    });
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
});
function crc32(bytes) {
    let crc = -1;
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 255];
    return ~crc >>> 0;
}

// A plain zip without compression, which wouldn't shrink MP3s anyway.
// files: [{ name, data }], with data as an ArrayBuffer
function zip(files) {
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    // Fields as [size in bytes, value]
    const pack = (...fields) => {
        const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
        let at = 0;
        for (const [size, value] of fields) {
            if (size === 2) view.setUint16(at, value, true);
            else view.setUint32(at, value, true);
            at += size;
        }
        return view.buffer;
    };
    const body = [];
    const index = [];
    let offset = 0;
    let indexSize = 0;
    for (const { name, data } of files) {
        const label = new TextEncoder().encode(name);
        // Version, flags (names are UTF-8), no compression, time, date, checksum, sizes, name length, no extras
        const about = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, crc32(new Uint8Array(data))], [4, data.byteLength], [4, data.byteLength], [2, label.length], [2, 0]];
        body.push(pack([4, 0x04034b50], ...about), label, data);
        index.push(pack([4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), label);
        offset += 30 + label.length + data.byteLength;
        indexSize += 46 + label.length;
    }
    const end = pack([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, indexSize], [4, offset], [2, 0]);
    return new Blob([...body, ...index, end], { type: "application/zip" });
}

function downloadParts() {
    const parts = ofKind("stem");
    const total = parts.reduce((sum, f) => sum + f.size, 0);
    const folder = safeName(`${track.title} parts`);
    return makeDownload(`${folder}.zip`, async (signal, onStep) => {
        const files = [];
        let before = 0;
        for (const f of parts) {
            const data = await getPart(f, signal, (bytes) => onStep(`Getting ${f.name}…`, (before + bytes) / total));
            signal.throwIfAborted();
            const type = /\.\w+$/.exec(f.filename)?.[0] || ".mp3";
            const base = safeName(f.name);
            let name = base + type;
            for (let n = 2; files.some((x) => x.name.toLowerCase() === `${folder}/${name}`.toLowerCase()); n++) name = `${base} ${n}${type}`;
            files.push({ name: `${folder}/${name}`, data });
            before += f.size;
        }
        return zip(files);
    });
}

function downloadMp3() {
    // Take the settings now, so changing them meanwhile doesn't matter
    const parts = ofKind("stem").filter((f) => audible(f.id) && settingsFor(f.id).volume > 0);
    if (!parts.length) return toast("Every part is off. Turn some on first.");
    const volumes = parts.map((f) => settingsFor(f.id).volume);
    return makeDownload(mp3Name(parts), async (signal, onStep) =>
        encodeMp3(await mixParts(parts, volumes, signal, onStep), signal, onStep));
}

// Shows progress while make(signal, onStep) prepares a file, then saves it
async function makeDownload(name, make) {
    const { signal } = (making = new AbortController());
    renderStems();

    const bar = h("progress", { max: 1, value: 0, "aria-label": "Progress" });
    const status = h("div", { className: "dim" });
    const button = h("button", { className: "quiet", textContent: "Cancel", title: "Stop this download", onclick: () => making.abort() });
    const row = h("div", { className: "upload" }, h("div", { className: "row" }, h("span", { className: "grow", textContent: name }), button), bar, status);
    $("uploads").append(row);
    const onStep = (text, fraction) => {
        status.textContent = text;
        bar.value = fraction;
    };
    try {
        const file = await make(signal, onStep);
        const url = URL.createObjectURL(file);
        const link = h("a", { href: url, download: name });
        if (isPhone) {
            // Phones may block a download that doesn't come straight from a tap
            const save = h("button", { className: "primary", textContent: "Save", title: "Save it to this device", onclick: () => link.click() });
            button.before(save);
            bar.remove();
            status.textContent = `Ready, ${fmtSize(file.size)}`;
            Object.assign(button, { textContent: "Close", title: "Close this", onclick: () => { row.remove(); URL.revokeObjectURL(url); } });
        } else {
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            row.remove();
            toast(`${name} downloaded`);
        }
    } catch (err) {
        row.remove();
        if (!signal.aborted) toast(err.message);
    } finally {
        making = null;
        if (track) renderStems();
    }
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
    for (let x = 0; x < usable; x += bar) {
        const from = Math.floor((x / usable) * peaks.length);
        const to = Math.max(from + 1, Math.floor(((x + bar) / usable) * peaks.length));
        const size = Math.max(ratio, (Math.max(...peaks.slice(from, to)) / max) * height * 0.92);
        g.fillStyle = typeof color === "function" ? color(x / usable) : color;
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
    const plain = accent();
    drawPeaks($("wave-canvas"), peaks, (at) => sectionAt(at * duration())?.colour || plain);
}

const partColour = (parts, f) => COLOURS[parts.findIndex((p) => p.id === f.id) % COLOURS.length];

function drawStems() {
    const parts = ofKind("stem");
    const longest = Math.max(0, ...ofKind("stem").map((f) => f.duration));
    for (const canvas of document.querySelectorAll(".stem canvas")) {
        const f = fileById(canvas.dataset.id);
        if (f) drawPeaks(canvas, f.peaks, partColour(parts, f), f.duration / longest);
    }
}

function renderLoop() {
    shownSection = null; // redraw the button on the next tick
    const region = $("loop-region");
    region.hidden = !loop;
    if (!loop) return;
    region.style.left = `${percent(loop.start)}%`;
    region.style.width = `${percent(loop.end) - percent(loop.start)}%`;
}

const percent = (t) => (duration() ? Math.min(100, (t / duration()) * 100) : 0);
const markerLines = () => inMix(track.markers).map((m) => h("div", { className: "marker-line", style: `left:${percent(m.time)}%` }));
const hueOf = (name) => [...name].reduce((sum, ch) => (sum * 31 + ch.codePointAt(0)) % 360, 7);
const avatar = (tag, name, props = {}) =>
    h(tag, { textContent: [...name][0].toUpperCase(), ...props, className: `avatar ${props.className || ""}`, style: `background:hsl(${hueOf(name)} 45% 38%);${props.style || ""}` });

let notesOpen = false;

// Everything that depends on which mix is open
function renderMix() {
    renderPlayer();
    renderComments();
    renderStems();
    renderMixes();
}

function renderPlayer() {
    const mix = mixId && fileById(mixId);
    const all = mixes();
    $("back-to-parts").hidden = mode === "stems" || !ofKind("stem").length;
    $("play").disabled = $("add-marker").disabled = !mix;
    for (const el of $("composer").elements) el.disabled = !mix;
    $("transport").hidden = $("timeline").hidden = $("say").hidden = !mix;
    $("no-mix").hidden = !!mix;
    $("notes").hidden = !mix;
    if (!sliding) renderSpeed();
    $("tempo").replaceChildren(icon("music"), mix?.bpm ? ` Tempo: ${mix.bpm} BPM` : " Set tempo");
    if (mix) {
        $("notes-text").textContent = mix.description || "Add notes about this mix…";
        $("notes-text").className = mix.description ? "" : "dim";
        $("notes").classList.toggle("open", notesOpen);
        const long = notesOpen || $("notes-text").scrollHeight > $("notes-text").clientHeight + 2;
        $("more-notes").hidden = !long;
        $("more-notes").textContent = notesOpen ? "Show less" : "Read more";
        $("more-notes").setAttribute("aria-expanded", String(notesOpen));
    }

    const markers = inMix(track.markers);
    const total = duration();
    findSections();
    $("marker-strip").replaceChildren(...sections.map((s, i) => {
        if (!s.name) return "";
        const el = h("button", {
            className: "section", style: `left:${percent(s.start)}%;width:${percent(s.end) - percent(s.start)}%;background:${s.colour}`,
            textContent: s.name, title: `Jump to ${s.name}, ${fmt(s.start)}`, "aria-label": `Jump to ${s.name}, ${fmt(s.start)}`, onclick: () => seek(s.start),
        });
        el.dataset.index = i;
        return el;
    }));
    $("timeline").classList.toggle("unmarked", !markers.length);
    $("bubble-row").hidden = !inMix(track.comments).length;
    $("marker-lines").replaceChildren(...markerLines());
    $("edit-markers").hidden = !markers.length;
    const other = all.find((m) => m.id !== mixId && live(track.markers).some((k) => k.mixId === m.id));
    $("copy-markers").hidden = !!markers.length || !other;
    if (other) {
        $("copy-markers").replaceChildren(icon("copy"), ` Copy from ${other.name}`);
        $("copy-markers").onclick = () => edit({ op: "copyMarkers", from: other.id, to: mixId });
    }

    $("pins").replaceChildren(
        ...inMix(track.comments).map((c) => {
            const pin = avatar("button", c.by, {
            className: `pin${c.done ? " done" : ""}${isReaction(c) ? " reaction" : ""}`,
            style: `left:${percent(c.time)}%`,
            title: `Jump to ${c.by}'s ${isReaction(c) ? "reaction" : "comment"}, ${fmt(c.time)}`,
            "aria-label": `Comment by ${c.by} at ${fmt(c.time)}: ${REACTIONS[c.text]?.[1] || c.text}`,
            onclick: () => goToComment(c),
            onpointerenter: (e) => e.pointerType === "mouse" && (hovered = c.id),
            onpointerleave: () => (hovered = null),
            });
            if (isReaction(c)) pin.replaceChildren(reactionIcon(c.text));
            return pin;
        }),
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
    bubble.replaceChildren(h("b", { textContent: c.by }), " ", isReaction(c) ? reactionIcon(c.text) : c.text);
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
        ...inMix(track.comments).filter((c) => !isReaction(c)).map((c) => {
            const el = h("div", { className: `item comment${c.done ? " done" : ""}` },
                avatar("span", c.by),
                h("div", { className: "grow" },
                    h("div", { className: "dim" }, `${c.by} at `, h("button", { className: "link time", textContent: fmt(c.time), title: "Jump here", onclick: () => goToComment(c) }), ` · ${fmtDate(c.createdAt)}`),
                    h("p", { textContent: c.text })),
                menu(`comment by ${c.by}`,
                    ["check", c.done ? "Not done yet" : "Mark as done", c.done ? "Open this comment again" : "Cross this comment off", () => edit({ op: "update", type: "comments", id: c.id, fields: { done: !c.done } })],
                    ["pencil", "Edit", "Change this comment", () => editComment(c)],
                    ["trash", "Delete", "Delete this comment", () => remove("comments", c, "Comment")]));
            el.dataset.comment = c.id;
            return el;
        }),
    );
    $("reactions").replaceChildren(...inMix(track.comments).filter(isReaction).map((c) => {
        const el = h("span", { className: "reaction-chip" },
            h("button", { title: "Jump here", "aria-label": `${REACTIONS[c.text]?.[1] || c.text}, ${c.by} at ${fmt(c.time)}`, onclick: () => goToComment(c) }, reactionIcon(c.text), ` ${c.by}, ${fmt(c.time)}`),
            h("button", { title: "Remove", "aria-label": `Remove ${c.by}'s reaction at ${fmt(c.time)}`, onclick: () => remove("comments", c, "Reaction") }, icon("close")));
        el.dataset.comment = c.id;
        return el;
    }));
}

// Less common actions live behind a "⋯" button. Each item:
// [icon, label, hover text, action or link maker, link properties if it is one]
function menu(what, ...items) {
    const el = h("details", { className: "menu" },
        h("summary", { title: "More", "aria-label": `More for ${what}` }, icon("more")),
        h("div", {}, ...items.filter(Boolean).map(([name, label, title, action, link]) => {
            const content = [icon(name), ` ${label}`];
            if (!link) return h("button", { title, onclick: () => { el.open = false; action(); } }, ...content);
            // Signed links go stale, so use the latest one when clicked
            return h("a", { title, href: action(), ...link, onclick: (e) => { e.currentTarget.href = action(); el.open = false; } }, ...content);
        })));
    return el;
}

function fileActions(f) {
    const opens = f.kind === "file" && /\.(pdf|png|jpe?g|txt|mp3|m4a)$/i.test(f.filename);
    return menu(f.name,
        f.kind === "mix" && live(track.files).some((s) => s.kind === "stem" && s.mixId === f.id) && ["headphones", "Play original mix", "Hear the mix file itself instead of the parts", () => {
            if (recorder) return toast("Finish or close your recording first.");
            wantOriginal = true;
            listenTo(f.id, "mix");
            player.play();
            $("player").scrollIntoView({ behavior: "smooth" });
        }],
        opens && ["eye", "Open", "Open in a new tab", () => fileById(f.id).url, { target: "_blank", rel: "noopener" }],
        ["download", "Download", `Save to this device, ${fmtSize(f.size)}`, () => fileById(f.id).downloadUrl, {}],
        ["pencil", "Edit", "Change the name and details", () => editFile(f)],
        ["trash", "Delete", "Delete this. You can restore it later", () => remove("files", f, f.name)]);
}

function renderStems() {
    const stems = ofKind("stem");
    $("stems").replaceChildren(
        ...stems.map((f) => {
            const on = audible(f.id);
            const state = (on ? "On" : "Off") + (f.status === "placeholder" ? " · Placeholder" : "");
            const alone = on && stems.length > 1 && stems.every((o) => o.id === f.id || !audible(o.id));
            const canvas = h("canvas");
            canvas.dataset.id = f.id;
            return h("div", { className: `item stem${on ? "" : " silent"}`, style: `--part:${partColour(stems, f)}` },
                h("button", {
                    className: "part", "aria-pressed": String(on), "aria-label": `${f.name}, ${state}`,
                    title: on ? "Turn off, to play it yourself" : "Turn on",
                    onclick: () => changeStems((o) => (o.id === f.id ? { mute: on } : {})),
                },
                    f.name, h("small", { textContent: state })),
                h("div", { className: "stem-wave", title: "Tap to jump here", onclick: (e) => seek(timeAt(e, e.currentTarget)) }, canvas, ...markerLines(), h("div", { className: "playhead" })),
                h("div", { className: "row stem-actions" },
                    h("button", {
                        className: alone ? "on" : "", textContent: "Solo", "aria-pressed": String(alone), title: "Hear this part on its own", "aria-label": `Solo ${f.name}`,
                        onclick: () => changeStems((o) => ({ mute: !alone && o.id !== f.id })),
                    }),
                    h("input", {
                        type: "range", min: 0, max: 1, step: 0.01, value: settingsFor(f.id).volume, title: "Volume", "aria-label": `Volume of ${f.name}`,
                        oninput: (e) => {
                            stemSettings[f.id] = { ...settingsFor(f.id), volume: Number(e.target.value) };
                            store.set(`band-stems-${track.id}`, stemSettings);
                            if (mode === "stems") player.applyGains();
                        },
                    }),
                    fileActions(f)),
                f.description && h("div", { className: "stem-note dim", textContent: f.description }));
        }),
    );
    if (!stems.length) $("stems").append(h("p", { className: "empty", textContent: mixId ? "No separate parts yet. Add a recording of each instrument and everyone can turn theirs off and play along." : "Add a mix first, then its parts." }));

    const mix = mixId && fileById(mixId);
    $("first-stems").disabled = !mix;
    $("first-stems").hidden = !!stems.length;
    $("parts-menu").hidden = !stems.length;
    if (mix) $("download-original").href = mix.downloadUrl;
    $("download-parts").disabled = !!making;
    $("download-mp3").disabled = !!making || !stems.some((f) => audible(f.id));

    const lengths = stems.map((f) => f.duration);
    const uneven = stems.length > 1 && Math.max(...lengths) - Math.min(...lengths) > 0.5;
    $("stem-warning").hidden = !uneven;
    $("stem-warning").textContent = "These stems have different lengths. If they sound out of time, bounce them again from the same start point.";
    drawStems();
}

const fileRow = (f, ...extra) => h("div", { className: "item row" },
    h("div", { className: "grow" },
        f.name + " ",
        h("span", { className: "dim", textContent: `${fmtSize(f.size)} · ${f.by} · ${fmtDay(fileDay(f))}` }),
        f.description && h("p", { className: "dim", textContent: f.description })),
    ...extra,
    fileActions(f));

// The one place to switch between mixes
function renderMixes() {
    const all = mixes();
    $("mix-count").textContent = all.length || "";
    $("mixes").replaceChildren(...all.map((m) => {
        const open = live(track.comments).filter((c) => c.mixId === m.id && !c.done && !isReaction(c)).length;
        const current = m.id === mixId;
        return fileRow(m,
            open > 0 && h("span", { className: "dim", textContent: plural(open, "open comment") }),
            h("button", {
                className: `open-mix${current ? " on" : ""}`, textContent: current ? "Showing" : "Show this mix",
                title: current ? "This is the mix you're looking at" : "Switch to this mix, with its own parts, markers and comments",
                "aria-label": `${current ? "Showing" : "Show"} ${m.name}`, "aria-pressed": String(current),
                onclick: () => {
                    if (recorder) return toast("Finish or close your recording first.");
                    wantOriginal = false;
                    if (!current) listenTo(m.id, "stems");
                    $("player").scrollIntoView({ behavior: "smooth" });
                },
            }));
    }));
    if (!all.length) $("mixes").append(h("p", { className: "empty", textContent: "MP3 or M4A. Each mix keeps its own parts, markers, comments and notes." }));
}

function renderFiles() {
    $("file-count").textContent = ofKind("file").length || "";
    const files = ofKind("file").sort(newestFirst);
    $("files").replaceChildren(...files.map((f) => fileRow(f)));
    if (!files.length) $("files").append(h("p", { className: "empty", textContent: "PDFs, charts, WAVs, whole sessions. Zip session folders first." }));

    const gone = track.files.filter((f) => f.deletedAt);
    $("deleted").hidden = !gone.length;
    $("deleted-count").textContent = gone.length;
    $("deleted-list").replaceChildren(...gone.map((f) =>
        h("div", { className: "item row" },
            h("div", { className: "grow" }, `${f.name} `,
                h("span", { className: "dim", textContent: `${KIND_NAMES[f.kind]} · deleted by ${f.deletedBy} · ${fmtDate(f.deletedAt)}` })),
            h("button", { textContent: "Restore", title: "Bring this back", onclick: () => edit({ op: "restore", type: "files", id: f.id }) }))));
}

// Things left to do first, each group in the order they were added
function renderTodos() {
    const todos = live(track.todos || []); // missing until the online API is updated
    const left = todos.filter((t) => !t.done);
    const focused = document.activeElement?.closest("[data-todo]")?.dataset.todo;
    $("todo-count").textContent = left.length || "";
    $("todos").replaceChildren(...[...left, ...todos.filter((t) => t.done)].map((t) => {
        const el = h("div", { className: `item todo${t.done ? " done" : ""}` },
            h("label", { className: "grow", title: t.done ? "Mark as not done" : "Mark as done" },
                h("input", { type: "checkbox", checked: t.done, onchange: () => edit({ op: "update", type: "todos", id: t.id, fields: { done: !t.done } }) }),
                h("div", {},
                    h("p", { textContent: t.text }),
                    h("span", { className: "dim", textContent: `${t.by} · ${fmtDate(t.createdAt)}` }))),
            menu(t.text,
                ["pencil", "Edit", "Change this to-do", () => editTodo(t)],
                ["trash", "Delete", "Delete this to-do", () => remove("todos", t, "To-do")]));
        el.dataset.todo = t.id;
        return el;
    }));
    if (focused) document.querySelector(`[data-todo="${focused}"] input`)?.focus();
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
            h("button", { textContent: "View", title: "Read this version, or go back to it", onclick: () => viewLyrics(v.rev) }))));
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
    renderTodos();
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
        toast(`${label} deleted`, { label: "Undo", hint: "Bring it back", run: () => edit({ op: "restore", type, id: item.id }) });
}

async function editFile(f) {
    const answer = await ask("Edit", [{ fields: [
        { name: "name", label: "Name", value: f.name, required: true },
        { name: "description", label: f.kind === "mix" ? "Notes about this mix" : "Description", value: f.description, long: true },
        ...(f.kind === "stem" ? [] : [{ name: "date", label: "Date", value: fileDay(f), date: true }]),
        ...(f.kind === "stem" ? [{ name: "status", label: "Is this the real part?", value: f.status, options: STATUS }] : []),
    ] }]);
    if (answer) edit({ op: "update", type: "files", id: f.id, fields: answer[0] });
}

async function editComment(c) {
    const answer = await ask("Edit comment", [{ fields: [{ name: "text", label: `At ${fmt(c.time)}`, value: c.text, long: true, required: true }] }]);
    if (answer) edit({ op: "update", type: "comments", id: c.id, fields: answer[0] });
}

async function editTodo(t) {
    const answer = await ask("Edit to-do", [{ fields: [{ name: "text", label: "What needs doing?", value: t.text, required: true, max: 500 }] }]);
    if (answer) edit({ op: "update", type: "todos", id: t.id, fields: answer[0] });
}

async function addTodo() {
    const input = $("new-todo").elements.text;
    const text = input.value;
    const id = track.id;
    input.value = ""; // straight away, so the next one can be typed while this saves
    if (!(await edit({ op: "add", type: "todos", fields: { text } })) && track?.id === id) input.value ||= text;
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

async function react(emoji) {
    if (!player) return;
    const before = track;
    const time = player.time;
    if (!(await edit({ op: "add", type: "comments", fields: { text: emoji, time, mixId } }))) return;
    const known = new Set(before.comments.map((c) => c.id));
    const mine = track.comments.find((c) => !known.has(c.id) && c.text === emoji && c.by === (me.name || "Someone"));
    toast(`${REACTIONS[emoji][1]}, at ${fmt(time)}`, mine && { label: "Undo", hint: "Take your reaction back", run: () => remove("comments", mine, "Reaction") });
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

let sliding = false; // while the speed slider is held
// The slider goes from 50% slower to 50% faster. The sound changes on letting go,
// as the parts have to restart; until then only the label follows.
function renderSpeed(change = Math.round((speed - 1) * 100)) {
    const bpm = mixId && fileById(mixId)?.bpm;
    const label = change ? `${change < 0 ? "−" : "+"}${Math.abs(change)}%` : "";
    $("speed-label").textContent = label || "Speed";
    $("speed-detail").textContent = (label || "Normal speed") + (bpm ? ` · ${Math.round(bpm * (1 + change / 100))} BPM` : "");
    $("speed-menu").classList.toggle("changed", !!change);
    $("speed-button").setAttribute("aria-label", `Speed, ${label || "normal"}`);
    $("speed").value = change;
    $("speed").setAttribute("aria-valuetext", change ? `${Math.abs(change)}% ${change < 0 ? "slower" : "faster"}` : "Normal speed");
    $("speed-reset").disabled = !change;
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
    const asking = ask("Artwork colours", [{ fields: [
        { name: "accent", label: "Accent", value: artwork.accent, color: true },
        { name: "panel", label: "Panels (kept dark so text stays readable)", value: artwork.panel, color: true },
        { name: "art", label: "Artwork", options: { keep: "Keep", remove: "Remove" } },
    ] }]);
    // Offer colours found in the artwork
    const dialog = $("ask");
    // Skips the cache: the copy the page already shows isn't one scripts may read
    fetch(artwork.url, { cache: "no-store" }).then((res) => res.blob()).then(createImageBitmap).then((image) => {
        const input = dialog.querySelector("input");
        dialog.querySelector("h2").after(h("div", { className: "row swatches" }, "From your artwork:", ...paletteFrom(image).choices.map((c) =>
            h("button", { type: "button", style: `background:${c}`, title: `Use ${c}`, "aria-label": `Use ${c}`, onclick: () => (input.value = c) }))));
    }).catch(() => {}); // the pickers still work without it
    const answer = await asking;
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
        const { accent, panel } = paletteFrom(canvas);
        colours = { accent, panel };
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
    const button = h("button", { className: "quiet", textContent: "Cancel", title: "Stop this upload" });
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
        button.title = "Stop this upload";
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
            }), session.fileId);
            row.remove();
            toast(`${meta.name} uploaded`);
        } catch (err) {
            if (cancelled()) return;
            status.textContent = `Failed: ${err.message}`;
            button.hidden = false;
            button.textContent = "Dismiss";
            button.title = "Give up on this upload";
            const retry = h("button", { textContent: "Retry", title: "Carry on from where it stopped", onclick: () => { retry.remove(); run(); } });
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
    ask("Add parts (stems)", [], "Choose files",
        `Add one recording per instrument. Each needs to be exactly the same length as the mix, "${fileById(mixId).name}" (${fmtExact(fileById(mixId).duration)}), or they'll play out of time.\n\nBounce every part from the same start and end point as the mix, even if a part is silent for most of it. MP3 or M4A.`);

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
    const answers = await ask({ mix: "Add mix", stem: "Add parts", file: "Add files" }[kind], files.map((f) => ({
        heading: `${f.name} (${fmtSize(f.size)})`,
        fields: [
            { name: "name", label: "Name", required: true, value: kind === "file" ? f.name : trackName(f.name) },
            kind === "mix"
                ? { name: "description", label: "Notes about this mix (optional)", long: true, placeholder: "e.g. drums from the original recordings, bass is a placeholder" }
                : { name: "description", label: "Description (optional)", long: kind === "file" },
            ...(kind === "stem" ? [] : [{ name: "date", label: "Date", value: dayOf(new Date()), date: true }]),
        ],
    })), "Upload");
    answers?.forEach((meta, i) => startUpload(path, files[i], { ...meta, kind, mixId: forMix }, (next, fileId) => {
        applyTrack(next);
        // Show a mix you've just added
        if (kind === "mix" && track?.id === next.id) listenTo(fileId, "stems", { keepTime: false });
    }));
}

// ── Pages ───────────────────────────────────────────────────────────────────

const show = (id) => ["missing", "band-view", "track-view"].forEach((v) => ($(v).hidden = v !== id));

const thumb = (artwork) => (artwork ? h("img", { src: artwork.url, alt: "", loading: "lazy" }) : h("span", { className: "no-art" }, icon("music")));

// The band's front page, or one project when `project` is set
function renderList(band) {
    $("band-name").textContent = band.name;
    if (track || moving) return;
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
    const shown = inOrder(band.tracks.filter((t) => (project ? t.projectId === project.id : !parent(t))));
    const inProject = (p) => band.tracks.filter((t) => t.projectId === p.id).length;

    $("projects").replaceChildren(...projects.map((p) =>
        h("a", { className: "project-card", title: `Open ${p.title}`, href: `#${code}/project/${p.id}` }, thumb(p.artwork),
            h("div", { textContent: p.title }), h("div", { className: "dim", textContent: plural(inProject(p), "track") }))));
    if (!projects.length) $("projects").append(h("p", { className: "empty", textContent: "Group tracks into an album, EP or project." }));

    const card = (t) => h("a", { className: "track-card", title: `Open ${t.title}`, href: `#${code}/${t.id}` },
        t.artwork && thumb(t.artwork),
        h("div", { className: "grow" },
            h("div", { textContent: t.title }),
            h("div", { className: "dim", textContent: [
                `Updated ${fmtDate(t.updatedAt)}`,
                t.mixes && (t.mixes === 1 ? "1 mix" : `${t.mixes} mixes`),
                t.files && plural(t.files, "file"),
                t.comments && plural(t.comments, "open comment"),
                t.todos && plural(t.todos, "to-do"),
            ].filter(Boolean).join(" · ") })));
    $("tracks-heading").textContent = project ? "Tracks" : "Loose tracks & ideas";
    const order = currentOrder();
    renderOrders(shown);
    const held = document.activeElement?.closest(".order-row")?.dataset.track;
    $("tracks").classList.toggle("ordered", !!order);
    $("tracks").replaceChildren(...shown.map((t) => (order ? orderRow(t, card(t), order) : card(t))));
    if (held) document.querySelector(`[data-track="${held}"] .handle`)?.focus();
    if (!shown.length) $("tracks").append(h("p", { className: "empty", textContent: "No tracks here yet." }));
    const goneProjects = project ? [] : band.projects.filter((p) => p.deletedAt);
    if (goneProjects.length)
        $("tracks").append(h("details", {}, h("summary", { title: "Open one to restore it", textContent: `Deleted projects (${goneProjects.length})` }),
            ...goneProjects.map((p) => h("a", { className: "track-card", title: `Open ${p.title} to restore it`, href: `#${code}/project/${p.id}` }, p.title))));
}

// ── Running orders: named ways to order a project's tracks ──────────────────

// Which order you're looking at is remembered on this device
const orderKey = () => `band-order-${project.id}`;
const currentOrder = () => project && live(project.orders || []).find((o) => o.id === store.get(orderKey()));
function showOrder(id) {
    store.set(orderKey(), id);
    reloadList();
}

// Tracks added to the project since the order was made go at the end
function inOrder(tracks) {
    const order = currentOrder();
    if (!order) return tracks;
    const place = (t) => (order.trackIds.includes(t.id) ? order.trackIds.indexOf(t.id) : Infinity);
    return [...tracks].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
}

let ordersShown = "";
function renderOrders(tracks) {
    const orders = project ? live(project.orders || []) : [];
    const current = currentOrder();
    $("orders").hidden = !project || (tracks.length < 2 && !orders.length);
    const key = JSON.stringify([project?.id, current?.id, orders.map((o) => [o.id, o.name]), tracks.map((t) => t.id)]);
    if (key === ordersShown) return; // so refreshing doesn't close an open menu
    ordersShown = key;
    const pick = (o, name, title) => h("button", {
        className: o?.id === current?.id ? "on" : "", textContent: name, title, "aria-pressed": String(o?.id === current?.id),
        onclick: () => showOrder(o?.id ?? null),
    });
    $("orders").replaceChildren(
        pick(undefined, "Latest first", "Most recently updated at the top"),
        ...orders.flatMap((o) => [
            pick(o, o.name, `${o.by}'s order, ${fmtDate(o.createdAt)}`),
            o === current && menu(o.name,
                ["pencil", "Rename", "Change this order's name", () => renameOrder(o)],
                ["trash", "Delete", "Delete this order. The tracks are kept", () => removeOrder(o)]),
        ]).filter(Boolean),
        h("button", { className: "quiet", title: "Save another order, starting from the one you're looking at", onclick: () => addOrder(tracks) }, icon("plus"), " New order"),
    );
}

async function addOrder(tracks) {
    const answer = await ask("New order", [{ fields: [{ name: "name", label: "What should it be called?", placeholder: "e.g. Jonny's pick, Loud ones first", required: true, max: 100 }] }], "Create");
    if (!answer) return;
    const known = new Set((project.orders || []).map((o) => o.id));
    if (!(await editProject({ op: "add", type: "orders", fields: { name: answer[0].name, trackIds: tracks.map((t) => t.id) } }))) return;
    const made = project?.orders.find((o) => !known.has(o.id) && o.name === answer[0].name);
    if (made) showOrder(made.id);
}

async function renameOrder(order) {
    const answer = await ask("Rename order", [{ fields: [{ name: "name", label: "Name", value: order.name, required: true, max: 100 }] }]);
    if (answer) editProject({ op: "update", type: "orders", id: order.id, fields: answer[0] });
}

async function removeOrder(order) {
    if (await editProject({ op: "delete", type: "orders", id: order.id }))
        toast(`${order.name} deleted`, { label: "Undo", hint: "Bring it back", run: () => project && editProject({ op: "restore", type: "orders", id: order.id }) });
}

// While tracks are being moved, the page mustn't redraw the list from the server
let moving = false;
let moveTimer;
let unsavedMove = false;
let moveSaves = Promise.resolve();
function saveMoves(order, delay) {
    moving = unsavedMove = true;
    clearTimeout(moveTimer);
    const path = `projects/${project.id}/edit`;
    const trackIds = [...$("tracks").querySelectorAll(".order-row")].map((row) => row.dataset.track);
    const save = () => {
        const mine = moveTimer;
        unsavedMove = false;
        moveSaves = moveSaves
            .then(() => call(path, { op: "update", type: "orders", id: order.id, fields: { trackIds } }))
            .catch((err) => toast(err.message))
            .then(() => {
                if (mine !== moveTimer) return; // moved again since
                moving = false;
                if (!track) reloadList();
            });
    };
    moveTimer = setTimeout(save, delay);
}

// A track with a handle. The others move around it, since moving the row itself
// would make the browser drop the drag.
function orderRow(t, card, order) {
    const row = h("div", { className: "order-row" });
    const up = () => row.previousElementSibling?.matches(".order-row") && (row.after(row.previousElementSibling), true);
    const down = () => row.nextElementSibling?.matches(".order-row") && (row.before(row.nextElementSibling), true);
    const middle = (el) => {
        const box = el.getBoundingClientRect();
        return box.top + box.height / 2;
    };
    let dragging = false;
    let moved = false;
    const drop = () => {
        if (!dragging) return;
        dragging = false;
        row.classList.remove("moving");
        if (moved || unsavedMove) saveMoves(order, 0);
        else moving = false;
    };
    const handle = h("button", {
        className: "quiet handle", title: "Drag to move, or use the up and down arrow keys", "aria-label": `Move ${t.title}`,
        onpointerdown(e) {
            if (e.button) return;
            clearTimeout(moveTimer);
            moveTimer = null; // so a save still on its way doesn't redraw mid-drag
            handle.setPointerCapture(e.pointerId);
            dragging = moving = true;
            row.classList.add("moving");
        },
        onpointermove(e) {
            if (!dragging) return;
            while (row.nextElementSibling?.matches(".order-row") && e.clientY > middle(row.nextElementSibling)) moved = down();
            while (row.previousElementSibling?.matches(".order-row") && e.clientY < middle(row.previousElementSibling)) moved = up();
            if (e.clientY < 70) scrollBy(0, -14);
            else if (e.clientY > innerHeight - 70) scrollBy(0, 14);
        },
        onpointerup: drop,
        onpointercancel: drop,
        onkeydown(e) {
            const go = { ArrowUp: up, ArrowDown: down }[e.key];
            if (!go) return;
            e.preventDefault();
            if (go()) saveMoves(order, 500); // wait for more presses
        },
    }, icon("grip"));
    row.append(card, handle);
    row.dataset.track = t.id;
    return row;
}

async function reloadList() {
    const id = project?.id;
    try {
        const band = await call("band");
        if (project?.id !== id) return;
        const fresh = id && band.projects.find((p) => p.id === id);
        if (fresh && fresh.rev < project.rev) return; // from before the latest edit
        if (fresh) project = fresh;
        renderList(band);
    } catch (err) {
        toast(err.message);
    }
}

async function editProject(op) {
    const id = project.id;
    try {
        const edited = await call(`projects/${id}/edit`, op);
        if (project?.id === id) project = edited;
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
    if ((unsavedLyrics() && !confirm("Leave without saving your lyrics?")) || (recorder && !recorder.leaveOk())) {
        history.replaceState(null, "", currentHash);
        return;
    }
    const hash = (currentHash = location.hash);
    const [nextCode = "", ...rest] = hash.slice(1).split("/");
    const projectId = rest[0] === "project" ? rest[1] : null;
    const trackId = projectId ? null : rest[0];
    code = nextCode;
    recorder?.close();
    making?.abort();
    moving = false;
    player?.destroy();
    player = track = project = loop = lyricsBase = composerTime = hovered = null;
    mixId = "";
    mode = "mix";
    wantOriginal = false;
    notesOpen = false;
    sections = [];
    $("composer-text").value = $("lyrics").value = "";
    $("new-todo").reset();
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
            speed = 1;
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

for (const el of document.querySelectorAll("[data-icon]")) el.replaceWith(icon(el.dataset.icon));
$("me").onclick = askMe;
$("play").onclick = togglePlay;
$("loop").onclick = $("loop-section").onclick = toggleLoop;
$("loading-retry").onclick = () => player?.play();
$("more-notes").onclick = () => {
    notesOpen = !notesOpen;
    renderPlayer();
};
$("love").append(reactionIcon("❤️"));
$("love").onclick = () => react("❤️");
// One menu open at a time; choosing something (but not a speed), pressing elsewhere or
// Escape closes it. Pressing is pointerdown, as iPhones send no click for empty space.
const closeMenus = (when) => {
    for (const el of document.querySelectorAll(".menu[open]")) if (when(el)) el.open = false;
};
addEventListener("pointerdown", (e) => closeMenus((el) => !el.contains(e.target)));
addEventListener("click", (e) => closeMenus((el) => !el.contains(e.target) || (e.target.closest(".menu > div") && !e.target.closest("#speed, #speed-detail, #speed-reset"))));
addEventListener("keydown", (e) => {
    const open = e.key === "Escape" && document.querySelector(".menu[open]");
    if (!open) return;
    open.open = false;
    open.querySelector("summary").focus();
});
// With a mouse, the Markers and Parts menus open on hover; touch and keyboard still press them
for (const el of document.querySelectorAll(".menu.labelled")) {
    let over = false;
    el.onpointerenter = (e) => {
        if (e.pointerType === "mouse") el.open = over = true;
    };
    el.onpointerleave = (e) => {
        if (e.pointerType === "mouse" && !sliding) el.open = over = false;
    };
    el.querySelector("summary").onclick = (e) => {
        if (!over || !e.detail) return; // e.detail is 0 for the keyboard
        e.preventDefault(); // a click would close what hovering has just opened
        el.open = true;
    };
}
$("back-to-parts").onclick = () => {
    wantOriginal = false;
    listenTo(mixId, "stems");
};
$("edit-notes").onclick = editNotes;
$("tempo").onclick = editTempo;
$("speed").oninput = () => {
    sliding = true;
    renderSpeed(Number($("speed").value));
};
// Letting go where it started changes nothing, so there's no change event then
for (const type of ["pointerup", "touchend"]) addEventListener(type, () => (sliding = false));
$("speed").onchange = () => {
    sliding = false;
    setSpeed(1 + $("speed").value / 100);
};
$("speed-reset").onclick = () => setSpeed(1);
$("download-mp3").onclick = downloadMp3;
$("download-parts").onclick = downloadParts;
// Signed links go stale, so use the latest one when clicked
$("download-original").onclick = () => ($("download-original").href = fileById(mixId).downloadUrl);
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
$("new-todo").onsubmit = (e) => {
    e.preventDefault();
    addTodo();
};
$("edit-markers").onclick = editMarkers;
$("add-marker").onclick = addMarker;

// Waveform: click to seek, drag to loop
let drag = null;
const timeAt = (e, wave = $("wave")) => {
    const box = wave.getBoundingClientRect();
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
    if (activeUploads || unsavedLyrics() || recorder?.unsaved) e.preventDefault();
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
