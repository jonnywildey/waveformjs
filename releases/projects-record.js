// projects-record.js — recording a new part in the browser, in time with the others.
// Loaded after projects.js and uses its player, helpers and uploads.
//
// The microphone runs through the player's own audio clock, so every sample's place
// in the song is known. What's left is the time sound takes to get out to the
// headphones and back in, which browsers only estimate: the Timing slider corrects
// it by ear, and is remembered for next time.

const TAKE = "take"; // the recording's id among the player's voices
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class Recorder {
    constructor() {
        this.mix = mixId;
        this.trackId = track.id;
        this.state = "setup"; // → "counting" → "recording" → "review" → "saving"
        this.timing = store.get("band-record-timing") || 0; // ms, positive is later
        this.level = 0;
        this.name = "";
        this.render();
        this.openMic(store.get("band-record-mic"));
    }
    get busy() {
        return this.state === "counting" || this.state === "recording";
    }
    get unsaved() {
        return this.state === "recording" || this.state === "review" || this.state === "saving";
    }
    go(state) {
        this.state = state;
        this.render();
    }

    // ── Microphone ──
    async openMic(id) {
        this.closeMic();
        // These clean up speech, and ruin music
        const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
        const open = (audio) => navigator.mediaDevices.getUserMedia({ audio });
        try {
            if (navigator.audioSession) navigator.audioSession.type = "play-and-record";
            const stream = await (id ? open({ ...plain, deviceId: { exact: id } }).catch(() => open(plain)) : open(plain));
            if (this.closed) return stream.getTracks().forEach((t) => t.stop());
            this.stream = stream;
            this.problem = "";
            const mics = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput" && d.deviceId);
            this.mics = mics;
            this.micId = stream.getAudioTracks()[0].getSettings().deviceId;
            await this.connect();
        } catch (err) {
            this.problem = {
                NotAllowedError: "Your browser isn't allowed to use the microphone. Allow it in the browser's settings for this site, then try again.",
                NotFoundError: "No microphone found. Plug one in and try again.",
            }[err.name] || "Couldn't start the microphone. Check nothing else is using it, then try again.";
            console.warn(err);
        }
        if (!this.closed && this.state === "setup") this.render();
    }
    // Into the player's audio context, which changes when the parts do
    async connect() {
        const ctx = (this.ctx = player.ctx);
        await ctx.audioWorklet.addModule("record-worklet.js?v=08cf02f2");
        if (this.closed || this.ctx !== ctx || !this.stream) return;
        this.node?.disconnect();
        this.source?.disconnect();
        this.source = ctx.createMediaStreamSource(this.stream);
        this.node = new AudioWorkletNode(ctx, "recorder");
        this.node.port.onmessage = ({ data }) => this.heard(data);
        this.source.connect(this.node);
        this.node.connect(ctx.destination); // silent, but keeps it running
    }
    closeMic() {
        this.node?.disconnect();
        this.source?.disconnect();
        this.stream?.getTracks().forEach((t) => t.stop());
        this.node = this.source = this.stream = this.ctx = null;
        if (navigator.audioSession) navigator.audioSession.type = "playback";
    }
    heard({ frame, channels }) {
        for (const block of channels) for (let i = 0; i < block.length; i++) this.level = Math.max(this.level, Math.abs(block[i]));
        if (!this.begun) return;
        const at = frame - this.begun.frame;
        for (const [c, block] of channels.entries()) {
            const raw = (this.raw[c] ||= new Float32Array(this.raw[0].length));
            const from = Math.max(0, -at);
            const to = Math.min(block.length, raw.length - at);
            if (to > from) raw.set(block.subarray(from, to), at + from);
        }
        this.end = Math.min(this.raw[0].length, Math.max(this.end, at + channels[0].length));
    }

    // ── Recording ──
    async start() {
        this.detach();
        this.player = player;
        const { ctx } = player;
        ctx.resume(); // must be called inside the tap on iOS
        player.pause();
        setLoop(null);
        setSpeed(1); // the parts are recorded at the speed they're kept
        this.from = player.time >= duration() ? 0 : player.time;
        this.count = "Getting ready…";
        this.go("counting");
        const still = () => this.state === "counting" && player === this.player;
        await (player.ready ||= player.load());
        if (still() && this.ctx !== ctx) await this.connect().catch(() => {});
        if (still() && (!player.loaded || !this.node)) return this.go("setup");
        for (const n of [3, 2, 1]) {
            if (!still()) return;
            this.count = `Starting in ${n}…`;
            this.render();
            await wait(1000);
        }
        if (!still()) return;
        this.rate = ctx.sampleRate;
        this.raw = [new Float32Array(Math.ceil((duration() + 1) * this.rate))]; // room for the delay at the end
        this.end = 0;
        player.seek(this.from);
        await player.play();
        if (!still() || !player.playing) return player.pause();
        this.latency = (ctx.outputLatency || ctx.baseLatency || 0) + (this.stream.getAudioTracks()[0].getSettings().latency || 0);
        this.first = Math.round(this.from * this.rate);
        // The clock's reading when the song was at 0:00
        this.begun = { frame: Math.round((player.startedAt - this.from) * this.rate) };
        this.end = this.first;
        this.go("recording");
    }
    // Something else was pressed: playing, jumping or looping would lose the place
    interrupt() {
        if (this.state === "recording") this.stop();
        else if (this.state === "counting") this.go("setup");
    }
    async stop() {
        if (this.state !== "recording") return;
        this.go("review");
        this.player.pause();
        await wait(300); // the last notes are still on their way in
        this.begun = null;
        this.closeMic();
        if (this.closed) return;
        this.raw.forEach((side) => side.fill(0, 0, this.first)); // from before the start
        this.sound = this.mono();
        if (player === this.player) player.seek(this.from);
        this.place();
        this.render();
    }
    // One channel, at a sensible volume. With a mic in one side of a stereo
    // interface, averaging would halve it, so then use the louder side.
    mono() {
        const peak = (side) => side.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
        const [a, b] = this.raw;
        this.raw = null;
        let sound = a;
        if (b) {
            const [pa, pb] = [peak(a), peak(b)];
            if (Math.min(pa, pb) < Math.max(pa, pb) / 20) sound = pa > pb ? a : b;
            else for (let i = 0; i < a.length; i++) a[i] = (a[i] + b[i]) / 2;
        }
        const loudest = peak(sound);
        this.silent = loudest < 0.003;
        this.clipped = loudest > 0.99;
        const gain = this.silent ? 1 : Math.min(20, 0.8 / loudest);
        const fade = Math.round(0.005 * this.rate); // so it doesn't click
        for (let i = this.first; i < this.end; i++) sound[i] *= gain * Math.min(1, (i - this.first) / fade, (this.end - i) / fade);
        return sound;
    }

    // ── Listening back ──
    // Moves the recording to where it belongs, exactly as long as the other parts
    place() {
        const length = Math.ceil(player.duration * this.rate);
        const shift = Math.round((this.latency - this.timing / 1000) * this.rate);
        this.take = new Float32Array(length);
        const from = Math.max(0, shift);
        this.take.set(this.sound.subarray(from, from + length - Math.max(0, -shift)), Math.max(0, -shift));
        this.attach();
    }
    attach() {
        const voice = player.voices.get(TAKE) || { gain: player.ctx.createGain(), node: null };
        voice.gain.connect(player.output);
        voice.buffer = player.ctx.createBuffer(1, this.take.length, this.rate);
        voice.buffer.copyToChannel(this.take, 0);
        player.voices.set(TAKE, voice);
        player.output.gain.value = Math.min(1, 0.98 / player.summedPeak());
        if (player.playing) player.seek(player.time);
    }
    detach() {
        const voice = player?.voices?.get(TAKE);
        if (!voice) return;
        voice.node?.stop();
        voice.gain.disconnect();
        player.voices.delete(TAKE);
        if (player.loaded) player.output.gain.value = Math.min(1, 0.98 / player.summedPeak());
    }
    again() {
        if (player.playing) player.pause();
        this.detach();
        this.take = this.sound = null;
        this.go("setup");
        this.openMic(this.micId);
    }
    async save() {
        player.pause();
        this.go("saving");
        const { signal } = (this.abort = new AbortController());
        try {
            let side = this.take;
            let rate = this.rate;
            if (![32000, 44100, 48000].includes(rate)) { // what MP3s can be
                const convert = new OfflineAudioContext(1, Math.ceil((side.length / rate) * 44100), 44100);
                const node = convert.createBufferSource();
                node.buffer = convert.createBuffer(1, side.length, rate);
                node.buffer.copyToChannel(side, 0);
                node.connect(convert.destination);
                node.start();
                side = (await convert.startRendering()).getChannelData(0);
                rate = 44100;
            }
            const mp3 = await encodeMp3({ left: side.slice(), right: side.slice(), rate }, signal, (text, fraction) => {
                $("record-progress").value = fraction;
            });
            if (this.closed) return;
            store.set("band-record-timing", this.timing);
            const file = new File([mp3], `${safeName(this.name)}.mp3`, { type: "audio/mpeg" });
            startUpload(`tracks/${this.trackId}`, file, { kind: "stem", name: this.name, description: "", mixId: this.mix }, applyTrack);
            this.close();
        } catch (err) {
            if (this.closed) return;
            toast(err.message);
            this.go("review");
        }
    }
    close() {
        this.closed = true;
        this.abort?.abort();
        this.begun = null;
        if (this.state !== "setup") player?.pause();
        this.detach();
        this.closeMic();
        $("recorder").hidden = true;
        recorder = null;
    }
    askToClose() {
        if (this.leaveOk()) this.close();
    }
    leaveOk() {
        return !this.unsaved || confirm("Throw away your recording?");
    }

    // ── On the page ──
    // Called on every frame
    tick(t) {
        // The mix or its parts went away under us
        if (this.mix !== mixId || mode !== "stems") return this.close();
        if (this.state === "recording" && (player !== this.player || !player.playing)) return this.stop();
        if (this.state === "setup" && this.stream && this.ctx && this.ctx !== player.ctx) this.connect().catch(() => {});
        if (this.state === "review" && this.take && player.loaded && !player.voices.has(TAKE)) this.attach();
        const put = (id, text) => $(id) && $(id).textContent !== text && ($(id).textContent = text);
        put("record-from", `Starts from ${fmt(t)}. Tap a part's waveform to start somewhere else.`);
        put("record-time", `Recording, ${fmt(t)}`);
        const play = $("record-play");
        const label = player.playing ? "Pause" : "Play";
        if (play && play.title !== label) {
            play.title = label;
            play.setAttribute("aria-label", label);
            play.replaceChildren(icon(label.toLowerCase()));
        }
        const bar = $("record-level");
        if (bar) {
            bar.value = Math.max(this.level, bar.value * 0.93); // falls slowly, so it's readable
            if (this.level > 0.99) put("record-hint", "That's too loud. Turn your input down, or move back a bit.");
            this.level = 0;
        }
    }
    render() {
        const button = (textContent, title, onclick, className = "") => h("button", { type: "button", textContent, title, onclick, className });
        const text = (textContent, props = {}) => h("p", { className: "dim", textContent, ...props });
        const row = (...items) => h("div", { className: "row" }, ...items);
        const meter = () => h("progress", { id: "record-level", max: 1, value: 0, "aria-label": "How loud you are" });
        const parts = {
            setup: () => [
                text("Put headphones on, or the microphone will pick up the other parts too. Wired ones are best, as Bluetooth adds a delay. Turn off any part you're replacing."),
                this.problem && h("p", { className: "warning", textContent: this.problem }),
                this.stream && this.mics?.length > 1 && h("label", { className: "dim" }, "Microphone ",
                    h("select", { title: "Which microphone or input to use", onchange: (e) => { store.set("band-record-mic", e.target.value); this.openMic(e.target.value); } },
                        ...this.mics.map((m, i) => h("option", { value: m.deviceId, selected: m.deviceId === this.micId, textContent: m.label || `Microphone ${i + 1}` })))),
                this.stream && meter(),
                this.stream && text("Play something to check the bar moves.", { id: "record-hint" }),
                this.stream && text("", { id: "record-from" }),
                row(this.problem ? button("Try again", "Ask for the microphone again", () => this.openMic(this.micId), "primary")
                    : h("button", { type: "button", className: "primary", title: "Counts you in, then plays the parts while you record", disabled: !this.stream, onclick: () => this.start() }, icon("mic"), this.stream ? " Start recording" : " Waiting for the microphone…"),
                    button("Close", "Stop using the microphone", () => this.close(), "quiet")),
            ],
            counting: () => [h("p", { className: "record-big", role: "status", textContent: this.count }), row(button("Cancel", "Don't record yet", () => this.interrupt()))],
            recording: () => [
                h("p", { className: "record-big live", id: "record-time" }), meter(), text("", { id: "record-hint" }),
                row(button("Stop", "Finish recording and listen back", () => this.stop(), "primary")),
            ],
            review: () => (this.take ? [
                this.silent ? h("p", { className: "warning", textContent: "That came out silent. Check the right microphone is chosen, then record again." })
                    : text(`Press play to hear it with the other parts. If you sound early or late, move the slider until it fits.${this.clipped ? " Some of it was too loud and may crackle." : ""}`),
                h("div", { className: "stem-wave", title: "Tap to jump here", onclick: (e) => seek(timeAt(e, e.currentTarget)) }, h("canvas", { id: "record-wave" }), h("div", { className: "playhead" })),
                row(h("button", { type: "button", id: "record-play", className: "primary", title: "Play", "aria-label": "Play", onclick: togglePlay }, icon("play")),
                    h("label", { className: "row dim", title: "If you sound late, move it earlier. It's remembered for next time" }, "Earlier",
                        h("input", { type: "range", min: -400, max: 400, step: 5, value: this.timing, title: "Timing", "aria-label": "Timing",
                            oninput: (e) => {
                                this.timing = Number(e.target.value);
                                $("record-timing").textContent = this.timingText();
                                clearTimeout(this.placing);
                                this.placing = setTimeout(() => this.state === "review" && this.take && this.place(), 120);
                            } }), "Later"),
                    h("span", { id: "record-timing", className: "dim time", textContent: this.timingText() })),
                h("form", { className: "row", onsubmit: (e) => { e.preventDefault(); clearTimeout(this.placing); this.place(); this.save(); } },
                    h("input", { value: this.name, required: true, maxLength: 200, placeholder: "What is it? e.g. Bass", "aria-label": "Name of the part", oninput: (e) => (this.name = e.target.value.trim()) }),
                    h("button", { className: "primary", textContent: "Add part", title: "Save it as an MP3 for everyone" }),
                    button("Record again", "Replace this recording with a new one", () => this.leaveOk() && this.again()),
                    button("Throw away", "Delete this recording", () => this.askToClose(), "quiet")),
            ] : [text("Just a moment…")]),
            saving: () => [text("Making the MP3…"), h("progress", { id: "record-progress", max: 1, value: 0, "aria-label": "Progress" })],
        }[this.state]();
        $("recorder").hidden = false;
        $("recorder-body").replaceChildren(...parts.filter(Boolean));
        if (this.state === "review" && this.take) {
            const peaks = Array.from({ length: PEAKS }, (_, i) => {
                let max = 0;
                for (let k = Math.floor((i * this.take.length) / PEAKS), end = ((i + 1) * this.take.length) / PEAKS; k < end; k += 4) max = Math.max(max, Math.abs(this.take[k]));
                return Math.round(max * 100);
            });
            drawPeaks($("record-wave"), peaks, accent());
        }
    }
    timingText() {
        return this.timing ? `${Math.abs(this.timing)} ms ${this.timing > 0 ? "later" : "earlier"}` : "";
    }
}

function openRecorder() {
    if (!recorder) {
        if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode)
            return toast(isSecureContext ? "This browser can't record. Try an up-to-date Chrome or Safari." : "Recording only works on the online version, or on this computer at localhost.");
        if (ofKind("stem").length >= MAX_STEMS) return toast(`A mix can have up to ${MAX_STEMS} parts. Delete one first.`);
        if (mode !== "stems") {
            wantOriginal = false;
            listenTo(mixId, "stems");
        }
        recorder = new Recorder();
    }
    $("recorder").scrollIntoView({ behavior: "smooth", block: "center" });
}
$("record-part").onclick = openRecorder;
