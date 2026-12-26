// mp3-worker.js — turns a stereo mix into an MP3 away from the page, so the page
// stays responsive. Takes { left, right, rate } (Float32Arrays), posts { progress }
// from 0 to 1, then { mp3 } as a Blob.
importScripts("vendor/lame.min.js");

const KBPS = 192;
const BLOCK = 1152 * 20; // MP3 frames hold 1152 samples

// Encoding adds a little silence at the start (~25 ms once decoded) and end. The
// "Info" frame, as written by LAME, tells players how much to skip, so the MP3 stays
// in time with what went in. Any player that doesn't know it just plays silence.
function infoFrame(audio, rate, samples) {
    const size = Math.floor((144000 * KBPS) / rate);
    const isPadded = (at) => (audio[at + 2] >> 1) & 1;
    let frames = 0;
    for (let at = 0; at + 4 < audio.length; at += size + isPadded(at)) frames++;
    const delay = 576;
    const padding = Math.min(4095, Math.max(0, frames * 1152 - delay - samples));

    const frame = new Uint8Array(size);
    const view = new DataView(frame.buffer);
    frame.set(audio.subarray(0, 4)); // same format as the rest
    frame[1] |= 1; // no checksum
    frame[2] &= ~2; // not padded
    const text = (at, s) => frame.set(Array.from(s, (c) => c.charCodeAt(0)), at);
    text(36, "Info");
    view.setUint32(40, 15); // has frames, bytes, seek table, quality
    view.setUint32(44, frames);
    view.setUint32(48, audio.length + size);
    for (let i = 0; i < 100; i++) frame[52 + i] = Math.floor((i * 256) / 100);
    text(156, "LAME3.100");
    frame[165] = 1; // constant bitrate
    frame[176] = KBPS;
    frame[177] = delay >> 4;
    frame[178] = ((delay & 15) << 4) | (padding >> 8);
    frame[179] = padding & 255;
    view.setUint32(184, audio.length + size);
    // Some players check this checksum of everything before it
    let crc = 0;
    for (let i = 0; i < 190; i++) {
        crc ^= frame[i];
        for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
    }
    view.setUint16(190, crc);
    return frame;
}

onmessage = ({ data: { left, right, rate } }) => {
    // Parts that are fine alone can clip when added up, so turn it down to fit
    let peak = 0;
    for (const side of [left, right]) for (let i = 0; i < side.length; i++) peak = Math.max(peak, Math.abs(side[i]));
    const gain = 32767 * Math.min(1, 0.98 / (peak || 1));
    const toInt16 = (side, at) => Int16Array.from(side.subarray(at, at + BLOCK), (v) => Math.round(v * gain));

    const encoder = new lamejs.Mp3Encoder(2, rate, KBPS);
    const chunks = [];
    for (let at = 0; at < left.length; at += BLOCK) {
        chunks.push(encoder.encodeBuffer(toInt16(left, at), toInt16(right, at)));
        if ((at / BLOCK) % 10 === 0) postMessage({ progress: at / left.length });
    }
    chunks.push(encoder.flush());
    const audio = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
    chunks.reduce((at, c) => (audio.set(c, at), at + c.length), 0);
    postMessage({ mp3: new Blob([infoFrame(audio, rate, left.length), audio], { type: "audio/mpeg" }) });
};
