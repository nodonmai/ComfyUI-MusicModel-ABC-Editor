export const SECTION_COLORS = {
    intro: "#3b82f6",
    verse: "#14b8a6",
    "pre-chorus": "#06b6d4",
    chorus: "#ec4899",
    "post-chorus": "#f43f5e",
    bridge: "#f59e0b",
    interlude: "#8b5cf6",
    solo: "#f97316",
    outro: "#64748b",
    instrumental: "#10b981",
};

export const SECTION_LABELS = [
    "intro",
    "verse",
    "pre-chorus",
    "chorus",
    "post-chorus",
    "bridge",
    "interlude",
    "solo",
    "outro",
    "instrumental",
];

export const ENDING_OPTIONS = [
    ["ring_out", "Ring-Out (+Tail)"],
    ["cadence", "Cadence (V7→I)"],
    ["flourish", "Flourish Coda"],
    ["ritardando", "Ritardando Close"],
    ["fade_out", "Fade Out (Hold + Tail)"],
];

export const CHORD_PRESET_OPTIONS = [
    ["none", "Chords: Original / Remix"],
    ["pop_anthem", "Preset: Pop Anthem (I-V-vi-IV)"],
    ["emotional_ballad", "Preset: Emotional Ballad (vi-IV-I-V)"],
    ["doowop_50s", "Preset: Doo-Wop 50s (I-vi-IV-V)"],
    ["jazz_251", "Preset: Jazz ii7-V7-Imaj7-vi7"],
    ["neosoul", "Preset: Neo-Soul (IVmaj7-iii7-ii7-I)"],
    ["epic_minor", "Preset: Epic Minor (i-VII-VI-V7)"],
    ["synthwave", "Preset: Synthwave (i-VI-iv-v)"],
    ["lofi_chill", "Preset: Lo-Fi Chill (ii7-V7-I-vi7)"],
    ["blues_4bar", "Preset: Blues 4-Bar (I7-IV7-I7-V7)"],
    ["pachelbel_canon", "Preset: Pachelbel Canon (8-bar)"],
    ["anime_royal", "Preset: Royal Road / J-Pop (IVmaj7-V7-iii7-vi7)"],
    ["rock_mixolydian", "Preset: Classic Rock (I-bVII-IV-I)"],
    ["andalusian", "Preset: Andalusian / Dramatic (i-VII-VI-V7)"],
    ["dreamy_pop", "Preset: Dream Pop (Imaj7-IVmaj7-Vsus4)"],
    ["gospel_turnaround", "Preset: Gospel / Emotional (I-III7-IV-iv)"],
    ["dark_cinematic", "Preset: Dark Phrygian (i-bII-bVII-i)"],
    ["edm_anthem", "Preset: EDM / Festival (i-VI-III-VII)"],
    ["custom", "Custom Chords (Type below)"],
];

export function buildPresetOptions(userPresets = {}, noneLabel = "Chords: Original / Remix") {
    const opts = [[ "none", noneLabel ]];
    for (const [val, lbl] of CHORD_PRESET_OPTIONS) {
        if (val === "none" || val === "custom") continue;
        opts.push([val, lbl]);
    }
    for (const [pid, pdata] of Object.entries(userPresets || {})) {
        if (pdata && Array.isArray(pdata.chords)) {
            const preview = pdata.chords.slice(0, 4).join("-");
            opts.push([pid, `★ User: ${pdata.name || pid} (${preview})`]);
        }
    }
    opts.push(["custom", "Custom Chords (Type below)"]);
    return opts;
}

