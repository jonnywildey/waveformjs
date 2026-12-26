// pitch-worklet.js — puts the pitch back when the parts play slower or faster.
// The parts run at another speed, which changes their pitch like a tape would, and
// their sum comes through here. Reading it back at 1/speed corrects the pitch, but
// drifts towards or away from what's arriving, so every so often it jumps by a
// stretch that sounds alike and crossfades (this is known as WSOLA).
const SIZE = 1 << 15; // samples of history, a power of two
const MASK = SIZE - 1;

class Pitch extends AudioWorkletProcessor {
    constructor({ processorOptions: { speed } }) {
        super();
        const ms = (n) => Math.round((n / 1000) * sampleRate);
        this.ratio = 1 / speed;
        this.fade = ms(12);
        this.span = Math.ceil(this.fade * this.ratio); // how much a crossfade reads
        this.near = ms(20 * this.ratio); // shortest and longest jumps
        this.far = ms(45 * this.ratio);
        // Closest it may get to what's arriving: comparing looks a whole crossfade ahead
        this.margin = this.span + 4;
        this.limit = this.margin + this.far + this.span; // furthest behind, when playing faster
        this.rings = [];
        this.smooth = new Float32Array(SIZE); // mono without the very top, to compare by
        this.written = 0;
        this.read = -this.margin - (this.ratio > 1 ? this.near : 0);
        this.old = 0; // where the sound being faded out is read
        this.fading = 0; // samples of crossfade left
        this.port.onmessage = () => (this.over = true);
    }
    // How alike the sound is at two places, from -1 to 1
    likeness(a, b, step) {
        const { smooth } = this;
        let ab = 0, aa = 1e-9, bb = 1e-9;
        for (let i = 0; i < this.span; i += step) {
            const x = smooth[(a + i) & MASK];
            const y = smooth[(b + i) & MASK];
            ab += x * y;
            aa += x * x;
            bb += y * y;
        }
        return ab / Math.sqrt(aa * bb);
    }
    jump(direction) {
        const from = Math.floor(this.read);
        let best = this.near, score = -2;
        const attempt = (by, step) => {
            const s = this.likeness(from, from + direction * by, step);
            if (s > score) [score, best] = [s, by];
        };
        for (let by = this.near; by <= this.far; by += 4) attempt(by, 4);
        const rough = best;
        score = -2;
        for (let by = Math.max(this.near, rough - 3); by <= Math.min(this.far, rough + 3); by++) attempt(by, 1);
        this.old = this.read;
        this.read += direction * best;
        this.fading = this.fade;
    }
    process([input], [output]) {
        if (this.over) return false;
        const length = output[0].length;
        for (let c = 0; c < output.length; c++) {
            const ring = (this.rings[c] ||= new Float32Array(SIZE));
            const data = input[Math.min(c, input.length - 1)];
            for (let i = 0; i < length; i++) ring[(this.written + i) & MASK] = data ? data[i] : 0;
        }
        const { rings, smooth } = this;
        for (let i = this.written; i < this.written + length; i++) {
            let sum = 0;
            for (const ring of rings) for (let k = 0; k < 4; k++) sum += ring[(i - k) & MASK];
            smooth[i & MASK] = sum;
        }
        this.written += length;

        for (let i = 0; i < length; i++) {
            const behind = this.written - length + i - this.read;
            if (!this.fading) {
                if (this.ratio > 1 && behind < this.margin) this.jump(-1);
                else if (this.ratio < 1 && behind > this.limit) this.jump(1);
            }
            const mix = this.fading ? 0.5 - 0.5 * Math.cos(Math.PI * (1 - this.fading / this.fade)) : 1;
            for (let c = 0; c < output.length; c++) {
                let v = mix * at(rings[c], this.read);
                if (this.fading) v += (1 - mix) * at(rings[c], this.old);
                output[c][i] = v;
            }
            this.read += this.ratio;
            if (this.fading) {
                this.old += this.ratio;
                this.fading--;
            }
        }
        return true;
    }
}

// The value between samples, on a smooth curve through the four around it
function at(ring, position) {
    const i = Math.floor(position);
    const t = position - i;
    const a = ring[(i - 1) & MASK], b = ring[i & MASK], c = ring[(i + 1) & MASK], d = ring[(i + 2) & MASK];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

registerProcessor("pitch", Pitch);
