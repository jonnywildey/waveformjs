// record-worklet.js — passes microphone audio to the page in blocks, each stamped
// with its position on the audio clock: { frame, channels: [Float32Array, …] }
const BLOCK = 1024;

class Recorder extends AudioWorkletProcessor {
    constructor() {
        super();
        this.used = 0;
    }
    process([input]) {
        if (!input.length) return true;
        if (!this.used) {
            this.frame = currentFrame;
            this.channels = input.map(() => new Float32Array(BLOCK));
        }
        for (const [c, block] of this.channels.entries()) block.set(input[Math.min(c, input.length - 1)], this.used);
        this.used += input[0].length;
        if (this.used >= BLOCK) {
            this.port.postMessage({ frame: this.frame, channels: this.channels });
            this.used = 0;
        }
        return true;
    }
}
registerProcessor("recorder", Recorder);