// Canonical key-signature choices: 12 unique major + 12 unique minor keys.
// Enharmonic duplicates are removed (no F#/C# major, no D#m; Gb + Ebm kept).
export const KEY_SIGNATURE_GROUPS = [
    {
        label: "♯ Major — Natural / Sharp",
        color: "#fde047",
        items: [
            ["C", "C major (0)"],
            ["G", "G major · 1♯"],
            ["D", "D major · 2♯"],
            ["A", "A major · 3♯"],
            ["E", "E major · 4♯"],
            ["B", "B major · 5♯"],
        ],
    },
    {
        label: "♭ Major — Flat",
        color: "#fb923c",
        items: [
            ["F", "F major · 1♭"],
            ["Bb", "Bb major · 2♭"],
            ["Eb", "Eb major · 3♭"],
            ["Ab", "Ab major · 4♭"],
            ["Db", "Db major · 5♭"],
            ["Gb", "Gb major · 6♭"],
        ],
    },
    {
        label: "♯ Minor — Natural / Sharp",
        color: "#93c5fd",
        items: [
            ["Am", "A minor (0)"],
            ["Em", "E minor · 1♯"],
            ["Bm", "B minor · 2♯"],
            ["F#m", "F# minor · 3♯"],
            ["C#m", "C# minor · 4♯"],
            ["G#m", "G# minor · 5♯"],
        ],
    },
    {
        label: "♭ Minor — Flat",
        color: "#c4b5fd",
        items: [
            ["Dm", "D minor · 1♭"],
            ["Gm", "G minor · 2♭"],
            ["Cm", "C minor · 3♭"],
            ["Fm", "F minor · 4♭"],
            ["Bbm", "Bb minor · 5♭"],
            ["Ebm", "Eb minor · 6♭"],
        ],
    },
];

export const ALL_KEYS = [
    "keep",
    ...KEY_SIGNATURE_GROUPS.flatMap((group) => group.items.map(([value]) => value)),
];

// Labels for legacy/saved keys that are no longer in the canonical list
// (enharmonic duplicates and theoretical 7-accidental keys).
export const EXTRA_KEY_LABELS = {
    "F#": "F# major · 6♯ (enharmonic of Gb)",
    "C#": "C# major · 7♯ (enharmonic of Db)",
    "Cb": "Cb major · 7♭ (enharmonic of B)",
    "D#m": "D# minor · 6♯ (enharmonic of Ebm)",
    "A#m": "A# minor · 7♯ (enharmonic of Bbm)",
    "Abm": "Ab minor · 7♭ (enharmonic of G#m)",
};

export function getSectionColor(label) {
    const k = (label || "").toLowerCase().trim();
    for (const [key, col] of Object.entries(SECTION_COLORS)) {
        if (k.includes(key)) return col;
    }
    return "#6366f1";
}

