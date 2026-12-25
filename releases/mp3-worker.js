// mp3-worker.js — turns a stereo mix into an MP3 away from the page, so the page
// stays responsive. Takes { left, right, rate } (Float32Arrays), posts { progress }
// from 0 to 1, then { mp3 } as a Blob.
importScripts("vendor/lame.min.js");

const KBPS = 192;
const BLOCK = 1152 * 20; // MP3 frames hold 1152 samples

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
    postMessage({ mp3: new Blob(chunks, { type: "audio/mpeg" }) });
};