export function hexToRgba(hex, alpha) {
    const clean = (hex || "#6366f1").replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16) || 99;
    const g = parseInt(clean.slice(2, 4), 16) || 102;
    const b = parseInt(clean.slice(4, 6), 16) || 241;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function fmtTime(sec) {
    const total = Math.max(0, Math.round(Number(sec || 0)));
    const m = Math.floor(total / 60);
    const s = (total % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
}

export const PREVIEW_INSTRUMENTS = [
    ["piano", "Piano"],
    ["guitar", "Guitar"],
    ["vocal_aah", "Vocal Aah"],
    ["flute", "Flute"],
    ["soft_beep", "Soft Beep"],
];

// Lightweight WebAudio synth patches (no samples / downloads).
// waves are harmonic amplitudes for PeriodicWave: [DC, fundamental, 2nd, 3rd, ...]
const PREVIEW_INSTRUMENT_PATCHES = {
    piano: {
        wave: [0, 1, 0.42, 0.20, 0.10, 0.05],
        attack: 0.006,
        release: 0.10,
        decayLevel: 0.28,
        decayTime: 0.45,
        cutoff: 3400,
        cutoffSweep: 2200,
        gain: 1.0,
    },
    guitar: {
        wave: [0, 1, 0.66, 0.40, 0.25, 0.14, 0.08],
        attack: 0.004,
        release: 0.09,
        decayLevel: 0.20,
        decayTime: 0.32,
        cutoff: 2700,
        cutoffSweep: 1000,
        gain: 0.95,
    },
    vocal_aah: {
        wave: [0, 1, 0.55, 0.30, 0.18, 0.10, 0.07, 0.04],
        attack: 0.07,
        release: 0.16,
        decayLevel: 0.75,
        decayTime: 0.25,
        cutoff: 1700,
        cutoffSweep: 1300,
        vibratoRate: 5.2,
        vibratoCents: 7,
        gain: 1.05,
    },
    flute: {
        wave: [0, 1, 0.12, 0.04],
        attack: 0.045,
        release: 0.12,
        decayLevel: 0.85,
        decayTime: 0.20,
        cutoff: 3000,
        cutoffSweep: 2400,
        vibratoRate: 4.8,
        vibratoCents: 5,
        gain: 1.0,
    },
    soft_beep: {
        wave: [0, 1],
        attack: 0.025,
        release: 0.14,
        decayLevel: 0.65,
        decayTime: 0.20,
        cutoff: 1500,
        cutoffSweep: 1100,
        gain: 0.72,
    },
};

export class MiniABCSynth {
    constructor() {
        this.ctx = null;
        this.isPlaying = false;
        this.isPaused = false;
        this.timers = [];
        this.nodes = [];
        this.instrument = "piano";
        this._waveCache = {};
        this.playback = null;
        this._onSectionChange = null;
        this._onDone = null;
        this._duration = 0;
        this._startOffset = 0;
        this._startCtxTime = 0;
        this._positionSec = 0;
        this.mixer = {
            master: { vol: 1.0, muted: false },
            ins: { vol: 0.7, muted: false },
            chords: { vol: 0.45, muted: false },
            vocal: { vol: 0.8, muted: false },
        };
        this.gainNodes = { master: null, ins: null, chords: null, vocal: null };
    }

    setInstrument(id) {
        this.instrument = PREVIEW_INSTRUMENT_PATCHES[id] ? id : "piano";
    }

    _getWave(id) {
        const patch = PREVIEW_INSTRUMENT_PATCHES[id] || PREVIEW_INSTRUMENT_PATCHES.piano;
        if (!this._waveCache[id]) {
            const imag = new Float32Array(patch.wave);
            const real = new Float32Array(imag.length);
            this._waveCache[id] = this.ctx.createPeriodicWave(real, imag);
        }
        return this._waveCache[id];
    }

    _ensureContextAndBuses() {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return false;
        if (!this.ctx) this.ctx = new AudioCtx();
        if (this.ctx.state === "suspended") this.ctx.resume();
        if (!this.gainNodes.master) {
            const mg = this.ctx.createGain();
            mg.connect(this.ctx.destination);
            this.gainNodes.master = mg;
        }
        for (const ch of ["ins", "chords", "vocal"]) {
            if (!this.gainNodes[ch]) {
                const gn = this.ctx.createGain();
                gn.connect(this.gainNodes.master);
                this.gainNodes[ch] = gn;
            }
        }
        this.applyMixerGains();
        return true;
    }

    applyMixerGains() {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const masterVol = this.mixer.master?.muted ? 0 : (this.mixer.master?.vol ?? 1);
        const vGain = this.mixer.vocal.muted ? 0 : this.mixer.vocal.vol;
        const iGain = this.mixer.ins.muted ? 0 : this.mixer.ins.vol;
        const cGain = this.mixer.chords.muted ? 0 : this.mixer.chords.vol;
        this.gainNodes.master?.gain.setTargetAtTime(masterVol, now, 0.015);
        this.gainNodes.vocal?.gain.setTargetAtTime(vGain, now, 0.015);
        this.gainNodes.ins?.gain.setTargetAtTime(iGain, now, 0.015);
        this.gainNodes.chords?.gain.setTargetAtTime(cGain, now, 0.015);
    }

    get duration() {
        return Math.max(0, Number(this._duration || this.playback?.duration_sec || 0));
    }

    getCurrentTime() {
        if (this.isPlaying && this.ctx) {
            const elapsed = Math.max(0, this.ctx.currentTime - this._startCtxTime);
            return Math.max(0, Math.min(this.duration, this._startOffset + elapsed));
        }
        return Math.max(0, Math.min(this.duration || Number(this.playback?.duration_sec || 0), Number(this._positionSec) || 0));
    }

    _clearScheduled() {
        for (const t of this.timers) clearTimeout(t);
        this.timers = [];
        for (const n of this.nodes) {
            try { n.stop(); } catch (_) {}
            try { n.disconnect(); } catch (_) {}
        }
        this.nodes = [];
    }

    stop(onStop) {
        this._clearScheduled();
        this.isPlaying = false;
        this.isPaused = false;
        this._positionSec = 0;
        this._startOffset = 0;
        if (onStop) onStop();
    }

    pause() {
        if (!this.isPlaying) return false;
        const pos = this.getCurrentTime();
        this._clearScheduled();
        this._positionSec = pos;
        this.isPlaying = false;
        this.isPaused = true;
        return true;
    }

    resume() {
        if (!this.isPaused || !this.playback) return false;
        this._scheduleFrom(this._positionSec);
        return true;
    }

    seek(sec) {
        const dur = Math.max(0, Number(this._duration || this.playback?.duration_sec || 0));
        const pos = Math.max(0, Math.min(dur, Number(sec) || 0));
        this._positionSec = pos;
        if (this.isPlaying) this._scheduleFrom(pos);
    }

    play(playback, onSectionChange, onDone, startAtSec = 0) {
        this._clearScheduled();
        this.playback = playback || null;
        this._onSectionChange = typeof onSectionChange === "function" ? onSectionChange : null;
        this._onDone = typeof onDone === "function" ? onDone : null;
        this._duration = Math.max(0, Number(playback?.duration_sec) || 0);
        this.isPlaying = false;
        this.isPaused = false;
        this._positionSec = 0;
        this._startOffset = 0;

        const hasPlayableEvents = Boolean(playback && (playback.notes?.length || playback.chords?.length));
        const hasTimelineDuration = Boolean(playback && Number(playback.duration_sec) > 0);
        if (!playback || (!hasPlayableEvents && !hasTimelineDuration)) {
            if (this._onDone) this._onDone();
            return false;
        }
        let start = Math.max(0, Number(startAtSec) || 0);
        if (start >= this._duration - 1e-4) start = 0;
        this._positionSec = start;
        this._scheduleFrom(start);
        return true;
    }

    _scheduleFrom(offsetSec) {
        this._clearScheduled();
        if (!this.playback || !this._ensureContextAndBuses()) {
            this.isPlaying = false;
            return;
        }
        const playback = this.playback;
        const duration = Math.max(0, Number(this._duration || playback.duration_sec) || 0);
        this._startOffset = Math.max(0, Math.min(duration, Number(offsetSec) || 0));
        this._positionSec = this._startOffset;
        this.isPlaying = true;
        this.isPaused = false;

        const t0 = this.ctx.currentTime + 0.04;
        this._startCtxTime = t0;
        const offset = this._startOffset;
        const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
        const instrumentId = PREVIEW_INSTRUMENT_PATCHES[this.instrument] ? this.instrument : "piano";
        const patch = PREVIEW_INSTRUMENT_PATCHES[instrumentId];

        const scheduleNote = (startS, durS, freq, gainPeak, busNode, isChord = false) => {
            const t = t0 + startS;
            const end = t + Math.max(0.05, durS);

            const osc = this.ctx.createOscillator();
            osc.setPeriodicWave(this._getWave(instrumentId));
            osc.frequency.setValueAtTime(freq, t);

            const filter = this.ctx.createBiquadFilter();
            filter.type = "lowpass";
            filter.frequency.setValueAtTime(patch.cutoff, t);
            if (patch.cutoffSweep) {
                filter.frequency.exponentialRampToValueAtTime(Math.max(80, patch.cutoffSweep), end);
            }
            if (patch.q) filter.Q.setValueAtTime(patch.q, t);

            const g = this.ctx.createGain();
            const peak = Math.max(0.0001, gainPeak * patch.gain * (isChord ? 0.72 : 1));
            const atk = Math.min(patch.attack, durS * 0.25);
            const rel = Math.min(patch.release, durS * 0.35);
            const tAtkEnd = t + atk;
            const tRelStart = Math.max(tAtkEnd, end - rel);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(peak, tAtkEnd);
            if (patch.decayLevel != null && tRelStart > tAtkEnd + 0.02) {
                const decayDur = Math.min(patch.decayTime, tRelStart - tAtkEnd);
                const sustainLevel = Math.max(0.0001, peak * patch.decayLevel);
                g.gain.exponentialRampToValueAtTime(sustainLevel, tAtkEnd + decayDur);
                if (tRelStart > tAtkEnd + decayDur + 0.001) {
                    g.gain.setValueAtTime(sustainLevel, tRelStart);
                }
            } else if (tRelStart > tAtkEnd + 0.001) {
                g.gain.setValueAtTime(peak, tRelStart);
            }
            g.gain.exponentialRampToValueAtTime(0.0001, end);

            osc.connect(filter);
            filter.connect(g);
            g.connect(busNode);
            osc.start(t);
            osc.stop(end + 0.03);
            this.nodes.push(osc, filter, g);

            if (patch.vibratoRate) {
                const lfo = this.ctx.createOscillator();
                const lfoGain = this.ctx.createGain();
                lfo.type = "sine";
                lfo.frequency.setValueAtTime(patch.vibratoRate, t);
                lfoGain.gain.setValueAtTime(patch.vibratoCents || 5, t);
                lfo.connect(lfoGain);
                lfoGain.connect(osc.detune);
                lfo.start(t);
                lfo.stop(end + 0.03);
                this.nodes.push(lfo, lfoGain);
            }
        };

        for (const [s, d, midi, vIdx] of (playback.notes || [])) {
            if (d <= 0) continue;
            const endS = s + d;
            if (endS <= offset + 1e-4) continue;
            const relStart = Math.max(0, s - offset);
            const relDur = Math.max(0.04, endS - offset - relStart);
            if (vIdx === 0) {
                scheduleNote(relStart, relDur, midiToFreq(midi), 0.16, this.gainNodes.vocal);
            } else {
                scheduleNote(relStart, relDur, midiToFreq(midi), 0.14, this.gainNodes.ins);
            }
        }
        for (const [s, d, rootPc, ivs] of (playback.chords || [])) {
            if (d <= 0) continue;
            const endS = s + d;
            if (endS <= offset + 1e-4) continue;
            const relStart = Math.max(0, s - offset);
            const relDur = Math.max(0.04, endS - offset - relStart);
            for (const iv of ivs) {
                const midi = 48 + ((rootPc + iv) % 12);
                scheduleNote(relStart, relDur, midiToFreq(midi), 0.07, this.gainNodes.chords, true);
            }
        }

        for (const sp of (playback.section_spans || [])) {
            const spStart = Number(sp.start_s) || 0;
            const spEnd = Number(sp.end_s) || 0;
            if (spEnd <= offset + 1e-4) continue;
            const delayMs = Math.max(0, (Math.max(0, spStart - offset)) * 1000);
            const tid = setTimeout(() => {
                if (this.isPlaying && this._onSectionChange) this._onSectionChange(sp.index);
            }, delayMs);
            this.timers.push(tid);
        }

        const remainingSec = Math.max(0, duration - offset);
        const endTimer = setTimeout(() => {
            if (!this.isPlaying) return;
            const cb = this._onDone;
            this.stop();
            if (cb) cb();
        }, Math.max(200, (remainingSec + 0.15) * 1000));
        this.timers.push(endTimer);
    }
}

export function drawPianoRoll(canvas, preview) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = "#0f1219";
    ctx.fillRect(0, 0, w, h);

    const bars = preview?.bars || [];
    const barCount = Math.max(1, bars.length);

    ctx.strokeStyle = "#1e2433";
    ctx.lineWidth = 1;
    for (let b = 1; b < barCount; b++) {
        const x = Math.round((b / barCount) * w) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
    }

    const vNotes = preview?.v_notes || [];
    const iNotes = preview?.i_notes || [];
    if (!vNotes.length && !iNotes.length) {
        ctx.fillStyle = "#64748b";
        ctx.font = "9px sans-serif";
        ctx.fillText(preview ? "Rests / Chords Only (Click to Draw)" : "Click Preview / Queue to load notes", 6, h / 2 + 3);
        return;
    }

    const minM = (preview?.min_midi ?? 60) - 2;
    const maxM = (preview?.max_midi ?? 72) + 2;
    const span = Math.max(12, maxM - minM);

    const drawNotes = (notes, color) => {
        ctx.fillStyle = color;
        for (const [sNorm, dNorm, midi] of notes) {
            const x = sNorm * w;
            const nw = Math.max(2, dNorm * w - 0.5);
            const yNorm = 1 - (midi - minM) / span;
            const y = Math.max(1, Math.min(h - 4, yNorm * (h - 5)));
            ctx.fillRect(x, y, nw, 3);
        }
    };

    drawNotes(iNotes, "#38bdf8");
    drawNotes(vNotes, "#f472b6");
}