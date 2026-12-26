import { api } from "../../../scripts/api.js";
import { openChordPickerModal, openUserPresetsModal } from "./chord_picker.js";
import { buildPresetOptions } from "./synth.js";
import {
    copyClipLlmPrompt,
    exportClipMidiToFile,
    openClipAbcExportDialog,
    openClipAbcImportDialog,
    pickMidiFileForClip,
} from "./clip_abc_dialog.js";
import {
    addOrReplaceChordAtOffset,
    applyChordPolicyToTargetBar,
    extractChordProgression,
    moveChordInBar,
    pasteChordProgressionIntoBars,
    removeChordAtOffset,
} from "./clip_abc.js";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const BLACK_PCS = new Set([1, 3, 6, 8, 10]);

// Shared across every Piano Roll modal in this page/DAW so notes can be
// copied/cut from one clip (or card) and pasted into another clip's piano roll.
let sharedClipboardNotes = null;
let sharedClipboardChords = null;

const CHORD_QUAL_IVS = {
    "": [0, 4, 7],
    m: [0, 3, 7],
    dim: [0, 3, 6],
    aug: [0, 4, 8],
    7: [0, 4, 7, 10],
    maj7: [0, 4, 7, 11],
    m7: [0, 3, 7, 10],
    dim7: [0, 3, 6, 9],
    m7b5: [0, 3, 6, 10],
    sus4: [0, 5, 7],
    sus2: [0, 2, 7],
    6: [0, 4, 7, 9],
    m6: [0, 3, 7, 9],
    "7sus4": [0, 5, 7, 10],
    "m(maj7)": [0, 3, 7, 11],
};

function midiName(m) {
    const oct = Math.floor(m / 12) - 1;
    return `${NOTE_NAMES[((m % 12) + 12) % 12]}${oct}`;
}

function parseRootPc(txt) {
    const m = (txt || "").trim().match(/^([A-Ga-g])([#b]{0,2})/);
    if (!m) return null;
    const baseMap = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    let pc = baseMap[m[1].toUpperCase()];
    for (const ch of m[2]) pc += ch === "#" ? 1 : -1;
    return ((pc % 12) + 12) % 12;
}

function parseChordPcs(sym) {
    if (!sym || sym === "-") return null;
    const main = sym.split("/")[0].trim();
    const m = main.match(/^([A-Ga-g][#b]{0,2})(.*)$/);
    if (!m) return null;
    const root = parseRootPc(m[1]);
    if (root === null) return null;
    const ivs = CHORD_QUAL_IVS[m[2]] || [0, 4, 7];
    return { root, ivs, pcs: new Set(ivs.map((iv) => (root + iv) % 12)) };
}

function getKeyScaleSet(keyStr) {
    const s = (keyStr || "C").trim();
    const isMin = s.endsWith("m") && !s.endsWith("dim");
    const root = parseRootPc(isMin ? s.slice(0, -1) : s) ?? 0;
    const ivs = isMin ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
    return new Set(ivs.map((iv) => (root + iv) % 12));
}

function injectPianoRollStyles() {
    if (document.getElementById("ss2-pr-styles")) return;
    const st = document.createElement("style");
    st.id = "ss2-pr-styles";
    st.textContent = `
        .ss2-pr-overlay {
            position: fixed;
            inset: 0;
            background: rgba(8, 10, 15, 0.82);
            backdrop-filter: blur(4px);
            z-index: 10050;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 18px;
            font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
            color: #e2e8f0;
            user-select: none;
            -moz-user-select: none;
            -webkit-user-select: none;
        }
        .ss2-pr-modal {
            width: min(1480px, 97vw);
            height: min(880px, 94vh);
            background: #141720;
            border: 1px solid #334155;
            border-radius: 10px;
            box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
            display: flex;
            flex-direction: column;
            overflow: hidden;
        }
        .ss2-pr-modal canvas {
            -webkit-user-drag: none;
            user-drag: none;
            user-select: none;
            -moz-user-select: none;
        }
        .ss2-pr-top {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 7px;
            padding: 8px 12px;
            background: #1b202c;
            border-bottom: 1px solid #2d3446;
            font-size: 12px;
        }
        .ss2-pr-title {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 100%;
        }
        .ss2-pr-transport {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 7px;
            flex: 1 1 640px;
            min-width: 0;
        }
        .ss2-pr-seek-wrap {
            flex: 1 1 160px;
            min-width: 110px;
            display: flex;
            align-items: center;
            gap: 4px;
        }
        .ss2-pr-seek {
            -webkit-appearance: none;
            appearance: none;
            flex: 1 1 auto;
            min-width: 60px;
            height: 8px;
            margin: 0;
            border-radius: 999px;
            background: linear-gradient(to right, #4ade80 0%, #4ade80 var(--pct, 0%), #2a3346 var(--pct, 0%), #2a3346 100%);
            outline: none;
            cursor: pointer;
        }
        .ss2-pr-seek::-webkit-slider-thumb {
            -webkit-appearance: none;
            appearance: none;
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background: #4ade80;
            border: 2px solid #1b202c;
            box-shadow: 0 0 0 1px #4ade80;
            cursor: pointer;
        }
        .ss2-pr-seek::-moz-range-thumb {
            width: 12px;
            height: 12px;
            border-radius: 50%;
            background: #4ade80;
            border: 2px solid #1b202c;
            box-shadow: 0 0 0 1px #4ade80;
            cursor: pointer;
        }
        .ss2-pr-seek::-moz-range-track {
            background: transparent;
            border: none;
        }
        .ss2-pr-seek:hover:not(:disabled) { filter: brightness(1.08); }
        .ss2-pr-seek:disabled { opacity: 0.45; cursor: default; }
        .ss2-pr-time {
            font-size: 11px;
            color: #cbd5e1;
            font-variant-numeric: tabular-nums;
            white-space: nowrap;
        }
        .ss2-pr-transport .ss2-mix-ch {
            display: inline-flex;
            align-items: center;
            gap: 3px;
            color: #cbd5e1;
            font-size: 11px;
        }
        .ss2-pr-transport .ss2-mix-ch input[type="range"] {
            width: 46px;
            accent-color: #38bdf8;
            cursor: pointer;
        }
        .ss2-pr-transport .ss2-mute-btn {
            background: #272c3a;
            color: #cbd5e1;
            border: 1px solid #3a4154;
            border-radius: 3px;
            padding: 1px 4px;
            font-size: 9px;
            font-weight: 700;
            cursor: pointer;
        }
        .ss2-pr-transport .ss2-mute-btn.muted { background: #991b1b; border-color: #ef4444; color: #fee2e2; }
        .ss2-pr-barind {
            font-size: 11px;
            font-weight: 700;
            color: #4ade80;
            white-space: nowrap;
        }
        .ss2-pr-controls {
            display: flex;
            flex-direction: column;
            gap: 6px;
            padding: 7px 12px;
            background: #171b26;
            border-bottom: 1px solid #282f40;
        }
        .ss2-pr-row {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
        }
        .ss2-pr-group {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 5px;
            padding: 4px 8px;
            background: #141822;
            border: 1px solid #2a3142;
            border-left: 3px solid var(--grp-color, #64748b);
            border-radius: 6px;
        }
        .ss2-pr-group-title {
            font-size: 11px;
            font-weight: 700;
            color: var(--grp-color, #94a3b8);
            margin-right: 2px;
            white-space: nowrap;
        }
        .ss2-pr-group-edit { --grp-color: #e879f9; }
        .ss2-pr-group-ops { --grp-color: #f59e0b; }
        .ss2-pr-group-sel { --grp-color: #a78bfa; }
        .ss2-pr-group-xclip { --grp-color: #34d399; }
        .ss2-pr-group-abc { --grp-color: #60a5fa; }
        .ss2-pr-group-end { --grp-color: #f87171; }
        .ss2-pr-group-view { --grp-color: #2dd4bf; }
        .ss2-pr-xclip-lbl {
            font-size: 11px;
            color: #94a3b8;
            white-space: nowrap;
        }
        .ss2-pr-xclip-sel {
            max-width: 230px;
            min-width: 120px;
        }
        .ss2-pr-btn.xclip-toggle {
            padding: 2px 5px;
            font-size: 12px;
            line-height: 1.25;
            min-width: 26px;
        }
        .ss2-pr-btn.xclip-toggle:not(.active) {
            opacity: 0.42;
            filter: grayscale(0.45);
        }
        .ss2-pr-history {
            display: flex;
            align-items: center;
            gap: 5px;
            margin-left: auto;
        }
        .ss2-pr-zoom-lbl {
            font-size: 10px;
            color: #94a3b8;
            white-space: nowrap;
        }
        .ss2-pr-zoom {
            width: 62px;
            height: 14px;
            accent-color: #38bdf8;
            cursor: pointer;
            margin: 0;
        }
        .ss2-pr-zoom-preset { max-width: 170px; }
        .ss2-pr-harmony {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 6px;
            padding: 7px 12px;
            background: #171b26;
            border-bottom: 1px solid #282f40;
            font-size: 11px;
        }
        .ss2-pr-btn {
            background: #272d3d;
            color: #e2e8f0;
            border: 1px solid #3d465e;
            border-radius: 4px;
            padding: 4px 8px;
            font-size: 11px;
            cursor: pointer;
        }
        .ss2-pr-btn:hover { background: #333b50; }
        .ss2-pr-btn:disabled { opacity: 0.4; cursor: default; }
        .ss2-pr-btn.primary { background: #2563eb; border-color: #3b82f6; color: #fff; }
        .ss2-pr-btn.primary:hover { background: #1d4ed8; }
        .ss2-pr-btn.accent { background: #7c3aed; border-color: #8b5cf6; color: #fff; }
        .ss2-pr-btn.accent:hover { background: #6d28d9; }
        .ss2-pr-btn.danger { background: #991b1b; border-color: #dc2626; color: #fff; }
        .ss2-pr-btn.active { background: #0284c7; border-color: #38bdf8; color: #fff; }
        .ss2-pr-btn.edit-vocal { background: #2a1420; border-color: #be185d; color: #f9a8d4; font-weight: 600; }
        .ss2-pr-btn.edit-vocal:hover { background: #3b1a2d; }
        .ss2-pr-btn.edit-vocal.active { background: #db2777; border-color: #f472b6; color: #fff; }
        .ss2-pr-btn.edit-ins { background: #0d2233; border-color: #0284c7; color: #7dd3fc; font-weight: 600; }
        .ss2-pr-btn.edit-ins:hover { background: #113049; }
        .ss2-pr-btn.edit-ins.active { background: #0284c7; border-color: #38bdf8; color: #fff; }
        .ss2-pr-btn.voice-vocal { background: #2a1420; border-color: #be185d; color: #f9a8d4; }
        .ss2-pr-btn.voice-vocal:hover { background: #3b1a2d; }
        .ss2-pr-btn.voice-vocal.active { background: #db2777; border-color: #f472b6; color: #fff; }
        .ss2-pr-btn.voice-ins { background: #0d2233; border-color: #0284c7; color: #7dd3fc; }
        .ss2-pr-btn.voice-ins:hover { background: #113049; }
        .ss2-pr-btn.voice-ins.active { background: #0284c7; border-color: #38bdf8; color: #fff; }
        .ss2-pr-btn.voice-chords { background: #2a2112; border-color: #b45309; color: #fde68a; }
        .ss2-pr-btn.voice-chords:hover { background: #3a2c10; }
        .ss2-pr-btn.voice-chords.active { background: #d97706; border-color: #fbbf24; color: #fff; }
        .ss2-pr-sel, .ss2-pr-inp {
            background: #0f1218;
            color: #f1f5f9;
            border: 1px solid #333b4f;
            border-radius: 4px;
            padding: 3px 6px;
            font-size: 11px;
        }
        .ss2-pr-workspace {
            flex: 1;
            display: flex;
            flex-direction: column;
            overflow: hidden;
            position: relative;
        }
        .ss2-pr-ruler-row {
            display: flex;
            background: #181c27;
            border-bottom: 1px solid #2d3446;
            height: 44px;
            flex-shrink: 0;
        }
        .ss2-pr-corner {
            width: 62px;
            flex-shrink: 0;
            border-right: 1px solid #2d3446;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 10px;
            color: #94a3b8;
        }
        .ss2-pr-ruler-scroll { flex: 1; overflow: hidden; position: relative; }
        .ss2-pr-ruler-inner { position: relative; height: 100%; }
        .ss2-pr-bar-hdr {
            position: absolute;
            top: 0;
            bottom: 0;
            border-right: 1px solid #334155;
            padding: 2px 3px;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            font-size: 10px;
        }
        .ss2-pr-bar-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 2px;
            min-width: 0;
            flex-wrap: nowrap;
        }
        .ss2-pr-bar-title-wrap {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 2px;
            flex: 1 1 auto;
            min-width: 0;
        }
        .ss2-pr-bar-title {
            flex: 0 1 auto;
            min-width: 0;
            text-align: center;
            color: #94a3b8;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .ss2-pr-bar-actions {
            display: flex;
            align-items: center;
            gap: 1px;
            flex-shrink: 0;
        }
        .ss2-pr-bar-act {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-width: 0;
            padding: 0 2px;
            line-height: 15px;
            font-size: 9px;
            font-weight: 700;
            border-radius: 3px;
            border: 1px solid #475569;
            background: #272d3d;
            color: #e2e8f0;
            cursor: pointer;
            white-space: nowrap;
            flex-shrink: 0;
        }
        .ss2-pr-bar-act:hover:not(:disabled) { filter: brightness(1.18); }
        .ss2-pr-bar-act:disabled { opacity: 0.28; cursor: default; }
        .ss2-pr-bar-act.blank { background: #1e1b4b; border-color: #6366f1; color: #c7d2fe; }
        .ss2-pr-bar-act.blank:hover:not(:disabled) { background: #312e81; border-color: #818cf8; }
        .ss2-pr-bar-act.split { background: #331d0d; border-color: #ea580c; color: #fed7aa; }
        .ss2-pr-bar-act.split:hover:not(:disabled) { background: #4a280f; border-color: #fb923c; }
        .ss2-pr-bar-act.trim { background: #2b1215; border-color: #b91c1c; color: #fecaca; }
        .ss2-pr-bar-act.trim:hover:not(:disabled) { background: #4c1d24; border-color: #f87171; }
        .ss2-pr-bar-act.del { background: #450a0a; border-color: #dc2626; color: #fecaca; }
        .ss2-pr-bar-act.del:hover:not(:disabled) { background: #7f1d1d; border-color: #f87171; color: #fff; }
        .ss2-pr-btn.ending-extend { background: #0f2f2b; border-color: #0d9488; color: #99f6e4; }
        .ss2-pr-btn.ending-extend:hover { background: #134e4a; border-color: #2dd4bf; }
        .ss2-pr-btn.empty-roll { background: #312e81; border-color: #818cf8; color: #e0e7ff; font-weight: 600; }
        .ss2-pr-btn.empty-roll:hover { background: #3730a3; border-color: #a5b4fc; color: #fff; }
        .ss2-pr-bar-chords {
            display: flex;
            align-items: center;
            gap: 2px;
            min-width: 0;
            margin-top: 1px;
        }
        .ss2-pr-chord-list {
            display: flex;
            align-items: center;
            gap: 2px;
            min-width: 0;
            flex: 1 1 auto;
            overflow-x: auto;
            overflow-y: hidden;
            scrollbar-width: none;
        }
        .ss2-pr-chord-list::-webkit-scrollbar { display: none; }
        .ss2-pr-chord-pill {
            display: inline-flex;
            align-items: center;
            gap: 2px;
            flex-shrink: 0;
            background: #272d3d;
            border: 1px solid #475569;
            color: #fbbf24;
            border-radius: 3px;
            padding: 1px 4px;
            font-weight: 700;
            cursor: grab;
            font-size: 9.5px;
            line-height: 1.35;
            white-space: nowrap;
        }
        .ss2-pr-chord-pill:hover { background: #374151; border-color: #fbbf24; }
        .ss2-pr-chord-pill:active { cursor: grabbing; }
        .ss2-pr-chord-del {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            background: transparent;
            border: none;
            color: #fde68a;
            opacity: 0.55;
            font-size: 9px;
            line-height: 1;
            padding: 0 1px;
            cursor: pointer;
        }
        .ss2-pr-chord-del:hover { opacity: 1; color: #fff; }
        .ss2-pr-chord-add {
            flex-shrink: 0;
            background: #272d3d;
            border: 1px dashed #b45309;
            color: #fbbf24;
            border-radius: 3px;
            padding: 0 4px;
            font-size: 10px;
            font-weight: 700;
            line-height: 15px;
            cursor: pointer;
        }
        .ss2-pr-chord-add:hover { background: #3a2c10; border-color: #fbbf24; }
        .ss2-pr-btn.chord-clip { background: #2a2112; border-color: #b45309; color: #fde68a; }
        .ss2-pr-btn.chord-clip:hover { background: #3a2c10; }
        .ss2-pr-btn.chord-clip:disabled { opacity: 0.4; cursor: default; }
        .ss2-pr-grid-row { flex: 1; display: flex; overflow: hidden; }
        .ss2-pr-keys-scroll {
            width: 62px;
            flex-shrink: 0;
            overflow: hidden;
            border-right: 1px solid #2d3446;
            background: #12151d;
        }
        .ss2-pr-canvas-scroll { flex: 1; overflow: auto; position: relative; background: #0e1117; }
        .ss2-pr-footer {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 8px 12px;
            background: #1b202c;
            border-top: 1px solid #2d3446;
            font-size: 11px;
        }
    `;
    document.head.appendChild(st);
}

export function openPianoRollModal({
    clipLabel,
    bars: initialBars,
    bpm: initialBpm,
    key: initialKey,
    hasCustomEdits,
    userPresets: initialUserPresets,
    currentClipId = null,
    getDawClips = null,
    fetchClipBarsById = null,
    createBlankDawClip = null,
    saveDawClipBarsById = null,
    onCreateClip = null,
    onSplitClip = null,
    onUserPresetsChanged,
    onSave,
    onRevert,
}) {
    injectPianoRollStyles();

    const MIN_MIDI = 36;
    const MAX_MIDI = 88;
    const KEY_W = 62;
    const NUM_ROWS = MAX_MIDI - MIN_MIDI + 1;
    const DEFAULT_ROW_H = 14;
    let rowH = DEFAULT_ROW_H;

    let bars = JSON.parse(JSON.stringify(initialBars || []));
    let userPresets = { ...(initialUserPresets || {}) };
    const undoStack = [];
    let redoStack = [];
    const pushUndo = () => {
        undoStack.push(JSON.stringify(bars));
        if (undoStack.length > 30) undoStack.shift();
        redoStack = [];
        updateHistoryButtons();
    };
    let updateHistoryButtons = () => {};

    let bpm = initialBpm || 120;
    let activeKey = initialKey || (bars[0]?.key) || "C";
    let editVoice = "vocal";
    let gridQ = 0.25;
    const DEFAULT_PX_PER_Q = 72;
    let pxPerQ = DEFAULT_PX_PER_Q;
    let toolMode = "draw";
    let hoveredBarIdx = 0;
    let sliceHoverX = null;
    let isDraft = false;
    let baselineBarsJson = "";
    let revertBtnEl = null;
    let updateHarmonyButtons = () => {};
    let updateDraftUI = () => {};

    const selectedNotes = new Set();

    let audioCtx = null;
    const mixer = {
        master: { vol: 1.0, muted: false },
        ins: { vol: 0.7, muted: false },
        chords: { vol: 0.45, muted: false },
        vocal: { vol: 0.8, muted: false },
    };
    const mixNodes = { master: null, ins: null, chords: null, vocal: null };
    const applyMixerGains = () => {
        if (!audioCtx) return;
        const now = audioCtx.currentTime;
        const setGain = (key, val) => {
            if (mixNodes[key]) mixNodes[key].gain.setTargetAtTime(val, now, 0.015);
        };
        setGain("master", mixer.master.muted ? 0 : mixer.master.vol);
        for (const key of ["ins", "chords", "vocal"]) {
            setGain(key, mixer[key].muted ? 0 : mixer[key].vol);
        }
    };
    const ensureAudio = () => {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return false;
        if (!audioCtx) {
            audioCtx = new AudioCtx();
            mixNodes.master = audioCtx.createGain();
            mixNodes.master.connect(audioCtx.destination);
            for (const key of ["ins", "chords", "vocal"]) {
                const gn = audioCtx.createGain();
                gn.connect(mixNodes.master);
                mixNodes[key] = gn;
            }
            applyMixerGains();
        }
        if (audioCtx.state === "suspended") audioCtx.resume();
        return true;
    };

    const playTone = (midi, dur = 0.14) => {
        if (!ensureAudio()) return;
        const t = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = editVoice === "vocal" ? "triangle" : "sine";
        osc.frequency.setValueAtTime(440 * Math.pow(2, (midi - 69) / 12), t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.15, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g);
        g.connect(mixNodes[editVoice] || mixNodes.master);
        osc.start(t);
        osc.stop(t + dur + 0.02);
    };

    const playChordPreview = (sym) => {
        const parsed = parseChordPcs(sym);
        if (!parsed || !ensureAudio()) return;
        const t = audioCtx.currentTime;
        parsed.ivs.forEach((iv) => {
            const midi = 48 + ((parsed.root + iv) % 12);
            const osc = audioCtx.createOscillator();
            const g = audioCtx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(440 * Math.pow(2, (midi - 69) / 12), t);
            g.gain.setValueAtTime(0.001, t);
            g.gain.linearRampToValueAtTime(0.11, t + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
            osc.connect(g);
            g.connect(mixNodes.chords || mixNodes.master);
            osc.start(t);
            osc.stop(t + 0.58);
        });
    };

    let isPlaying = false;
    let isPaused = false;
    let playRaf = null;
    let playNodes = [];
    let playStartCtxT = 0;
    let playFromQ = 0;
    let playheadQ = 0;
    let isScrubbingSeek = false;
    let playBtn = null;
    let stopBtn = null;
    let seekInp = null;
    let curTimeLbl = null;
    let totalTimeLbl = null;
    let barIndEl = null;

    const barLenQ = (b) => ((b.meter_num || 4) * 4) / (b.meter_den || 4);
    const computeBarStarts = () => {
        const starts = [];
        let acc = 0;
        for (const b of bars) {
            starts.push(acc);
            acc += barLenQ(b);
        }
        return { starts, totalQ: acc };
    };

    const getActiveList = (b) => {
        if (!b.vocal_notes) b.vocal_notes = [];
        if (!b.ins_notes) b.ins_notes = [];
        return editVoice === "vocal" ? b.vocal_notes : b.ins_notes;
    };

    const fmtTransportTime = (sec) => {
        const tenthsTotal = Math.max(0, Math.round((Number(sec) || 0) * 10));
        const m = Math.floor(tenthsTotal / 600);
        const s = Math.floor((tenthsTotal % 600) / 10);
        const tenth = tenthsTotal % 10;
        return `${m}:${String(s).padStart(2, "0")}.${tenth}`;
    };

    const getBarNumberAtQ = (q) => {
        if (!bars.length) return 1;
        const { starts } = computeBarStarts();
        let idx = 0;
        for (let i = 0; i < bars.length; i++) {
            if (q + 1e-6 >= starts[i]) idx = i;
        }
        return idx + 1;
    };

    const fmtChordBeat = (bar, offsetQ) => {
        const beatQ = 4 / (Number(bar?.meter_den) || 4);
        const raw = Math.max(0, Number(offsetQ) || 0) / beatQ + 1;
        const rounded = Math.round(raw * 100) / 100;
        const label = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/0+$/, "").replace(/\.$/, "");
        return `beat ${label}`;
    };

    const updateTransportUI = () => {
        const { totalQ } = computeBarStarts();
        const secPerQ = 60 / Math.max(20, bpm);
        const safeQ = Math.max(0, Math.min(totalQ, playheadQ));
        if (seekInp) {
            seekInp.max = String(totalQ > 0 ? totalQ : 0);
            seekInp.step = String(Math.max(0.001, gridQ / 100));
            if (!isScrubbingSeek) seekInp.value = String(safeQ);
            const pct = totalQ > 0 ? (safeQ / totalQ) * 100 : 0;
            seekInp.style.setProperty("--pct", `${pct}%`);
            seekInp.disabled = totalQ <= 0;
        }
        if (curTimeLbl) curTimeLbl.textContent = fmtTransportTime(safeQ * secPerQ);
        if (totalTimeLbl) totalTimeLbl.textContent = totalQ > 0 ? `/ ${fmtTransportTime(totalQ * secPerQ)}` : "/ 0:00.0";
        if (barIndEl) barIndEl.textContent = `Bar ${getBarNumberAtQ(safeQ)} / ${Math.max(1, bars.length)}`;
        if (playBtn) {
            if (isPlaying) {
                playBtn.textContent = "⏸ Pause";
                playBtn.title = "Pause playback (Space)";
            } else if (isPaused) {
                playBtn.textContent = "▶ Resume";
                playBtn.title = "Resume playback from paused position (Space)";
            } else {
                playBtn.textContent = "▶ Play";
                playBtn.title = "Play from current position (Space)";
            }
            playBtn.className = "ss2-pr-btn primary";
        }
    };

    const getCurrentPlayheadQ = () => {
        if (isPlaying && audioCtx) {
            const { totalQ } = computeBarStarts();
            const secPerQ = 60 / Math.max(20, bpm);
            const elapsed = Math.max(0, audioCtx.currentTime - playStartCtxT);
            return Math.min(totalQ, Math.max(0, playFromQ + elapsed / secPerQ));
        }
        return playheadQ;
    };

    const clearPlayNodes = () => {
        if (playRaf) cancelAnimationFrame(playRaf);
        playRaf = null;
        for (const n of playNodes) {
            try { n.stop(); } catch (_) {}
            try { n.disconnect(); } catch (_) {}
        }
        playNodes = [];
    };

    const stopPlayback = () => {
        clearPlayNodes();
        isPlaying = false;
        isPaused = false;
        playheadQ = 0;
        updateTransportUI();
        drawGrid();
    };

    const pausePlayback = () => {
        if (!isPlaying) return;
        const { totalQ } = computeBarStarts();
        const secPerQ = 60 / Math.max(20, bpm);
        if (audioCtx) {
            const elapsed = Math.max(0, audioCtx.currentTime - playStartCtxT);
            playheadQ = Math.min(totalQ, Math.max(0, playFromQ + elapsed / secPerQ));
        }
        clearPlayNodes();
        isPlaying = false;
        isPaused = true;
        updateTransportUI();
        drawGrid();
    };

    const followPlayheadPx = () => {
        const px = playheadQ * pxPerQ;
        if (px > canvasScroll.scrollLeft + canvasScroll.clientWidth - 30 || px < canvasScroll.scrollLeft) {
            canvasScroll.scrollLeft = Math.max(0, px - canvasScroll.clientWidth * 0.15);
            rulerScroll.scrollLeft = canvasScroll.scrollLeft;
        }
    };

    const scheduleFrom = (fromQ) => {
        clearPlayNodes();
        if (!ensureAudio()) return;

        const { starts, totalQ } = computeBarStarts();
        if (totalQ <= 0) return;

        let startQ = Math.max(0, Math.min(totalQ, Number(fromQ) || 0));
        if (startQ >= totalQ - 1e-4) startQ = 0;

        isPlaying = true;
        isPaused = false;
        playheadQ = startQ;
        playFromQ = startQ;
        const secPerQ = 60 / Math.max(20, bpm);
        playStartCtxT = audioCtx.currentTime + 0.04;

        const sched = (startS, durS, midi, type, peak, bus) => {
            const osc = audioCtx.createOscillator();
            const g = audioCtx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(440 * Math.pow(2, (midi - 69) / 12), playStartCtxT + startS);
            const atk = Math.min(0.015, durS * 0.25);
            const rel = Math.min(0.05, durS * 0.3);
            g.gain.setValueAtTime(0.0001, playStartCtxT + startS);
            g.gain.linearRampToValueAtTime(peak, playStartCtxT + startS + atk);
            g.gain.setValueAtTime(peak, playStartCtxT + startS + Math.max(atk, durS - rel));
            g.gain.exponentialRampToValueAtTime(0.0001, playStartCtxT + startS + durS);
            osc.connect(g);
            g.connect(mixNodes[bus] || mixNodes.master);
            osc.start(playStartCtxT + startS);
            osc.stop(playStartCtxT + startS + durS + 0.02);
            playNodes.push(osc);
        };

        bars.forEach((b, bIdx) => {
            const bStartQ = starts[bIdx];
            const bLen = barLenQ(b);
            for (const n of (b.vocal_notes || [])) {
                const nStartQ = bStartQ + n.offset_q;
                const nEndQ = nStartQ + n.dur_q;
                if (nEndQ <= startQ + 1e-4) continue;
                const relStartQ = Math.max(0, nStartQ - startQ);
                const relEndQ = nEndQ - startQ;
                sched(relStartQ * secPerQ, Math.max(0.04, (relEndQ - relStartQ) * secPerQ), n.midi, "triangle", 0.16, "vocal");
            }
            for (const n of (b.ins_notes || [])) {
                const nStartQ = bStartQ + n.offset_q;
                const nEndQ = nStartQ + n.dur_q;
                if (nEndQ <= startQ + 1e-4) continue;
                const relStartQ = Math.max(0, nStartQ - startQ);
                const relEndQ = nEndQ - startQ;
                sched(relStartQ * secPerQ, Math.max(0.04, (relEndQ - relStartQ) * secPerQ), n.midi, "sine", 0.14, "ins");
            }
            if (b.chords?.length) {
                b.chords.forEach((ch, c_i) => {
                    const parsed = parseChordPcs(ch.symbol);
                    if (!parsed) return;
                    const nextOff = c_i + 1 < b.chords.length ? b.chords[c_i + 1].offset_q : bLen;
                    const chStartQ = bStartQ + ch.offset_q;
                    const chEndQ = bStartQ + nextOff;
                    if (chEndQ <= startQ + 1e-4) return;
                    const relStartQ = Math.max(0, chStartQ - startQ);
                    const relEndQ = chEndQ - startQ;
                    const durS = Math.max(0.05, (relEndQ - relStartQ) * secPerQ);
                    const startS = relStartQ * secPerQ;
                    for (const iv of parsed.ivs) {
                        sched(startS, durS, 48 + ((parsed.root + iv) % 12), "sine", 0.07, "chords");
                    }
                });
            }
        });

        updateTransportUI();

        const tick = () => {
            if (!isPlaying || !audioCtx) return;
            const elapsed = Math.max(0, audioCtx.currentTime - playStartCtxT);
            playheadQ = Math.min(totalQ, playFromQ + elapsed / secPerQ);
            if (playheadQ >= totalQ - 1e-4) {
                stopPlayback();
                return;
            }
            updateTransportUI();
            followPlayheadPx();
            drawGrid();
            playRaf = requestAnimationFrame(tick);
        };
        playRaf = requestAnimationFrame(tick);
    };

    const togglePlayPause = () => {
        if (isPlaying) pausePlayback();
        else scheduleFrom(playheadQ);
    };

    const overlay = document.createElement("div");
    overlay.className = "ss2-pr-overlay";
    overlay.draggable = false;
    overlay.addEventListener("dragstart", (e) => e.preventDefault());

    const modal = document.createElement("div");
    modal.className = "ss2-pr-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Piano Roll Editor");
    modal.draggable = false;
    modal.addEventListener("dragstart", (e) => e.preventDefault());
    overlay.appendChild(modal);

    // Top Header (transport bar)
    const topBar = document.createElement("div");
    topBar.className = "ss2-pr-top";
    const titleEl = document.createElement("strong");
    titleEl.className = "ss2-pr-title";
    titleEl.textContent = `🎹 Piano Roll — % ${clipLabel} (${bars.length} bars · Key: ${activeKey} · ♩=${bpm})`;
    topBar.appendChild(titleEl);

    const transport = document.createElement("div");
    transport.className = "ss2-pr-transport";
    topBar.appendChild(transport);

    playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "ss2-pr-btn primary";
    playBtn.textContent = "▶ Play";
    playBtn.onclick = () => togglePlayPause();
    transport.appendChild(playBtn);

    stopBtn = document.createElement("button");
    stopBtn.type = "button";
    stopBtn.className = "ss2-pr-btn";
    stopBtn.textContent = "⏹ Stop";
    stopBtn.title = "Stop playback and return to the start";
    stopBtn.onclick = () => stopPlayback();
    transport.appendChild(stopBtn);

    curTimeLbl = document.createElement("span");
    curTimeLbl.className = "ss2-pr-time";
    curTimeLbl.title = "Current position";
    curTimeLbl.textContent = "0:00.0";

    const seekWrap = document.createElement("div");
    seekWrap.className = "ss2-pr-seek-wrap";
    seekWrap.appendChild(curTimeLbl);
    seekInp = document.createElement("input");
    seekInp.type = "range";
    seekInp.className = "ss2-pr-seek";
    seekInp.min = "0";
    seekInp.value = "0";
    seekInp.step = "0.001";
    seekInp.title = "Seek / scrub through the section";
    seekWrap.appendChild(seekInp);

    totalTimeLbl = document.createElement("span");
    totalTimeLbl.className = "ss2-pr-time";
    totalTimeLbl.title = "Section duration";
    totalTimeLbl.textContent = "/ 0:00.0";
    seekWrap.appendChild(totalTimeLbl);
    transport.appendChild(seekWrap);

    const finishSeekScrub = () => {
        if (!isScrubbingSeek) return;
        isScrubbingSeek = false;
        if (isPlaying) scheduleFrom(playheadQ);
        else updateTransportUI();
    };
    seekInp.addEventListener("pointerdown", () => {
        isScrubbingSeek = true;
        if (isPlaying) clearPlayNodes();
    });
    seekInp.addEventListener("input", () => {
        const { totalQ } = computeBarStarts();
        playheadQ = Math.max(0, Math.min(totalQ, Number(seekInp.value) || 0));
        updateTransportUI();
        drawGrid();
    });
    seekInp.addEventListener("change", () => {
        const { totalQ } = computeBarStarts();
        playheadQ = Math.max(0, Math.min(totalQ, Number(seekInp.value) || 0));
        if (isPlaying && !isScrubbingSeek) scheduleFrom(playheadQ);
        else { updateTransportUI(); drawGrid(); }
    });
    seekInp.addEventListener("pointerup", finishSeekScrub);
    const onWindowPointerUp = () => finishSeekScrub();
    window.addEventListener("pointerup", onWindowPointerUp);

    barIndEl = document.createElement("span");
    barIndEl.className = "ss2-pr-barind";
    barIndEl.title = "Current bar";
    transport.appendChild(barIndEl);

    // Volume controls: Master first, then Instrumental → Chords → Vocal (matches DAW Controls).
    for (const [key, label, dotColor, tip] of [
        ["master", "Master", "#a78bfa", "Master preview volume (scales all channels below)"],
        ["ins", "Instrumental", "#38bdf8", "Instrumental melody preview volume"],
        ["chords", "Chords", "#fbbf24", "Chords preview volume"],
        ["vocal", "Vocal", "#f472b6", "Vocal melody preview volume"],
    ]) {
        const ch = mixer[key];
        const wrap = document.createElement("div");
        wrap.className = "ss2-mix-ch";
        const dot = document.createElement("span");
        dot.style.cssText = `width:8px;height:8px;border-radius:50%;background:${dotColor};display:inline-block;`;
        const lbl = document.createElement("span");
        lbl.textContent = label;
        lbl.title = tip;
        if (key === "master") {
            lbl.style.fontWeight = "700";
            lbl.style.color = dotColor;
        }
        const mBtn = document.createElement("button");
        mBtn.type = "button";
        mBtn.className = `ss2-mute-btn ${ch.muted ? "muted" : ""}`;
        mBtn.textContent = "M";
        mBtn.title = `Mute / Unmute ${label} in preview synth`;
        mBtn.onclick = () => {
            ch.muted = !ch.muted;
            mBtn.className = `ss2-mute-btn ${ch.muted ? "muted" : ""}`;
            applyMixerGains();
        };
        const rng = document.createElement("input");
        rng.type = "range";
        rng.min = "0";
        rng.max = "100";
        rng.value = String(Math.round(ch.vol * 100));
        rng.title = tip;
        rng.style.accentColor = dotColor;
        rng.oninput = () => {
            ch.vol = Number(rng.value) / 100;
            applyMixerGains();
        };
        wrap.append(dot, lbl, mBtn, rng);
        transport.appendChild(wrap);
    }
    modal.appendChild(topBar);

    // Organised toolbar rows
    const controlsEl = document.createElement("div");
    controlsEl.className = "ss2-pr-controls";

    const mkGroup = (title, cls, parent) => {
        const g = document.createElement("div");
        g.className = `ss2-pr-group ${cls}`;
        const t = document.createElement("span");
        t.className = "ss2-pr-group-title";
        t.textContent = title;
        g.appendChild(t);
        parent.appendChild(g);
        return g;
    };

    const mkBtn = (label, parent, cls = "") => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `ss2-pr-btn ${cls}`.trim();
        b.textContent = label;
        parent.appendChild(b);
        return b;
    };

    // Row 1: Edit Mode + Selections (to its right) + Undo/Redo far right
    // Row 2: Note operations (below Edit Mode) + Cross Clip
    const row1 = document.createElement("div");
    row1.className = "ss2-pr-row";
    const row2 = document.createElement("div");
    row2.className = "ss2-pr-row";
    controlsEl.appendChild(row1);
    controlsEl.appendChild(row2);

    const editGroup = mkGroup("Edit Mode:", "ss2-pr-group-edit", row1);
    const voiceInsBtn = mkBtn("🎸 Instrumental", editGroup, "edit-ins");
    voiceInsBtn.title = "Edit Instrumental melody notes (Cyan)";
    const voiceVocalBtn = mkBtn("🎤 Vocal", editGroup, "edit-vocal");
    voiceVocalBtn.title = "Edit Vocal melody notes (Pink)";

    const selGroup = mkGroup("Selections:", "ss2-pr-group-sel", row1);
    const toolSelectBtn = mkBtn("⬚ Select Box", selGroup);
    toolSelectBtn.title = "Drag a box to select notes";
    const selInsAllBtn = mkBtn("🎸 All", selGroup, "voice-ins");
    selInsAllBtn.title = "Switch Edit Mode to Instrumental and select all Instrumental notes";
    const selVocalAllBtn = mkBtn("🎤 All", selGroup, "voice-vocal");
    selVocalAllBtn.title = "Switch Edit Mode to Vocal and select all Vocal notes";
    const selAllBtn = mkBtn("☑ Select All", selGroup);
    selAllBtn.title = "Select all notes in the active Edit Mode voice";
    const deselBtn = mkBtn("☐ Deselect All", selGroup);
    deselBtn.title = "Clear the current selection";
    const copySelBtn = mkBtn("📋 Copy Selected", selGroup);
    copySelBtn.title = "Copy selected notes to clipboard (Ctrl+C)";
    const cutSelBtn = mkBtn("✂ Cut Selected", selGroup);
    cutSelBtn.title = "Cut selected notes to clipboard (Ctrl+X)";
    const pasteBtn = mkBtn("📥 Paste", selGroup);
    pasteBtn.title = "Paste clipboard notes at the playhead / seek position (Ctrl+V)";
    const pastePlaceBtn = mkBtn("📌 Paste in Place", selGroup);
    pastePlaceBtn.title = "Paste clipboard notes at their original bar, offset and voice — ignores playhead, skips duplicates, fails cleanly if bars don't fit (Ctrl+Shift+V)";
    const delSelBtn = mkBtn("🗑 Delete Selected", selGroup, "danger");
    delSelBtn.title = "Delete selected notes (Del)";

    const historyGroup = document.createElement("div");
    historyGroup.className = "ss2-pr-history";
    row1.appendChild(historyGroup);
    const emptyRollBtn = document.createElement("button");
    emptyRollBtn.type = "button";
    emptyRollBtn.className = "ss2-pr-btn empty-roll";
    emptyRollBtn.textContent = "📄 Empty Roll";
    emptyRollBtn.title = "Open an empty draft with this clip's bar layout/meters/key/tempo (both voices & chords removed)";
    historyGroup.appendChild(emptyRollBtn);
    const undoBtn = mkBtn("↩ Undo", historyGroup);
    undoBtn.title = "Undo (Ctrl+Z)";
    const redoBtn = mkBtn("↪ Redo", historyGroup);
    redoBtn.title = "Redo (Ctrl+Y / Ctrl+Shift+Z)";

    const opsGroup = mkGroup("Note operations:", "ss2-pr-group-ops", row2);
    const toolDrawBtn = mkBtn("✏ Draw / Move", opsGroup);
    toolDrawBtn.classList.add("active");
    toolDrawBtn.title = "Draw new notes, drag to move, drag right edge to resize";
    const toolSliceBtn = mkBtn("✂ Slice", opsGroup);
    toolSliceBtn.title = "Click a note to slice it at the grid position, or drag through notes to slice them along the line";
    const joinBtn = mkBtn("🔗 Join", opsGroup);
    joinBtn.title = "Join adjacent same-pitch selected notes into one longer note (select 2+ notes with Shift+Click)";
    const toolEraseBtn = mkBtn("🗑 Eraser", opsGroup);
    toolEraseBtn.title = "Click a note to remove it";

    const xclipGroup = mkGroup("Cross Clip:", "ss2-pr-group-xclip", row2);
    const dupBtn = mkBtn("⧉ Duplicate", xclipGroup);
    dupBtn.title = "Duplicate the selected tracks/notes from this clip into another DAW clip (or a new BLANK clip)";
    const dupInsBtn = mkBtn("🎸", xclipGroup, "xclip-toggle voice-ins active");
    dupInsBtn.title = "Duplicate: include Instrumental notes (Cyan)";
    const dupChordsBtn = mkBtn("🎼", xclipGroup, "xclip-toggle voice-chords");
    dupChordsBtn.title = "Duplicate: include Chords (Amber) — off by default to preserve existing target chords";
    const dupVocalBtn = mkBtn("🎤", xclipGroup, "xclip-toggle voice-vocal active");
    dupVocalBtn.title = "Duplicate: include Vocal notes (Pink)";
    const dupToLbl = document.createElement("span");
    dupToLbl.className = "ss2-pr-xclip-lbl";
    dupToLbl.textContent = "to:";
    xclipGroup.appendChild(dupToLbl);
    const dupToSel = document.createElement("select");
    dupToSel.className = "ss2-pr-sel ss2-pr-xclip-sel";
    dupToSel.title = "Destination DAW clip — existing clip or a new BLANK clip";
    xclipGroup.appendChild(dupToSel);

    const impBtn = mkBtn("📥 Import", xclipGroup);
    impBtn.title = "Import the selected tracks/notes from another DAW clip into this clip";
    const impInsBtn = mkBtn("🎸", xclipGroup, "xclip-toggle voice-ins active");
    impInsBtn.title = "Import: include Instrumental notes (Cyan)";
    const impChordsBtn = mkBtn("🎼", xclipGroup, "xclip-toggle voice-chords");
    impChordsBtn.title = "Import: include Chords (Amber) — off by default to preserve existing target chords";
    const impVocalBtn = mkBtn("🎤", xclipGroup, "xclip-toggle voice-vocal active");
    impVocalBtn.title = "Import: include Vocal notes (Pink)";
    const impFromLbl = document.createElement("span");
    impFromLbl.className = "ss2-pr-xclip-lbl";
    impFromLbl.textContent = "from:";
    xclipGroup.appendChild(impFromLbl);
    const impFromSel = document.createElement("select");
    impFromSel.className = "ss2-pr-sel ss2-pr-xclip-sel";
    impFromSel.title = "Source DAW clip to import notes from";
    xclipGroup.appendChild(impFromSel);

    const xclipChordModeLbl = document.createElement("span");
    xclipChordModeLbl.className = "ss2-pr-xclip-lbl";
    xclipChordModeLbl.textContent = "chord mode:";
    xclipChordModeLbl.title = "How copied chords are applied to target bars that already contain chords";
    xclipGroup.appendChild(xclipChordModeLbl);
    const xclipChordPolicySel = document.createElement("select");
    xclipChordPolicySel.className = "ss2-pr-sel ss2-pr-xclip-sel";
    xclipChordPolicySel.style.maxWidth = "205px";
    xclipChordPolicySel.title = "Chord handling for Cross Clip Duplicate/Import: replace bar chords, fill empty bars only, or merge by offset";
    for (const [val, lbl] of [
        ["replace", "Replace bar chords"],
        ["fill", "Fill empty bars only"],
        ["merge", "Merge by offset"],
    ]) {
        const o = document.createElement("option");
        o.value = val;
        o.textContent = lbl;
        xclipChordPolicySel.appendChild(o);
    }
    xclipGroup.appendChild(xclipChordPolicySel);

    const xclipStartLbl = document.createElement("span");
    xclipStartLbl.className = "ss2-pr-xclip-lbl";
    xclipStartLbl.textContent = "start bar:";
    xclipStartLbl.title = "Destination start bar (1-based) for Cross Clip Duplicate/Import";
    xclipGroup.appendChild(xclipStartLbl);
    const xclipStartBarInp = document.createElement("input");
    xclipStartBarInp.type = "number";
    xclipStartBarInp.className = "ss2-pr-inp";
    xclipStartBarInp.min = "1";
    xclipStartBarInp.step = "1";
    xclipStartBarInp.value = "1";
    xclipStartBarInp.style.width = "48px";
    xclipStartBarInp.title = "Destination start bar (1-based) for Cross Clip Duplicate/Import; bars before this are left untouched";
    xclipGroup.appendChild(xclipStartBarInp);
    const xclipExtendBtn = mkBtn("⤢ Extend", xclipGroup, "xclip-toggle active");
    xclipExtendBtn.title = "Cross Clip: extend target clip when source is longer (off = fit to current target length)";
    const dupSelOnlyBtn = mkBtn("☑ Sel. only", xclipGroup, "xclip-toggle");
    dupSelOnlyBtn.title = "Duplicate: copy only selected notes from the active Edit Mode voice (unselected notes become rests in the copied range; chords follow Chord mode)";

    const abcGroup = mkGroup("ABC:", "ss2-pr-group-abc", row2);
    const impAbcBtn = mkBtn("📂 Import ABC", abcGroup);
    impAbcBtn.title = "Import ABC notation into this Piano Roll clip with Check ABC, preview, track protection and import modes";
    impAbcBtn.onclick = () => openPrAbcImport();
    const expAbcBtn = mkBtn("💾 Export ABC", abcGroup);
    expAbcBtn.title = "Export the open roll including unsaved edits as ABC, copy notation, or save a file";
    expAbcBtn.onclick = () => openPrAbcExport();
    const impMidiBtn = mkBtn("📂 Import MIDI", abcGroup);
    impMidiBtn.title = "Import a MIDI file into this clip: choose tracks/lanes, convert to SheetSage2-compatible ABC, then use clip import modes and preview";
    impMidiBtn.onclick = () => importMidiIntoClip();
    const expMidiBtn = mkBtn("💾 Export MIDI", abcGroup);
    expMidiBtn.title = "Download this clip's current bars (including unsaved edits) as a multi-track .mid file";
    expMidiBtn.onclick = () => exportMidiClip();
    const copyPromptBtn = mkBtn("📋 Copy LLM Prompt", abcGroup);
    copyPromptBtn.title = "Copy this clip's ABC notation with key, tempo, meter, bar count and writing rules for an LLM";
    copyPromptBtn.onclick = () => copyPrLlmPrompt();

    const endGroup = mkGroup("End:", "ss2-pr-group-end", row2);
    const trimEndBtn = mkBtn("✂ Trim Empty End", endGroup);
    trimEndBtn.title = "Remove empty trailing bars after the last whole bar containing any note or chord";
    const extendEndingBtn = mkBtn("🏁 Extend to Ending", endGroup, "ending-extend");
    extendEndingBtn.title = "Ensure the clip finishes with 2 empty trailing bars (appends only the missing empty bars) to help avoid abrupt endings";

    // Row 2 order: Note operations -> ABC -> End -> Cross Clip
    opsGroup.style.order = "1";
    abcGroup.style.order = "2";
    endGroup.style.order = "3";
    xclipGroup.style.order = "4";

    modal.appendChild(controlsEl);

    const crossClipState = {
        dupIns: true,
        dupChords: false,
        dupVocal: true,
        dupSelectedOnly: false,
        impIns: true,
        impChords: false,
        impVocal: true,
        chordPolicy: "replace",
        startBar: 1,
        extendTarget: true,
        clips: [],
        busy: false,
    };

    xclipChordPolicySel.onchange = () => {
        crossClipState.chordPolicy = xclipChordPolicySel.value || "replace";
    };
    xclipStartBarInp.oninput = () => {
        crossClipState.startBar = Math.max(1, Math.floor(Number(xclipStartBarInp.value) || 1));
    };
    xclipStartBarInp.onchange = () => {
        const v = Math.max(1, Math.floor(Number(xclipStartBarInp.value) || 1));
        crossClipState.startBar = v;
        xclipStartBarInp.value = String(v);
    };
    xclipExtendBtn.onclick = () => {
        crossClipState.extendTarget = !crossClipState.extendTarget;
        updateCrossClipButtons();
    };
    dupSelOnlyBtn.onclick = () => {
        crossClipState.dupSelectedOnly = !crossClipState.dupSelectedOnly;
        updateCrossClipButtons();
    };

    const applyImportedClipBars = ({ bars: newBars, isDraft: asDraft, statusText }) => {
        pushUndo();
        if (isPlaying || isPaused) stopPlayback();
        selectedNotes.clear();
        sliceHoverX = null;
        bars = JSON.parse(JSON.stringify(Array.isArray(newBars) ? newBars : []));
        if (asDraft) {
            isDraft = true;
            baselineBarsJson = JSON.stringify(bars);
        }
        refreshTitle();
        resizeCanvases();
        rebuildRuler();
        updateTransportUI();
        updateHarmonyButtons();
        updateDraftUI();
        drawGrid();
        updateSelStatus(statusText || (asDraft
            ? "📄 Imported draft ready — click ＋ Create Clip to place it after the source clip"
            : "✓ Imported ABC into Piano Roll."));
    };

    const openPrAbcImport = () => {
        if (isPlaying) pausePlayback();
        openClipAbcImportDialog({
            clipLabel,
            bars,
            bpm,
            key: activeKey,
            playheadQ: getCurrentPlayheadQ(),
            hasUnsavedChanges: () => JSON.stringify(bars) !== baselineBarsJson,
            onApply: applyImportedClipBars,
            onStatus: (kind, msg) => { if (msg) updateSelStatus(msg); },
        });
    };

    const openPrAbcExport = () => {
        if (isPlaying) pausePlayback();
        openClipAbcExportDialog({
            clipLabel,
            bars,
            bpm,
            key: activeKey,
            selectedNotes: new Set(selectedNotes),
            arrangementClips: typeof getDawClips === "function" ? (getDawClips() || []) : [],
            currentClipId,
            onStatus: (kind, msg) => { if (msg) updateSelStatus(msg); },
        });
    };

    const importMidiIntoClip = () => {
        if (isPlaying) pausePlayback();
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = ".mid,.midi,audio/midi,audio/x-midi";
        inp.onchange = async () => {
            const file = inp.files?.[0];
            if (!file) return;
            try {
                updateSelStatus(`📥 Reading MIDI ${file.name}...`);
                const res = await pickMidiFileForClip(file);
                if (!res) {
                    updateSelStatus("MIDI import cancelled.");
                    return;
                }
                openClipAbcImportDialog({
                    clipLabel,
                    bars,
                    bpm,
                    key: activeKey,
                    playheadQ: getCurrentPlayheadQ(),
                    hasUnsavedChanges: () => JSON.stringify(bars) !== baselineBarsJson,
                    onApply: applyImportedClipBars,
                    onStatus: (kind, msg) => { if (msg) updateSelStatus(msg); },
                    initialText: res.abcText,
                    dialogTitle: `📂 Import MIDI → Clip — ${res.filename}`,
                    dialogHint: "MIDI converted to SheetSage2-compatible ABC — choose clip import modes, track protection and preview before applying.",
                });
            } catch (err) {
                updateSelStatus("⚠ MIDI import failed: " + (err?.message || err));
                alert("MIDI import failed: " + (err?.message || err));
            }
        };
        inp.click();
    };

    const exportMidiClip = async () => {
        if (!bars.length) {
            updateSelStatus("No bars to export as MIDI");
            return;
        }
        try {
            updateSelStatus("💾 Exporting clip MIDI...");
            const filename = await exportClipMidiToFile({
                bars: JSON.parse(JSON.stringify(bars)),
                bpm,
                key: activeKey,
                title: clipLabel || "clip",
            });
            updateSelStatus(`💾 Exported clip MIDI — ${filename} (${bars.length} bars)`);
        } catch (err) {
            updateSelStatus("⚠ MIDI export failed: " + (err?.message || err));
            alert("MIDI export failed: " + (err?.message || err));
        }
    };

    const copyPrLlmPrompt = async () => {
        if (isPlaying) pausePlayback();
        await copyClipLlmPrompt({
            bars,
            clipLabel,
            bpm,
            key: activeKey,
            onStatus: (kind, msg) => { if (msg) updateSelStatus(msg); },
        });
    };

    const setTool = (mode) => {
        toolMode = mode;
        sliceHoverX = null;
        toolDrawBtn.classList.toggle("active", mode === "draw");
        toolSliceBtn.classList.toggle("active", mode === "slice");
        toolSelectBtn.classList.toggle("active", mode === "select");
        toolEraseBtn.classList.toggle("active", mode === "erase");
        gridCanvas.style.cursor = mode === "erase" ? "crosshair" : mode === "slice" ? "col-resize" : mode === "select" ? "cell" : "crosshair";
        drawGrid();
    };

    const updateVoiceUI = () => {
        voiceVocalBtn.classList.toggle("active", editVoice === "vocal");
        voiceInsBtn.classList.toggle("active", editVoice === "ins");
        toolDrawBtn.classList.toggle("voice-vocal", editVoice === "vocal");
        toolDrawBtn.classList.toggle("voice-ins", editVoice === "ins");
    };

    const setEditVoice = (voice) => {
        if (editVoice === voice) return;
        editVoice = voice;
        selectedNotes.clear();
        sliceHoverX = null;
        updateVoiceUI();
        updateSelStatus();
        drawGrid();
    };
    voiceInsBtn.onclick = () => setEditVoice("ins");
    voiceVocalBtn.onclick = () => setEditVoice("vocal");

    toolDrawBtn.onclick = () => setTool("draw");
    toolSliceBtn.onclick = () => setTool("slice");
    toolSelectBtn.onclick = () => setTool("select");
    toolEraseBtn.onclick = () => setTool("erase");

    const selectAllNotes = () => {
        selectedNotes.clear();
        for (const b of bars) {
            for (const n of getActiveList(b)) selectedNotes.add(n);
        }
        updateSelStatus();
        drawGrid();
    };

    const selectVoiceAllNotes = (voice) => {
        if (editVoice !== voice) {
            editVoice = voice;
            sliceHoverX = null;
            updateVoiceUI();
        }
        selectedNotes.clear();
        for (const b of bars) {
            for (const n of getActiveList(b)) selectedNotes.add(n);
        }
        const voiceName = voice === "vocal" ? "🎤 Vocal" : "🎸 Instrumental";
        const cnt = selectedNotes.size;
        updateSelStatus(cnt > 0
            ? `Selected all ${cnt} ${voiceName} note${cnt === 1 ? "" : "s"}`
            : `No ${voiceName} notes in this clip`);
        drawGrid();
    };

    const deselectAllNotes = () => {
        selectedNotes.clear();
        updateSelStatus();
        drawGrid();
    };

    const deleteSelectedNotes = () => {
        if (selectedNotes.size === 0) return false;
        pushUndo();
        for (const b of bars) {
            const list = getActiveList(b);
            const filtered = list.filter((n) => !selectedNotes.has(n));
            if (editVoice === "vocal") b.vocal_notes = filtered;
            else b.ins_notes = filtered;
        }
        selectedNotes.clear();
        updateHarmonyButtons();
        updateSelStatus();
        drawGrid();
        return true;
    };

    const copySelectedNotes = (silent = false) => {
        if (selectedNotes.size === 0) {
            if (!silent) updateSelStatus("Select notes first to copy");
            return false;
        }
        const { starts } = computeBarStarts();
        const items = [];
        let minAbsQ = Infinity;
        bars.forEach((b, bIdx) => {
            for (const n of getActiveList(b)) {
                if (!selectedNotes.has(n)) continue;
                const absQ = starts[bIdx] + n.offset_q;
                items.push({
                    absQ,
                    durQ: n.dur_q,
                    midi: n.midi,
                    barIdx: bIdx,
                    localOffsetQ: n.offset_q,
                });
                minAbsQ = Math.min(minAbsQ, absQ);
            }
        });
        if (!items.length) return false;
        sharedClipboardNotes = {
            voice: editVoice,
            items: items.map((it) => ({
                offsetQ: it.absQ - minAbsQ,
                durQ: it.durQ,
                midi: it.midi,
                barIdx: it.barIdx,
                localOffsetQ: it.localOffsetQ,
            })),
        };
        if (!silent) {
            const cnt = sharedClipboardNotes.items.length;
            updateSelStatus(`📋 Copied ${cnt} note${cnt > 1 ? "s" : ""} — Ctrl+V pastes at the playhead, Ctrl+Shift+V pastes in place (same bar/offset/voice)`);
        }
        return true;
    };

    const cutSelectedNotes = () => {
        if (selectedNotes.size === 0) {
            updateSelStatus("Select notes first to cut");
            return;
        }
        if (!copySelectedNotes(true)) return;
        const cnt = sharedClipboardNotes.items.length;
        deleteSelectedNotes();
        updateSelStatus(`✂ Cut ${cnt} note${cnt > 1 ? "s" : ""} — seek to a bar and press Paste (Ctrl+V) here or in another clip's Piano Roll`);
    };

    const pasteNotes = () => {
        if (!sharedClipboardNotes?.items?.length) {
            updateSelStatus("Clipboard is empty — copy or cut notes first");
            return;
        }
        const { totalQ } = computeBarStarts();
        if (!bars.length || totalQ <= 0) return;
        const baseQ = Math.max(0, Math.min(totalQ - gridQ, Math.round(playheadQ / gridQ) * gridQ));
        const placements = [];
        for (const it of sharedClipboardNotes.items) {
            const absQ = baseQ + it.offsetQ;
            if (absQ >= totalQ - 1e-6) continue;
            const { barIdx, barStartQ } = findBarAtQ(absQ);
            const dstBar = bars[barIdx];
            const dstLen = barLenQ(dstBar);
            const localOff = Math.max(0, Math.min(dstLen - gridQ, absQ - barStartQ));
            placements.push({
                barIdx,
                offset_q: localOff,
                dur_q: Math.max(gridQ, Math.min(it.durQ, dstLen - localOff)),
                midi: it.midi,
            });
        }
        if (!placements.length) {
            updateSelStatus("Nothing to paste here — seek earlier in the section");
            return;
        }
        pushUndo();
        selectedNotes.clear();
        for (const pl of placements) {
            const note = { offset_q: pl.offset_q, dur_q: pl.dur_q, midi: pl.midi };
            getActiveList(bars[pl.barIdx]).push(note);
            selectedNotes.add(note);
        }
        for (const b of bars) {
            b.vocal_notes?.sort((a, c) => a.offset_q - c.offset_q);
            b.ins_notes?.sort((a, c) => a.offset_q - c.offset_q);
        }
        updateHarmonyButtons();
        updateSelStatus(`📥 Pasted ${placements.length} note${placements.length > 1 ? "s" : ""} at Bar ${getBarNumberAtQ(baseQ)}`);
        drawGrid();
    };

    const PASTE_PLACE_EPS = 1e-4;

    const pasteInPlace = () => {
        if (!sharedClipboardNotes?.items?.length) {
            updateSelStatus("Clipboard is empty — copy or cut notes first");
            return;
        }
        const clip = sharedClipboardNotes;
        const targetVoice = clip.voice === "ins" ? "ins" : "vocal";
        const voiceName = targetVoice === "vocal" ? "🎤 Vocal" : "🎸 Instrumental";

        // Validate EVERY note fits in the destination bar layout before changing anything (atomic).
        for (const it of clip.items) {
            const barIdx = Number(it.barIdx);
            if (!Number.isInteger(barIdx) || barIdx < 0) {
                updateSelStatus("📌 Paste in Place failed: clipboard has no original bar position — copy the notes again from a clip");
                return;
            }
            if (barIdx >= bars.length) {
                updateSelStatus(`📌 Paste in Place failed: Bar ${barIdx + 1} is missing in this clip (${bars.length} bars). Use ＋ Empty Roll from the source, or a clip with matching bars.`);
                return;
            }
            const barLen = barLenQ(bars[barIdx]);
            const off = Number(it.localOffsetQ);
            const dur = Number(it.durQ);
            if (!Number.isFinite(off) || !Number.isFinite(dur) || off < -PASTE_PLACE_EPS || off + dur > barLen + PASTE_PLACE_EPS) {
                updateSelStatus(`📌 Paste in Place failed: Bar ${barIdx + 1} is too short for ${midiName(it.midi)} at offset ${Number.isFinite(off) ? off.toFixed(2) : "?"} q (bar holds ${Number(barLen).toFixed(2)} q). Nothing was pasted.`);
                return;
            }
        }

        // Plan inserts and skip notes identical to ones already on the target voice.
        const planned = [];
        const workingLists = new Map();
        let duplicateCount = 0;
        for (const it of clip.items) {
            const bar = bars[it.barIdx];
            if (!bar.vocal_notes) bar.vocal_notes = [];
            if (!bar.ins_notes) bar.ins_notes = [];
            const voiceList = targetVoice === "vocal" ? bar.vocal_notes : bar.ins_notes;
            let working = workingLists.get(bar);
            if (!working) {
                working = voiceList.slice();
                workingLists.set(bar, working);
            }
            const off = Number(it.localOffsetQ);
            const dur = Number(it.durQ);
            const isDup = working.some((n) => n.midi === it.midi
                && Math.abs(Number(n.offset_q) - off) <= PASTE_PLACE_EPS
                && Math.abs(Number(n.dur_q) - dur) <= PASTE_PLACE_EPS);
            if (isDup) {
                duplicateCount++;
                continue;
            }
            const newNote = { offset_q: off, dur_q: dur, midi: it.midi };
            working.push(newNote);
            planned.push({ barIdx: it.barIdx, note: newNote });
        }
        if (!planned.length) {
            updateSelStatus(`📌 Paste in Place: all ${duplicateCount} note${duplicateCount === 1 ? "" : "s"} already exist in ${voiceName} — nothing changed`);
            return;
        }

        pushUndo();
        if (editVoice !== targetVoice) {
            editVoice = targetVoice;
            sliceHoverX = null;
            updateVoiceUI();
        }
        selectedNotes.clear();
        for (const pl of planned) {
            getActiveList(bars[pl.barIdx]).push(pl.note);
            selectedNotes.add(pl.note);
        }
        for (const b of bars) {
            b.vocal_notes?.sort((a, c) => a.offset_q - c.offset_q);
            b.ins_notes?.sort((a, c) => a.offset_q - c.offset_q);
        }
        const dupSuffix = duplicateCount ? ` (${duplicateCount} duplicate${duplicateCount === 1 ? "" : "s"} skipped)` : "";
        updateHarmonyButtons();
        updateSelStatus(`📌 Pasted ${planned.length} note${planned.length === 1 ? "" : "s"} in place into ${voiceName}${dupSuffix}`);
        drawGrid();

        // Scroll the first inserted note into view if it is outside the current viewport.
        const first = planned[0];
        const { starts } = computeBarStarts();
        const nx = (starts[first.barIdx] + first.note.offset_q) * pxPerQ;
        const ny = (MAX_MIDI - first.note.midi) * rowH;
        if (nx < canvasScroll.scrollLeft + 20 || nx > canvasScroll.scrollLeft + canvasScroll.clientWidth - 40) {
            canvasScroll.scrollLeft = Math.max(0, nx - canvasScroll.clientWidth * 0.2);
            rulerScroll.scrollLeft = canvasScroll.scrollLeft;
        }
        if (ny < canvasScroll.scrollTop + 20 || ny > canvasScroll.scrollTop + canvasScroll.clientHeight - 30) {
            canvasScroll.scrollTop = Math.max(0, ny - canvasScroll.clientHeight * 0.35);
            keysScroll.scrollTop = canvasScroll.scrollTop;
        }
    };

    const joinSelectedNotes = () => {
        if (selectedNotes.size === 0) {
            updateSelStatus("🔗 Select two adjacent same-pitch notes (Shift+Click) — or one note next to its neighbour — then press Join");
            return;
        }
        const notesToConsider = new Set(selectedNotes);
        if (selectedNotes.size === 1) {
            const only = [...selectedNotes][0];
            let found = false;
            for (const b of bars) {
                const list = getActiveList(b);
                if (!list.includes(only)) continue;
                const curEnd = only.offset_q + only.dur_q;
                let next = null;
                let prev = null;
                for (const n of list) {
                    if (n === only || n.midi !== only.midi) continue;
                    if (Math.abs(n.offset_q - curEnd) < 1e-6) next = n;
                    if (Math.abs(n.offset_q + n.dur_q - only.offset_q) < 1e-6) prev = n;
                }
                if (next) { notesToConsider.add(next); found = true; }
                else if (prev) { notesToConsider.add(prev); found = true; }
                break;
            }
            if (!found) {
                updateSelStatus("🔗 No adjacent same-pitch note found to join");
                return;
            }
        }
        let anyMerge = false;
        for (const b of bars) {
            const list = getActiveList(b);
            const sel = list.filter((n) => notesToConsider.has(n)).sort((a, c) => a.offset_q - c.offset_q || a.midi - c.midi);
            for (let i = 0; i < sel.length - 1 && !anyMerge; i++) {
                const cur = sel[i];
                for (let j = i + 1; j < sel.length; j++) {
                    const nxt = sel[j];
                    if (nxt.midi !== cur.midi) continue;
                    if (Math.abs(nxt.offset_q - (cur.offset_q + cur.dur_q)) < 1e-6) { anyMerge = true; break; }
                }
            }
            if (anyMerge) break;
        }
        if (!anyMerge) {
            updateSelStatus("🔗 Selected notes must touch end-to-end and share the same pitch");
            return;
        }
        pushUndo();
        let mergedCount = 0;
        for (const b of bars) {
            const list = getActiveList(b);
            const sel = list.filter((n) => notesToConsider.has(n)).sort((a, c) => a.offset_q - c.offset_q || a.midi - c.midi);
            for (const cur of sel) {
                if (!list.includes(cur)) continue;
                let extended = true;
                while (extended) {
                    extended = false;
                    const curEnd = cur.offset_q + cur.dur_q;
                    for (const nxt of [...list]) {
                        if (nxt === cur || !notesToConsider.has(nxt) || nxt.midi !== cur.midi) continue;
                        if (Math.abs(nxt.offset_q - curEnd) < 1e-6) {
                            cur.dur_q += nxt.dur_q;
                            list.splice(list.indexOf(nxt), 1);
                            notesToConsider.delete(nxt);
                            notesToConsider.add(cur);
                            mergedCount++;
                            extended = true;
                            break;
                        }
                    }
                }
            }
        }
        selectedNotes.clear();
        for (const b of bars) {
            const list = getActiveList(b);
            for (const n of notesToConsider) {
                if (list.includes(n)) selectedNotes.add(n);
            }
        }
        const firstSel = [...selectedNotes][0];
        if (firstSel) playTone(firstSel.midi, 0.1);
        updateHarmonyButtons();
        updateSelStatus(`🔗 Joined notes (${mergedCount} join${mergedCount > 1 ? "s" : ""})`);
        drawGrid();
    };

    const refreshTitle = () => {
        titleEl.textContent = `🎹 Piano Roll — % ${clipLabel} (${bars.length} bars · Key: ${activeKey} · ♩=${bpm})${isDraft ? " · ✎ Empty Draft" : ""}`;
    };

    const cloneNoteList = (list) => JSON.parse(JSON.stringify(list || []));

    const getOtherDawClips = () => {
        const clips = (typeof getDawClips === "function" ? getDawClips() : []) || [];
        return clips.filter((c) => c && (!currentClipId || c.id !== currentClipId));
    };

    const clipChoiceLabel = (c) => `${c.isBlank ? "BLANK" : "% " + c.label} · ${c.barCount} bars`;

    const updateCrossClipButtons = () => {
        dupInsBtn.classList.toggle("active", crossClipState.dupIns);
        dupChordsBtn.classList.toggle("active", crossClipState.dupChords);
        dupVocalBtn.classList.toggle("active", crossClipState.dupVocal);
        impInsBtn.classList.toggle("active", crossClipState.impIns);
        impChordsBtn.classList.toggle("active", crossClipState.impChords);
        impVocalBtn.classList.toggle("active", crossClipState.impVocal);
        xclipExtendBtn.classList.toggle("active", crossClipState.extendTarget);
        dupSelOnlyBtn.classList.toggle("active", crossClipState.dupSelectedOnly);
        const hasDupVoice = crossClipState.dupIns || crossClipState.dupChords || crossClipState.dupVocal;
        const hasImpVoice = crossClipState.impIns || crossClipState.impChords || crossClipState.impVocal;
        dupBtn.disabled = crossClipState.busy || !hasDupVoice || !dupToSel.value;
        impBtn.disabled = crossClipState.busy || !hasImpVoice || !impFromSel.value || crossClipState.clips.length === 0;
    };

    const refreshCrossClipChoices = () => {
        const others = getOtherDawClips();
        crossClipState.clips = others;

        const prevTo = dupToSel.value;
        dupToSel.innerHTML = "";
        for (const c of others) {
            const o = document.createElement("option");
            o.value = c.id;
            o.textContent = clipChoiceLabel(c);
            dupToSel.appendChild(o);
        }
        const newBlankOpt = document.createElement("option");
        newBlankOpt.value = "__new_blank__";
        newBlankOpt.textContent = "➕ New BLANK clip";
        dupToSel.appendChild(newBlankOpt);
        if (prevTo && [...dupToSel.options].some((o) => o.value === prevTo)) dupToSel.value = prevTo;
        else if (others.length) dupToSel.value = others[0].id;
        else dupToSel.value = "__new_blank__";

        const prevFrom = impFromSel.value;
        impFromSel.innerHTML = "";
        if (!others.length) {
            const o = document.createElement("option");
            o.value = "";
            o.textContent = "— no other clips —";
            impFromSel.appendChild(o);
            impFromSel.disabled = true;
        } else {
            impFromSel.disabled = false;
            for (const c of others) {
                const o = document.createElement("option");
                o.value = c.id;
                o.textContent = clipChoiceLabel(c);
                impFromSel.appendChild(o);
            }
            if (prevFrom && [...impFromSel.options].some((o) => o.value === prevFrom)) impFromSel.value = prevFrom;
            else impFromSel.value = others[0].id;
        }
        updateCrossClipButtons();
    };

    const duplicateToTargetClip = async () => {
        if (crossClipState.busy) return;
        const includeIns = crossClipState.dupIns;
        const includeChords = crossClipState.dupChords;
        const includeVocal = crossClipState.dupVocal;
        const selectedOnly = crossClipState.dupSelectedOnly;
        const extendTarget = crossClipState.extendTarget;
        const chordPolicy = crossClipState.chordPolicy || xclipChordPolicySel.value || "replace";
        const startOffset = Math.max(0, Math.floor(Number(crossClipState.startBar) || 1) - 1);
        if (!includeIns && !includeChords && !includeVocal) {
            updateSelStatus("Cross Clip: enable 🎸 Instrumental, 🎼 Chords and/or 🎤 Vocal first");
            return;
        }
        if (selectedOnly && selectedNotes.size === 0) {
            updateSelStatus("Cross Clip: no notes selected to duplicate — select notes first or turn ☑ Sel. only off");
            return;
        }
        const targetId = dupToSel.value;
        if (!targetId) {
            updateSelStatus("Cross Clip: choose a destination clip in the 'to:' dropdown");
            return;
        }
        const sourceBars = bars.map((b) => ({
            ...b,
            chords: cloneNoteList(b.chords),
            vocal_notes: includeVocal ? cloneNoteList((b.vocal_notes || []).filter((n) => !selectedOnly || selectedNotes.has(n))) : [],
            ins_notes: includeIns ? cloneNoteList((b.ins_notes || []).filter((n) => !selectedOnly || selectedNotes.has(n))) : [],
        }));
        if (selectedOnly && !sourceBars.some((b) => b.vocal_notes.length + b.ins_notes.length)) {
            const hasChords = includeChords && sourceBars.some((b) => b.chords.length > 0);
            if (!hasChords) {
                updateSelStatus("Cross Clip: selected notes are not in the enabled note lanes — enable the matching lane or change the selection");
                return;
            }
        }
        crossClipState.busy = true;
        updateCrossClipButtons();
        const voiceLabel = [includeIns ? "🎸 Instrumental" : null, includeChords ? "🎼 Chords" : null, includeVocal ? "🎤 Vocal" : null].filter(Boolean).join(" + ");
        try {
            const sourceLen = sourceBars.length;
            const lastSourceBar = sourceBars[sourceLen - 1] || { meter_num: 4, meter_den: 4, key: activeKey || "C", bpm };
            if (targetId === "__new_blank__") {
                if (typeof createBlankDawClip !== "function") throw new Error("Cross-clip blank creation is unavailable.");
                const barCount = Math.max(8, startOffset + sourceLen);
                const newBars = [];
                for (let i = 0; i < barCount; i++) {
                    const srcIdx = i - startOffset;
                    const sb = srcIdx >= 0 && srcIdx < sourceLen ? sourceBars[srcIdx] : null;
                    const settings = sb || lastSourceBar;
                    const nb = {
                        meter_num: settings.meter_num || 4,
                        meter_den: settings.meter_den || 4,
                        key: settings.key || activeKey || "C",
                        bpm: settings.bpm || bpm,
                        chords: [],
                        vocal_notes: includeVocal && sb ? cloneNoteList(sb.vocal_notes) : [],
                        ins_notes: includeIns && sb ? cloneNoteList(sb.ins_notes) : [],
                    };
                    if (includeChords && sb) applyChordPolicyToTargetBar(nb, sb.chords, "replace");
                    newBars.push(nb);
                }
                const created = await createBlankDawClip(newBars);
                refreshCrossClipChoices();
                if (created?.id) {
                    dupToSel.value = created.id;
                    updateCrossClipButtons();
                }
                updateSelStatus(`⧉ Duplicated ${voiceLabel}${selectedOnly ? " (selected only)" : ""} → new BLANK clip (${barCount} bars${startOffset ? `, from Bar ${startOffset + 1}` : ""})`);
            } else {
                if (typeof fetchClipBarsById !== "function" || typeof saveDawClipBarsById !== "function") {
                    throw new Error("Cross-clip editing is unavailable.");
                }
                const targetInfo = crossClipState.clips.find((c) => c.id === targetId);
                const targetData = await fetchClipBarsById(targetId);
                const targetBars = (Array.isArray(targetData.bars) ? targetData.bars : []).map((b) => ({
                    ...b,
                    chords: cloneNoteList(b.chords),
                    vocal_notes: cloneNoteList(b.vocal_notes),
                    ins_notes: cloneNoteList(b.ins_notes),
                }));
                const existingLen = targetBars.length;
                if (!extendTarget && startOffset >= existingLen) {
                    updateSelStatus(`Cross Clip: start Bar ${startOffset + 1} is beyond target clip (${existingLen} bar${existingLen === 1 ? "" : "s"}) — enable ⤢ Extend or lower Start bar`);
                    return;
                }
                const finalLen = extendTarget ? Math.max(existingLen, startOffset + sourceLen) : existingLen;
                for (let i = startOffset; i < Math.min(existingLen, finalLen); i++) {
                    const srcIdx = i - startOffset;
                    const sb = srcIdx >= 0 && srcIdx < sourceLen ? sourceBars[srcIdx] : null;
                    if (includeVocal) targetBars[i].vocal_notes = sb ? cloneNoteList(sb.vocal_notes) : [];
                    if (includeIns) targetBars[i].ins_notes = sb ? cloneNoteList(sb.ins_notes) : [];
                    if (includeChords) applyChordPolicyToTargetBar(targetBars[i], sb ? sb.chords : [], chordPolicy);
                }
                for (let i = existingLen; i < finalLen; i++) {
                    const srcIdx = i - startOffset;
                    const sb = srcIdx >= 0 && srcIdx < sourceLen ? sourceBars[srcIdx] : null;
                    const settings = sb || targetBars[targetBars.length - 1] || lastSourceBar;
                    const nb = {
                        meter_num: settings.meter_num || 4,
                        meter_den: settings.meter_den || 4,
                        key: settings.key || activeKey || "C",
                        bpm: settings.bpm || bpm,
                        chords: [],
                        vocal_notes: includeVocal && sb ? cloneNoteList(sb.vocal_notes) : [],
                        ins_notes: includeIns && sb ? cloneNoteList(sb.ins_notes) : [],
                    };
                    if (includeChords && sb) applyChordPolicyToTargetBar(nb, sb.chords, "replace");
                    targetBars.push(nb);
                }
                await saveDawClipBarsById(targetId, targetBars);
                refreshCrossClipChoices();
                const destLabel = targetInfo ? (targetInfo.isBlank ? "BLANK" : `% ${targetInfo.label}`) : "clip";
                updateSelStatus(`⧉ Duplicated ${voiceLabel}${selectedOnly ? " (selected only)" : ""} → ${destLabel} (${targetBars.length} bars${startOffset ? `, from Bar ${startOffset + 1}` : ""}${extendTarget ? "" : " · fit to target"})`);
            }
        } catch (err) {
            console.warn("Cross Clip duplicate failed:", err);
            updateSelStatus("⚠ Cross Clip duplicate failed: " + (err?.message || err));
        } finally {
            crossClipState.busy = false;
            updateCrossClipButtons();
        }
    };

    const importFromSourceClip = async () => {
        if (crossClipState.busy) return;
        const includeIns = crossClipState.impIns;
        const includeChords = crossClipState.impChords;
        const includeVocal = crossClipState.impVocal;
        const extendTarget = crossClipState.extendTarget;
        const chordPolicy = crossClipState.chordPolicy || xclipChordPolicySel.value || "replace";
        const startOffset = Math.max(0, Math.floor(Number(crossClipState.startBar) || 1) - 1);
        if (!includeIns && !includeChords && !includeVocal) {
            updateSelStatus("Cross Clip: enable 🎸 Instrumental, 🎼 Chords and/or 🎤 Vocal first");
            return;
        }
        const sourceId = impFromSel.value;
        if (!sourceId) {
            updateSelStatus("Cross Clip: no other DAW clip available to import from");
            return;
        }
        crossClipState.busy = true;
        updateCrossClipButtons();
        const voiceLabel = [includeIns ? "🎸 Instrumental" : null, includeChords ? "🎼 Chords" : null, includeVocal ? "🎤 Vocal" : null].filter(Boolean).join(" + ");
        try {
            if (typeof fetchClipBarsById !== "function") throw new Error("Cross-clip import is unavailable.");
            const sourceInfo = crossClipState.clips.find((c) => c.id === sourceId);
            const sourceData = await fetchClipBarsById(sourceId);
            const srcBars = Array.isArray(sourceData.bars) ? sourceData.bars : [];
            if (!srcBars.length) throw new Error("Source clip has no bars.");
            const existingLen = bars.length;
            if (!extendTarget && startOffset >= existingLen) {
                updateSelStatus(`Cross Clip: start Bar ${startOffset + 1} is beyond current clip (${existingLen} bar${existingLen === 1 ? "" : "s"}) — enable ⤢ Extend or lower Start bar`);
                return;
            }
            pushUndo();
            if (isPlaying || isPaused) stopPlayback();
            const srcLen = srcBars.length;
            const finalLen = extendTarget ? Math.max(existingLen, startOffset + srcLen) : existingLen;
            while (bars.length < finalLen) {
                const i = bars.length;
                const srcIdx = i - startOffset;
                const sb = srcIdx >= 0 && srcIdx < srcLen ? srcBars[srcIdx] : null;
                const settings = sb || bars[bars.length - 1] || srcBars[srcLen - 1]
                    || { meter_num: 4, meter_den: 4, key: activeKey || "C", bpm };
                const nb = {
                    meter_num: settings.meter_num || 4,
                    meter_den: settings.meter_den || 4,
                    key: settings.key || activeKey || "C",
                    bpm: settings.bpm || bpm,
                    chords: [],
                    vocal_notes: includeVocal && sb ? cloneNoteList(sb.vocal_notes) : [],
                    ins_notes: includeIns && sb ? cloneNoteList(sb.ins_notes) : [],
                };
                if (includeChords && sb) applyChordPolicyToTargetBar(nb, sb.chords, chordPolicy);
                bars.push(nb);
            }
            for (let i = startOffset; i < Math.min(existingLen, finalLen); i++) {
                const srcIdx = i - startOffset;
                const sb = srcIdx >= 0 && srcIdx < srcLen ? srcBars[srcIdx] : null;
                if (includeVocal) bars[i].vocal_notes = sb ? cloneNoteList(sb.vocal_notes) : [];
                if (includeIns) bars[i].ins_notes = sb ? cloneNoteList(sb.ins_notes) : [];
                if (includeChords) applyChordPolicyToTargetBar(bars[i], sb ? sb.chords : [], chordPolicy);
            }
            selectedNotes.clear();
            sliceHoverX = null;
            refreshTitle();
            resizeCanvases();
            rebuildRuler();
            updateHarmonyButtons();
            updateSelStatus(`📥 Imported ${voiceLabel} from ${sourceInfo ? (sourceInfo.isBlank ? "BLANK" : `% ${sourceInfo.label}`) : "clip"} (${srcBars.length} bars${startOffset ? `, from Bar ${startOffset + 1}` : ""}${extendTarget ? "" : " · fit to target"})`);
            updateTransportUI();
            drawGrid();
        } catch (err) {
            console.warn("Cross Clip import failed:", err);
            updateSelStatus("⚠ Cross Clip import failed: " + (err?.message || err));
        } finally {
            crossClipState.busy = false;
            updateCrossClipButtons();
        }
    };

    dupInsBtn.onclick = () => { crossClipState.dupIns = !crossClipState.dupIns; updateCrossClipButtons(); };
    dupChordsBtn.onclick = () => { crossClipState.dupChords = !crossClipState.dupChords; updateCrossClipButtons(); };
    dupVocalBtn.onclick = () => { crossClipState.dupVocal = !crossClipState.dupVocal; updateCrossClipButtons(); };
    impInsBtn.onclick = () => { crossClipState.impIns = !crossClipState.impIns; updateCrossClipButtons(); };
    impChordsBtn.onclick = () => { crossClipState.impChords = !crossClipState.impChords; updateCrossClipButtons(); };
    impVocalBtn.onclick = () => { crossClipState.impVocal = !crossClipState.impVocal; updateCrossClipButtons(); };
    dupToSel.onchange = updateCrossClipButtons;
    impFromSel.onchange = updateCrossClipButtons;
    dupBtn.onclick = duplicateToTargetClip;
    impBtn.onclick = importFromSourceClip;

    const afterBarsChange = () => {
        if (isPlaying || isPaused) stopPlayback();
        const { totalQ } = computeBarStarts();
        playheadQ = Math.max(0, Math.min(totalQ, playheadQ));
        selectedNotes.clear();
        sliceHoverX = null;
        refreshTitle();
        updateHarmonyButtons();
        updateSelStatus();
        resizeCanvases();
        rebuildRuler();
        updateTransportUI();
        drawGrid();
    };

    const doUndo = () => {
        if (!undoStack.length) return;
        redoStack.push(JSON.stringify(bars));
        bars = JSON.parse(undoStack.pop());
        updateHistoryButtons();
        afterBarsChange();
    };

    const doRedo = () => {
        if (!redoStack.length) return;
        undoStack.push(JSON.stringify(bars));
        bars = JSON.parse(redoStack.pop());
        updateHistoryButtons();
        afterBarsChange();
    };

    updateHistoryButtons = () => {
        if (undoBtn) undoBtn.disabled = undoStack.length === 0;
        if (redoBtn) redoBtn.disabled = redoStack.length === 0;
        const noClipboard = !(sharedClipboardNotes?.items?.length);
        if (pasteBtn) pasteBtn.disabled = noClipboard;
        if (pastePlaceBtn) pastePlaceBtn.disabled = noClipboard;
    };

    joinBtn.onclick = joinSelectedNotes;
    selVocalAllBtn.onclick = () => selectVoiceAllNotes("vocal");
    selInsAllBtn.onclick = () => selectVoiceAllNotes("ins");
    selAllBtn.onclick = selectAllNotes;
    deselBtn.onclick = deselectAllNotes;
    copySelBtn.onclick = () => copySelectedNotes();
    cutSelBtn.onclick = cutSelectedNotes;
    pasteBtn.onclick = pasteNotes;
    pastePlaceBtn.onclick = pasteInPlace;
    delSelBtn.onclick = deleteSelectedNotes;
    undoBtn.onclick = doUndo;
    redoBtn.onclick = doRedo;
    updateVoiceUI();
    updateHistoryButtons();

    // Harmony & Chord-Preset Bar
    const harmBar = document.createElement("div");
    harmBar.className = "ss2-pr-harmony";
    const harmLbl = document.createElement("span");
    harmLbl.textContent = "🎼 Chords & Snap:";
    harmLbl.style.fontWeight = "700";
    harmBar.appendChild(harmLbl);

    const presetSel = document.createElement("select");
    presetSel.className = "ss2-pr-sel";
    const refreshPresetDropdown = () => {
        const prev = presetSel.value || "none";
        presetSel.innerHTML = "";
        for (const [val, lbl] of buildPresetOptions(userPresets, "-- Choose Chord Preset --")) {
            const o = document.createElement("option");
            o.value = val;
            o.textContent = lbl;
            if (val === prev) o.selected = true;
            presetSel.appendChild(o);
        }
    };
    refreshPresetDropdown();
    harmBar.appendChild(presetSel);

    const customInp = document.createElement("input");
    customInp.className = "ss2-pr-inp";
    customInp.placeholder = "Custom chords: Am7, Fmaj7, C, G";
    customInp.style.display = "none";
    customInp.style.width = "190px";
    presetSel.onchange = () => {
        customInp.style.display = presetSel.value === "custom" ? "inline-block" : "none";
    };
    harmBar.appendChild(customInp);

    const snapSel = document.createElement("select");
    snapSel.className = "ss2-pr-sel";
    snapSel.innerHTML = `
        <option value="smart">Snap: Smart Harmonize (Beats->Chord, Passing->Scale)</option>
        <option value="chord_tones">Snap: Strict Chord Tones</option>
        <option value="scale">Snap: Key Scale Only</option>
        <option value="none">Snap: Chords Only (Keep Notes)</option>
    `;
    harmBar.appendChild(snapSel);

    const callHarmonize = async (usePreset, snapModeOverride = null) => {
        pushUndo();
        try {
            const resp = await api.fetchApi("/sheetsage2_abc_editor/harmonize_bars", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    bars,
                    key: activeKey,
                    bpm,
                    preset_id: usePreset ? presetSel.value : "none",
                    custom_chords: customInp.value,
                    snap_mode: snapModeOverride ?? snapSel.value,
                    voice_target: "both",
                }),
            });
            if (resp.ok) {
                const data = await resp.json();
                if (Array.isArray(data?.bars)) {
                    bars = data.bars;
                    afterBarsChange();
                    updateHistoryButtons();
                }
            }
        } catch (err) {
            console.warn("Harmonize error:", err);
        }
    };

    const applyPresetBtn = document.createElement("button");
    applyPresetBtn.className = "ss2-pr-btn accent";
    applyPresetBtn.textContent = "Apply Preset";
    applyPresetBtn.onclick = () => callHarmonize(true);
    harmBar.appendChild(applyPresetBtn);

    const snapNowBtn = document.createElement("button");
    snapNowBtn.className = "ss2-pr-btn";
    snapNowBtn.textContent = "⚡ Snap Notes to Chords";
    snapNowBtn.onclick = () => callHarmonize(false, snapSel.value === "none" ? "smart" : snapSel.value);
    harmBar.appendChild(snapNowBtn);

    const copyChordsBtn = document.createElement("button");
    copyChordsBtn.type = "button";
    copyChordsBtn.className = "ss2-pr-btn chord-clip";
    copyChordsBtn.textContent = "📋 Copy Chords";
    copyChordsBtn.title = "Copy this clip's chord progression (from first to last bar containing chords) to the chord clipboard";
    harmBar.appendChild(copyChordsBtn);

    const pasteChordsBtn = document.createElement("button");
    pasteChordsBtn.type = "button";
    pasteChordsBtn.className = "ss2-pr-btn chord-clip";
    pasteChordsBtn.textContent = "📥 Paste Chords";
    pasteChordsBtn.title = "Paste copied chords starting at the playhead bar, replacing destination chords; extends clip if needed (Undo available)";
    harmBar.appendChild(pasteChordsBtn);

    const clearChordsBtn = document.createElement("button");
    clearChordsBtn.type = "button";
    clearChordsBtn.className = "ss2-pr-btn";
    clearChordsBtn.textContent = "🧹 Clear All Chords";
    clearChordsBtn.title = "Remove every chord event from this clip (notes, selected notes, bar count and timing stay)";
    harmBar.appendChild(clearChordsBtn);

    const getChordCount = () => bars.reduce((n, b) => n + (b.chords?.length || 0), 0);
    const getLastContentBarIdx = () => {
        let last = -1;
        bars.forEach((b, i) => {
            if ((b.vocal_notes?.length || 0) + (b.ins_notes?.length || 0) + (b.chords?.length || 0) > 0) last = i;
        });
        return last;
    };
    const getTrailingEmptyBarCount = () => {
        let cnt = 0;
        for (let i = bars.length - 1; i >= 0; i--) {
            const b = bars[i];
            if ((b.vocal_notes?.length || 0) + (b.ins_notes?.length || 0) + (b.chords?.length || 0) > 0) break;
            cnt++;
        }
        return cnt;
    };

    updateHarmonyButtons = () => {
        const chordCount = getChordCount();
        copyChordsBtn.disabled = chordCount === 0;
        copyChordsBtn.textContent = chordCount ? `📋 Copy Chords (${chordCount})` : "📋 Copy Chords";
        const chordClipBars = sharedClipboardChords?.barCount || 0;
        pasteChordsBtn.disabled = chordClipBars === 0;
        pasteChordsBtn.textContent = chordClipBars ? `📥 Paste Chords (${chordClipBars})` : "📥 Paste Chords";
        clearChordsBtn.disabled = chordCount === 0;
        clearChordsBtn.textContent = chordCount ? `🧹 Clear All Chords (${chordCount})` : "🧹 Clear All Chords";
        const last = getLastContentBarIdx();
        trimEndBtn.disabled = last < 0 || last >= bars.length - 1;
        extendEndingBtn.disabled = bars.length === 0 || getTrailingEmptyBarCount() >= 2;
    };

    const copyChordProgression = () => {
        const prog = extractChordProgression(bars);
        if (!prog) {
            updateSelStatus("No chords to copy — add chords first");
            return;
        }
        sharedClipboardChords = JSON.parse(JSON.stringify(prog));
        updateHarmonyButtons();
        updateSelStatus(`📋 Copied ${prog.chordCount} chord${prog.chordCount === 1 ? "" : "s"} over ${prog.barCount} bar${prog.barCount === 1 ? "" : "s"} to the chord clipboard`);
    };

    const pasteChordProgression = () => {
        if (!sharedClipboardChords?.bars?.length) {
            updateSelStatus("Chord clipboard is empty — copy chords first");
            return;
        }
        if (!bars.length) {
            updateSelStatus("No bars to paste chords into");
            return;
        }
        const startIdx = Math.max(0, Math.min(bars.length - 1, getBarNumberAtQ(playheadQ) - 1));
        const wasPlaying = isPlaying;
        const resumeAtQ = wasPlaying ? getCurrentPlayheadQ() : playheadQ;
        if (wasPlaying) clearPlayNodes();
        pushUndo();
        let res;
        try {
            res = pasteChordProgressionIntoBars(bars, JSON.parse(JSON.stringify(sharedClipboardChords)), startIdx, bpm);
        } catch (err) {
            updateSelStatus("⚠ Paste Chords failed: " + (err?.message || err));
            return;
        }
        if (res.extended) {
            refreshTitle();
            resizeCanvases();
            updateTransportUI();
        }
        rebuildRuler();
        updateHarmonyButtons();
        if (wasPlaying) scheduleFrom(resumeAtQ);
        updateSelStatus(`📥 Pasted ${res.chordCount} chord${res.chordCount === 1 ? "" : "s"} over ${res.barCount} bar${res.barCount === 1 ? "" : "s"} starting at Bar ${res.startBarIndex + 1}${res.extended ? " — clip extended" : ""}`);
        drawGrid();
    };

    const clearAllChords = () => {
        const totalChords = getChordCount();
        if (!totalChords) {
            updateSelStatus("No chords to clear");
            return;
        }
        const wasPlaying = isPlaying;
        const resumeAtQ = wasPlaying ? getCurrentPlayheadQ() : playheadQ;
        if (wasPlaying) clearPlayNodes();
        pushUndo();
        let removed = 0;
        for (const b of bars) {
            removed += (b.chords?.length || 0);
            b.chords = [];
        }
        updateHarmonyButtons();
        rebuildRuler();
        if (wasPlaying) scheduleFrom(resumeAtQ);
        updateSelStatus(`🧹 Cleared ${removed} chord${removed === 1 ? "" : "s"} — notes, selection, bars and timing kept`);
        drawGrid();
    };

    const barHasMusic = (b) => ((b.vocal_notes?.length || 0) + (b.ins_notes?.length || 0) + (b.chords?.length || 0)) > 0;

    const cleanupSelectionForBars = () => {
        for (const n of [...selectedNotes]) {
            if (!bars.some((b) => b.vocal_notes?.includes(n) || b.ins_notes?.includes(n))) selectedNotes.delete(n);
        }
    };

    const refreshAfterBarStructureChange = (statusMsg) => {
        const { totalQ } = computeBarStarts();
        playheadQ = Math.max(0, Math.min(totalQ, playheadQ));
        sliceHoverX = null;
        refreshTitle();
        resizeCanvases();
        rebuildRuler();
        updateTransportUI();
        updateHarmonyButtons();
        updateSelStatus(statusMsg);
        drawGrid();
    };

    const insertBlankBarAt = (barIdx, side) => {
        if (barIdx < 0 || barIdx >= bars.length) return;
        const tpl = bars[barIdx];
        const newBar = {
            meter_num: tpl.meter_num || 4,
            meter_den: tpl.meter_den || 4,
            key: tpl.key || activeKey || "C",
            bpm: tpl.bpm || bpm,
            chords: [],
            vocal_notes: [],
            ins_notes: [],
        };
        pushUndo();
        if (isPlaying || isPaused) stopPlayback();
        const insertIdx = side === "left" ? barIdx : barIdx + 1;
        bars.splice(insertIdx, 0, newBar);
        refreshAfterBarStructureChange(`➕ Added blank Bar to the ${side === "left" ? "left" : "right"} of Bar ${barIdx + 1} — now ${bars.length} bars`);
    };

    const trimBarsToSide = (barIdx, side) => {
        if (barIdx < 0 || barIdx >= bars.length) return;
        let keptBars;
        let removedBars;
        if (side === "left") {
            if (barIdx <= 0) return;
            removedBars = bars.slice(0, barIdx);
            keptBars = bars.slice(barIdx);
        } else {
            if (barIdx >= bars.length - 1) return;
            removedBars = bars.slice(barIdx + 1);
            keptBars = bars.slice(0, barIdx + 1);
        }
        if (removedBars.some(barHasMusic)) {
            const rangeText = side === "left"
                ? `Bars 1–${barIdx}`
                : `Bars ${barIdx + 2}–${bars.length}`;
            const ok = confirm(
                `Trim bars to the ${side === "left" ? "left" : "right"} of Bar ${barIdx + 1}?\n\n` +
                `This removes ${rangeText}, which contain notes or chords. Undo is available.`
            );
            if (!ok) return;
        }
        const removedQ = side === "left" ? removedBars.reduce((sum, b) => sum + barLenQ(b), 0) : 0;
        pushUndo();
        if (isPlaying || isPaused) stopPlayback();
        bars = keptBars;
        cleanupSelectionForBars();
        if (side === "left") playheadQ = Math.max(0, playheadQ - removedQ);
        refreshAfterBarStructureChange(
            `🗑 Trimmed ${removedBars.length} bar${removedBars.length === 1 ? "" : "s"} to the ${side === "left" ? "left" : "right"} of Bar ${barIdx + 1} — now ${bars.length} bars`
        );
    };

    const deleteBarAt = (barIdx) => {
        if (barIdx < 0 || barIdx >= bars.length) return;
        if (bars.length <= 1) {
            updateSelStatus("⚠ Cannot delete the only remaining bar");
            return;
        }
        const target = bars[barIdx];
        const hadMusic = barHasMusic(target);
        if (hadMusic) {
            const ok = confirm(
                `Delete Bar ${barIdx + 1}?\n\n` +
                `This bar contains notes or chords. Undo is available.`
            );
            if (!ok) return;
        }
        const { starts } = computeBarStarts();
        const removedStartQ = starts[barIdx] || 0;
        const removedQ = barLenQ(target);
        pushUndo();
        if (isPlaying || isPaused) stopPlayback();
        bars.splice(barIdx, 1);
        cleanupSelectionForBars();
        if (playheadQ >= removedStartQ) playheadQ = Math.max(0, playheadQ - removedQ);
        refreshAfterBarStructureChange(
            `🗑 Deleted Bar ${barIdx + 1}${hadMusic ? "" : " (empty)"} — now ${bars.length} bar${bars.length === 1 ? "" : "s"}`
        );
    };

    const extendToEnding = () => {
        if (!bars.length) return;
        const trailingEmpty = getTrailingEmptyBarCount();
        const missing = Math.max(0, 2 - trailingEmpty);
        if (missing === 0) {
            updateSelStatus("Clip already ends with 2 empty bars — no extension needed");
            return;
        }
        pushUndo();
        if (isPlaying || isPaused) stopPlayback();
        const lastBar = bars[bars.length - 1];
        for (let i = 0; i < missing; i++) {
            bars.push({
                meter_num: lastBar.meter_num || 4,
                meter_den: lastBar.meter_den || 4,
                key: lastBar.key || activeKey || "C",
                bpm: lastBar.bpm || bpm,
                chords: [],
                vocal_notes: [],
                ins_notes: [],
            });
        }
        refreshAfterBarStructureChange(
            `🏁 Extended clip with ${missing} empty ending bar${missing === 1 ? "" : "s"} — now ends with 2 empty bars (${bars.length} bars total)`
        );
    };

    const splitClipAtBarEdge = async (barIdx, side) => {
        if (barIdx < 0 || barIdx >= bars.length) return;
        if (isDraft) {
            updateSelStatus("Split is unavailable in a draft — apply or create the clip first");
            return;
        }
        if (typeof onSplitClip !== "function") {
            updateSelStatus("Split is unavailable in this context");
            return;
        }
        let currentBars;
        let otherBars;
        let placeOther;
        if (side === "right") {
            if (barIdx >= bars.length - 1) return;
            currentBars = bars.slice(0, barIdx + 1);
            otherBars = bars.slice(barIdx + 1);
            placeOther = "after";
        } else {
            if (barIdx <= 0) return;
            currentBars = bars.slice(barIdx);
            otherBars = bars.slice(0, barIdx);
            placeOther = "before";
        }
        if (!otherBars.length || !currentBars.length) return;
        try {
            if (isPlaying || isPaused) stopPlayback();
            await onSplitClip({
                currentBars: JSON.parse(JSON.stringify(currentBars)),
                otherBars: JSON.parse(JSON.stringify(otherBars)),
                placeOther,
            });
            closeModal();
        } catch (err) {
            updateSelStatus("⚠ Split failed: " + (err?.message || err));
        }
    };

    const trimClipToBar = (keepLastIdx) => {
        const oldLen = bars.length;
        if (keepLastIdx < 0 || keepLastIdx >= oldLen - 1) return false;
        pushUndo();
        if (isPlaying || isPaused) stopPlayback();
        bars = bars.slice(0, keepLastIdx + 1);
        cleanupSelectionForBars();
        const removed = oldLen - bars.length;
        refreshAfterBarStructureChange(
            `✂ Trimmed ${removed} empty trailing bar${removed === 1 ? "" : "s"} — now ${bars.length} bar${bars.length === 1 ? "" : "s"}`
        );
        return true;
    };

    const trimEmptyEnd = () => {
        const last = getLastContentBarIdx();
        if (last < 0) {
            updateSelStatus("Nothing to trim — clip has no notes or chords, so its length stays the same");
            return;
        }
        if (last >= bars.length - 1) {
            updateSelStatus("Nothing to trim — the last bar already contains notes or chords");
            return;
        }
        trimClipToBar(last);
    };

    copyChordsBtn.onclick = () => copyChordProgression();
    pasteChordsBtn.onclick = () => pasteChordProgression();
    clearChordsBtn.onclick = () => clearAllChords();
    trimEndBtn.onclick = () => trimEmptyEnd();
    extendEndingBtn.onclick = () => extendToEnding();

    modal.appendChild(harmBar);

    // Workspace
    const ws = document.createElement("div");
    ws.className = "ss2-pr-workspace";

    const rulerRow = document.createElement("div");
    rulerRow.className = "ss2-pr-ruler-row";
    const corner = document.createElement("div");
    corner.className = "ss2-pr-corner";
    corner.textContent = "Pitch";
    rulerRow.appendChild(corner);

    const rulerScroll = document.createElement("div");
    rulerScroll.className = "ss2-pr-ruler-scroll";
    const rulerInner = document.createElement("div");
    rulerInner.className = "ss2-pr-ruler-inner";
    rulerScroll.appendChild(rulerInner);
    rulerRow.appendChild(rulerScroll);
    ws.appendChild(rulerRow);

    const gridRow = document.createElement("div");
    gridRow.className = "ss2-pr-grid-row";

    const keysScroll = document.createElement("div");
    keysScroll.className = "ss2-pr-keys-scroll";
    const keysCanvas = document.createElement("canvas");
    keysCanvas.width = 62;
    keysCanvas.height = NUM_ROWS * rowH;
    keysCanvas.draggable = false;
    keysCanvas.addEventListener("dragstart", (e) => e.preventDefault());
    keysScroll.appendChild(keysCanvas);
    gridRow.appendChild(keysScroll);

    const canvasScroll = document.createElement("div");
    canvasScroll.className = "ss2-pr-canvas-scroll";
    const gridCanvas = document.createElement("canvas");
    gridCanvas.draggable = false;
    gridCanvas.addEventListener("dragstart", (e) => { e.preventDefault(); return false; });
    gridCanvas.addEventListener("selectstart", (e) => { e.preventDefault(); return false; });
    canvasScroll.appendChild(gridCanvas);
    gridRow.appendChild(canvasScroll);

    ws.appendChild(gridRow);
    modal.appendChild(ws);

    canvasScroll.onscroll = () => {
        rulerScroll.scrollLeft = canvasScroll.scrollLeft;
        keysScroll.scrollTop = canvasScroll.scrollTop;
    };

    const drawKeys = () => {
        const ctx = keysCanvas.getContext("2d");
        const scaleSet = getKeyScaleSet(activeKey);
        for (let m = MAX_MIDI; m >= MIN_MIDI; m--) {
            const r = MAX_MIDI - m;
            const y = r * rowH;
            const pc = m % 12;
            const isBlack = BLACK_PCS.has(pc);
            const inScale = scaleSet.has(pc);
            ctx.fillStyle = isBlack ? "#1e222e" : (inScale ? "#e2e8f0" : "#cbd5e1");
            ctx.fillRect(0, y, 62, rowH - 1);
            if (!isBlack && inScale) {
                ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
                ctx.fillRect(0, y, 6, rowH - 1);
            }
            ctx.fillStyle = isBlack ? "#94a3b8" : "#1e293b";
            ctx.font = pc === 0 ? "bold 10px sans-serif" : "9px sans-serif";
            ctx.fillText(midiName(m), 10, y + rowH - 3);
        }
    };

    const resizeCanvases = () => {
        const { totalQ } = computeBarStarts();
        gridCanvas.width = Math.max(400, Math.ceil(totalQ * pxPerQ));
        gridCanvas.height = NUM_ROWS * rowH;
        const keyCanvasH = NUM_ROWS * rowH;
        if (keysCanvas.height !== keyCanvasH) keysCanvas.height = keyCanvasH;
        rulerInner.style.width = `${gridCanvas.width}px`;
    };

    const rebuildRuler = () => {
        rulerInner.innerHTML = "";
        const { starts } = computeBarStarts();
        bars.forEach((b, bIdx) => {
            const bW = barLenQ(b) * pxPerQ;
            const bEl = document.createElement("div");
            bEl.className = "ss2-pr-bar-hdr";
            bEl.style.left = `${starts[bIdx] * pxPerQ}px`;
            bEl.style.width = `${bW}px`;

            const bTop = document.createElement("div");
            bTop.className = "ss2-pr-bar-top";
            const makeBarAct = (kind, side, symbol, title, disabled, onClick) => {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = `ss2-pr-bar-act ${kind}`;
                btn.textContent = symbol;
                btn.title = title;
                btn.disabled = Boolean(disabled);
                btn.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!btn.disabled) onClick();
                };
                return btn;
            };
            const leftActs = document.createElement("div");
            leftActs.className = "ss2-pr-bar-actions";
            leftActs.append(
                makeBarAct("trim", "left", "←🗑", `Trim bars to the left of Bar ${bIdx + 1} — keep Bar ${bIdx + 1} to end (asks before removing music)`, bIdx === 0, () => trimBarsToSide(bIdx, "left")),
                makeBarAct("split", "left", "←✂", `Split clip before Bar ${bIdx + 1} — left part becomes a new clip before this clip (applies current edits)`, bIdx === 0 || isDraft || typeof onSplitClip !== "function", () => splitClipAtBarEdge(bIdx, "left")),
                makeBarAct("blank", "left", "←➕", `Add a blank bar to the left of Bar ${bIdx + 1}`, false, () => insertBlankBarAt(bIdx, "left"))
            );
            const rightActs = document.createElement("div");
            rightActs.className = "ss2-pr-bar-actions";
            rightActs.append(
                makeBarAct("blank", "right", "➕→", `Add a blank bar to the right of Bar ${bIdx + 1}`, false, () => insertBlankBarAt(bIdx, "right")),
                makeBarAct("split", "right", "✂→", `Split clip after Bar ${bIdx + 1} — right part becomes a new clip after this clip (applies current edits)`, bIdx === bars.length - 1 || isDraft || typeof onSplitClip !== "function", () => splitClipAtBarEdge(bIdx, "right")),
                makeBarAct("trim", "right", "🗑→", `Trim bars to the right of Bar ${bIdx + 1} — keep Bars 1–${bIdx + 1} (asks before removing music)`, bIdx === bars.length - 1, () => trimBarsToSide(bIdx, "right"))
            );
            const bTitleWrap = document.createElement("div");
            bTitleWrap.className = "ss2-pr-bar-title-wrap";
            const bTitle = document.createElement("span");
            bTitle.className = "ss2-pr-bar-title";
            bTitle.textContent = `Bar ${bIdx + 1}`;
            bTitleWrap.append(
                bTitle,
                makeBarAct("del", "right", "✕", `Delete Bar ${bIdx + 1} (empty bars are removed immediately; bars with notes or chords ask first; Undo restores)`, bars.length <= 1, () => deleteBarAt(bIdx))
            );
            bTop.append(leftActs, bTitleWrap, rightActs);
            bEl.appendChild(bTop);

            const chordWrap = document.createElement("div");
            chordWrap.className = "ss2-pr-bar-chords";
            const chordList = document.createElement("div");
            chordList.className = "ss2-pr-chord-list";
            const barChords = Array.isArray(b.chords)
                ? b.chords.slice().sort((a, c) => (Number(a.offset_q) || 0) - (Number(c.offset_q) || 0))
                : [];
            for (const ch of barChords) {
                const sym = String(ch.symbol || "-");
                const beatTxt = fmtChordBeat(b, ch.offset_q);
                const chPill = document.createElement("span");
                chPill.className = "ss2-pr-chord-pill";
                chPill.title = `Chord ${sym} at ${beatTxt} — click to edit, drag horizontally to move`;
                const symSpan = document.createElement("span");
                symSpan.textContent = sym;
                const delBtn = document.createElement("button");
                delBtn.type = "button";
                delBtn.className = "ss2-pr-chord-del";
                delBtn.textContent = "✕";
                delBtn.title = `Remove chord ${sym} from ${beatTxt}`;
                delBtn.onpointerdown = (e) => { e.stopPropagation(); };
                delBtn.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    pushUndo();
                    removeChordAtOffset(b, ch.offset_q);
                    rebuildRuler();
                    updateHarmonyButtons();
                    drawGrid();
                    updateSelStatus(`Removed chord ${sym} from Bar ${bIdx + 1} (${beatTxt})`);
                };
                chPill.append(symSpan, delBtn);
                let suppressClick = false;
                chPill.onpointerdown = (e) => {
                    if (e.button !== 0 || e.target === delBtn) return;
                    e.stopPropagation();
                    const startX = e.clientX;
                    let didMove = false;
                    const onMove = (ev) => {
                        if (Math.abs(ev.clientX - startX) > 3) didMove = true;
                    };
                    const onUp = (ev) => {
                        window.removeEventListener("pointermove", onMove);
                        window.removeEventListener("pointerup", onUp);
                        if (!didMove) return;
                        suppressClick = true;
                        const rect = rulerInner.getBoundingClientRect();
                        const freshStarts = computeBarStarts().starts;
                        const barStart = freshStarts[bIdx] ?? starts[bIdx];
                        const bLen = barLenQ(b);
                        const step = gridQ > 0 ? gridQ : 0.25;
                        let local = (ev.clientX - rect.left) / pxPerQ - barStart;
                        local = Math.round(local / step) * step;
                        const maxLocal = Math.max(0, Math.floor((bLen - 1e-6) / step) * step);
                        local = Math.max(0, Math.min(maxLocal, Math.round(local * 1e6) / 1e6));
                        if (Math.abs(local - (Number(ch.offset_q) || 0)) <= 1e-4) {
                            setTimeout(() => { suppressClick = false; }, 0);
                            return;
                        }
                        if ((b.chords || []).some((c) => c !== ch && Math.abs((Number(c.offset_q) || 0) - local) <= 1e-4)) {
                            updateSelStatus(`⚠ Could not move chord ${sym}: another chord already exists at Bar ${bIdx + 1} ${fmtChordBeat(b, local)}`);
                            setTimeout(() => { suppressClick = false; }, 0);
                            return;
                        }
                        pushUndo();
                        const moved = moveChordInBar(b, ch.offset_q, local);
                        if (moved.moved) {
                            rebuildRuler();
                            updateHarmonyButtons();
                            drawGrid();
                            updateSelStatus(`Moved chord ${sym} to Bar ${bIdx + 1} ${fmtChordBeat(b, local)}`);
                        } else {
                            updateSelStatus(`⚠ Could not move chord ${sym}: ${moved.reason}`);
                        }
                        setTimeout(() => { suppressClick = false; }, 0);
                    };
                    window.addEventListener("pointermove", onMove);
                    window.addEventListener("pointerup", onUp);
                };
                chPill.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (suppressClick) { suppressClick = false; return; }
                    openChordPickerModal({
                        barIndex: bIdx,
                        barData: b,
                        activeKey,
                        currentChord: sym,
                        onPlayChord: playChordPreview,
                        onPick: (picked) => {
                            if (!picked) return;
                            pushUndo();
                            addOrReplaceChordAtOffset(b, ch.offset_q, picked);
                            rebuildRuler();
                            updateHarmonyButtons();
                            drawGrid();
                            updateSelStatus(`Updated chord at Bar ${bIdx + 1} ${beatTxt} → ${picked}`);
                        },
                    });
                };
                chordList.appendChild(chPill);
            }
            const addChordBtn = document.createElement("button");
            addChordBtn.type = "button";
            addChordBtn.className = "ss2-pr-chord-add";
            addChordBtn.textContent = barChords.length ? "＋" : "＋ Chord";
            addChordBtn.title = "Add chord at the playhead/seek position in this bar (or the next free grid slot)";
            addChordBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                const freshStarts = computeBarStarts().starts;
                const barStart = freshStarts[bIdx] ?? starts[bIdx];
                const bLen = barLenQ(b);
                const step = gridQ > 0 ? gridQ : 0.25;
                const maxLocal = Math.max(0, Math.floor((bLen - 1e-6) / step) * step);
                let local = (playheadQ >= barStart - 1e-4 && playheadQ < barStart + bLen - 1e-4)
                    ? playheadQ - barStart
                    : 0;
                local = Math.round(local / step) * step;
                local = Math.max(0, Math.min(maxLocal, Math.round(local * 1e6) / 1e6));
                const existing = b.chords || [];
                let tries = 0;
                const maxTries = Math.max(1, Math.round(bLen / step));
                while (existing.some((c) => Math.abs((Number(c.offset_q) || 0) - local) <= 1e-4) && tries++ < maxTries) {
                    local += step;
                    if (local > maxLocal + 1e-6) local = 0;
                    local = Math.round(local * 1e6) / 1e6;
                }
                if (existing.some((c) => Math.abs((Number(c.offset_q) || 0) - local) <= 1e-4)) {
                    updateSelStatus(`All grid slots in Bar ${bIdx + 1} already contain chords — click a chord to edit it`);
                    return;
                }
                openChordPickerModal({
                    barIndex: bIdx,
                    barData: b,
                    activeKey,
                    currentChord: "-",
                    onPlayChord: playChordPreview,
                    onPick: (picked) => {
                        if (!picked) return;
                        pushUndo();
                        addOrReplaceChordAtOffset(b, local, picked);
                        rebuildRuler();
                        updateHarmonyButtons();
                        drawGrid();
                        updateSelStatus(`Added chord ${picked} at Bar ${bIdx + 1} ${fmtChordBeat(b, local)}`);
                    },
                });
            };
            chordWrap.append(chordList, addChordBtn);
            bEl.appendChild(chordWrap);
            rulerInner.appendChild(bEl);
        });
    };

    let dragState = null;

    const drawGrid = () => {
        const ctx = gridCanvas.getContext("2d");
        const w = gridCanvas.width;
        const h = gridCanvas.height;
        ctx.clearRect(0, 0, w, h);

        const scaleSet = getKeyScaleSet(activeKey);
        const hoverBar = bars[hoveredBarIdx];
        let hoveredChordSym = hoverBar?.chords?.[0]?.symbol;
        if (hoverBar?.chords?.length) {
            const barStart = computeBarStarts().starts[hoveredBarIdx] || 0;
            const localQ = playheadQ - barStart;
            if (localQ >= 0 && localQ <= barLenQ(hoverBar)) {
                const sortedChords = hoverBar.chords.slice().sort((a, b) => (Number(a.offset_q) || 0) - (Number(b.offset_q) || 0));
                let activeChord = sortedChords[0];
                for (const ch of sortedChords) {
                    if ((Number(ch.offset_q) || 0) <= localQ + 1e-6) activeChord = ch;
                    else break;
                }
                hoveredChordSym = activeChord?.symbol;
            }
        }
        const chordInfo = parseChordPcs(hoveredChordSym);

        for (let m = MAX_MIDI; m >= MIN_MIDI; m--) {
            const r = MAX_MIDI - m;
            const y = r * rowH;
            const pc = m % 12;
            const isBlack = BLACK_PCS.has(pc);
            const inScale = scaleSet.has(pc);
            const inChord = chordInfo?.pcs.has(pc);

            let bg = isBlack ? "#0c0f15" : "#121620";
            if (inScale) bg = isBlack ? "#111622" : "#171d2b";
            if (inChord) bg = "#1e2420";
            ctx.fillStyle = bg;
            ctx.fillRect(0, y, w, rowH);

            ctx.strokeStyle = pc === 0 ? "#2c3548" : "#191f2e";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, y + rowH - 0.5);
            ctx.lineTo(w, y + rowH - 0.5);
            ctx.stroke();
        }

        const { starts, totalQ } = computeBarStarts();
        for (let q = 0; q <= totalQ; q += gridQ) {
            const x = Math.round(q * pxPerQ) + 0.5;
            const isBeat = Math.abs(q - Math.round(q)) < 1e-6;
            ctx.strokeStyle = isBeat ? "#252d40" : "#171c28";
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
        }
        starts.forEach((sq) => {
            const x = Math.round(sq * pxPerQ) + 0.5;
            ctx.strokeStyle = "#475569";
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
        });

        const drawVoice = (voiceKey, fillCol, strokeCol, isActive) => {
            bars.forEach((b, bIdx) => {
                const bStartQ = starts[bIdx];
                const list = voiceKey === "vocal" ? (b.vocal_notes || []) : (b.ins_notes || []);
                for (const n of list) {
                    const x = (bStartQ + n.offset_q) * pxPerQ;
                    const nw = Math.max(6, n.dur_q * pxPerQ - 1);
                    const y = (MAX_MIDI - n.midi) * rowH + 1;
                    const nh = rowH - 2;
                    const isSel = isActive && selectedNotes.has(n);

                    ctx.fillStyle = isSel ? "#f59e0b" : fillCol;
                    ctx.fillRect(x, y, nw, nh);
                    if (isActive) {
                        ctx.strokeStyle = isSel ? "#ffffff" : strokeCol;
                        ctx.lineWidth = isSel ? 1.5 : 1;
                        ctx.strokeRect(x + 0.5, y + 0.5, nw - 1, nh - 1);
                        ctx.lineWidth = 1;
                        if (nw > 22) {
                            ctx.fillStyle = isSel ? "#0f172a" : "#fff";
                            ctx.font = isSel ? "bold 9px sans-serif" : "9px sans-serif";
                            ctx.fillText(midiName(n.midi), x + 3, y + nh - 2);
                        }
                    }
                }
            });
        };

        if (editVoice === "vocal") {
            drawVoice("ins", "rgba(56, 189, 248, 0.25)", "", false);
            drawVoice("vocal", "#f472b6", "#fbcfe8", true);
        } else {
            drawVoice("vocal", "rgba(244, 114, 182, 0.25)", "", false);
            drawVoice("ins", "#38bdf8", "#bae6fd", true);
        }

        if (dragState?.mode === "box") {
            const rx = Math.min(dragState.startX, dragState.curX);
            const ry = Math.min(dragState.startY, dragState.curY);
            const rw = Math.abs(dragState.curX - dragState.startX);
            const rh = Math.abs(dragState.curY - dragState.startY);
            ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
            ctx.fillRect(rx, ry, rw, rh);
            ctx.strokeStyle = "#38bdf8";
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(rx + 0.5, ry + 0.5, rw, rh);
            ctx.setLineDash([]);
        }

        if (sliceHoverX != null) {
            const sx = Math.round(sliceHoverX) + 0.5;
            ctx.strokeStyle = "#fbbf24";
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(sx, 0);
            ctx.lineTo(sx, h);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.lineWidth = 1;
        }

        if (playheadQ >= 0) {
            const px = Math.round(playheadQ * pxPerQ) + 0.5;
            ctx.strokeStyle = "#4ade80";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(px, 0);
            ctx.lineTo(px, h);
            ctx.stroke();
            ctx.lineWidth = 1;
        }
    };

    const getCanvasPos = (ev) => {
        const rect = gridCanvas.getBoundingClientRect();
        const x = Math.max(0, Math.min(gridCanvas.width, ev.clientX - rect.left));
        const y = Math.max(0, Math.min(gridCanvas.height - 1, ev.clientY - rect.top));
        const q = x / pxPerQ;
        const midi = MAX_MIDI - Math.floor(y / rowH);
        return { x, y, q, midi: Math.max(MIN_MIDI, Math.min(MAX_MIDI, midi)) };
    };

    const findBarAtQ = (q) => {
        const { starts } = computeBarStarts();
        for (let i = bars.length - 1; i >= 0; i--) {
            if (q >= starts[i]) return { barIdx: i, barStartQ: starts[i] };
        }
        return { barIdx: 0, barStartQ: 0 };
    };

    const hitTestNote = (x, midi) => {
        const { starts } = computeBarStarts();
        for (let bIdx = 0; bIdx < bars.length; bIdx++) {
            const list = getActiveList(bars[bIdx]);
            const bStartQ = starts[bIdx];
            for (let nIdx = 0; nIdx < list.length; nIdx++) {
                const n = list[nIdx];
                if (n.midi !== midi) continue;
                const nx = (bStartQ + n.offset_q) * pxPerQ;
                const nw = Math.max(6, n.dur_q * pxPerQ - 1);
                if (x >= nx && x <= nx + nw) {
                    const nearEdge = x >= nx + nw - 7;
                    return { barIdx: bIdx, noteIdx: nIdx, note: n, nearEdge, barStartQ: bStartQ };
                }
            }
        }
        return null;
    };

    const splitNoteAtLocal = (barIdx, note, localCut) => {
        const list = getActiveList(bars[barIdx]);
        const oldEnd = note.offset_q + note.dur_q;
        if (localCut - note.offset_q < gridQ - 1e-6 || oldEnd - localCut < gridQ - 1e-6) return false;
        const right = { offset_q: localCut, dur_q: oldEnd - localCut, midi: note.midi };
        note.dur_q = localCut - note.offset_q;
        list.push(right);
        if (selectedNotes.has(note)) selectedNotes.add(right);
        return true;
    };

    const sliceAllAtAbsQ = (absQ, dragRef = null) => {
        const { starts } = computeBarStarts();
        const targets = [];
        bars.forEach((b, bIdx) => {
            const localCut = absQ - starts[bIdx];
            for (const n of getActiveList(b)) {
                const nEnd = n.offset_q + n.dur_q;
                if (localCut - n.offset_q >= gridQ - 1e-6 && nEnd - localCut >= gridQ - 1e-6) {
                    targets.push({ barIdx: bIdx, note: n, localCut });
                }
            }
        });
        if (!targets.length) return false;
        if (dragRef) {
            if (!dragRef.pushedUndo) {
                pushUndo();
                dragRef.pushedUndo = true;
            }
        } else {
            pushUndo();
        }
        let sliced = 0;
        for (const t of targets) {
            if (splitNoteAtLocal(t.barIdx, t.note, t.localCut)) sliced++;
        }
        if (sliced) {
            for (const b of bars) {
                b.vocal_notes?.sort((a, c) => a.offset_q - c.offset_q);
                b.ins_notes?.sort((a, c) => a.offset_q - c.offset_q);
            }
            selectedNotes.clear();
            updateSelStatus(`✂ Sliced ${sliced} note${sliced > 1 ? "s" : ""}`);
        }
        return sliced > 0;
    };

    gridCanvas.oncontextmenu = (e) => e.preventDefault();
    gridCanvas.onmouseleave = () => {
        if (!dragState && sliceHoverX != null) {
            sliceHoverX = null;
            drawGrid();
        }
    };

    const handleMouseMove = (e) => {
        const { x, y, q, midi } = getCanvasPos(e);
        const { barIdx } = findBarAtQ(q);
        if (barIdx !== hoveredBarIdx) {
            hoveredBarIdx = barIdx;
            if (!dragState) drawGrid();
        }

        if (!dragState) {
            const hit = hitTestNote(x, midi);
            if (toolMode === "erase") gridCanvas.style.cursor = hit ? "not-allowed" : "crosshair";
            else if (toolMode === "slice") {
                gridCanvas.style.cursor = hit ? "col-resize" : "crosshair";
                let nextHoverX = null;
                if (hit) {
                    const localCut = Math.round((q - hit.barStartQ) / gridQ) * gridQ;
                    const endQ = hit.note.offset_q + hit.note.dur_q;
                    if (localCut - hit.note.offset_q >= gridQ - 1e-6 && endQ - localCut >= gridQ - 1e-6) {
                        nextHoverX = (hit.barStartQ + localCut) * pxPerQ;
                    }
                }
                if (nextHoverX !== sliceHoverX) {
                    sliceHoverX = nextHoverX;
                    drawGrid();
                }
            } else {
                if (sliceHoverX != null) {
                    sliceHoverX = null;
                    drawGrid();
                }
                if (hit) gridCanvas.style.cursor = hit.nearEdge ? "ew-resize" : "grab";
                else gridCanvas.style.cursor = toolMode === "select" ? "cell" : "crosshair";
            }
            return;
        }

        if (dragState.mode === "slice") {
            const absQ = Math.max(0, Math.min(computeBarStarts().totalQ, Math.round(q / gridQ) * gridQ));
            sliceHoverX = absQ * pxPerQ;
            if (Math.abs(absQ - dragState.lastAbsQ) > 1e-6) {
                dragState.lastAbsQ = absQ;
                sliceAllAtAbsQ(absQ, dragState);
            }
            drawGrid();
            return;
        }

        if (dragState.mode === "box") {
            dragState.curX = x;
            dragState.curY = y;
            const qMin = Math.min(dragState.startX, x) / pxPerQ;
            const qMax = Math.max(dragState.startX, x) / pxPerQ;
            const mMax = MAX_MIDI - Math.floor(Math.min(dragState.startY, y) / rowH);
            const mMin = MAX_MIDI - Math.floor(Math.max(dragState.startY, y) / rowH);

            if (!dragState.additive) selectedNotes.clear();
            else {
                selectedNotes.clear();
                for (const prev of dragState.initialSel) selectedNotes.add(prev);
            }

            const { starts } = computeBarStarts();
            bars.forEach((b, bIdx) => {
                const bStartQ = starts[bIdx];
                for (const n of getActiveList(b)) {
                    const nS = bStartQ + n.offset_q;
                    const nE = nS + n.dur_q;
                    if (nE >= qMin && nS <= qMax && n.midi >= mMin && n.midi <= mMax) selectedNotes.add(n);
                }
            });
            updateSelStatus();
            drawGrid();
        } else if (dragState.mode === "resize") {
            const b = bars[dragState.barIdx];
            const bLen = barLenQ(b);
            const localQ = q - dragState.barStartQ;
            const snappedEnd = Math.max(dragState.note.offset_q + gridQ, Math.min(bLen, Math.round(localQ / gridQ) * gridQ));
            dragState.note.dur_q = Math.max(gridQ, snappedEnd - dragState.note.offset_q);
            drawGrid();
        } else if (dragState.mode === "move_group") {
            const { totalQ } = computeBarStarts();
            const rawDeltaQ = Math.round((q - dragState.startQ) / gridQ) * gridQ;
            const deltaQ = Math.max(-dragState.minAbsQ, Math.min(totalQ - dragState.maxEndQ, rawDeltaQ));
            const rawDeltaMidi = midi - dragState.startMidi;
            const deltaMidi = Math.max(MIN_MIDI - dragState.minMidi, Math.min(MAX_MIDI - dragState.maxMidi, rawDeltaMidi));

            if (deltaMidi !== dragState.lastDeltaMidi) {
                dragState.lastDeltaMidi = deltaMidi;
                playTone(Math.max(MIN_MIDI, Math.min(MAX_MIDI, dragState.anchorOrigMidi + deltaMidi)), 0.08);
            }

            const movedSet = new Set(dragState.items.map((it) => it.note));
            for (const b of bars) {
                const kept = getActiveList(b).filter((n) => !movedSet.has(n));
                if (editVoice === "vocal") b.vocal_notes = kept;
                else b.ins_notes = kept;
            }
            for (const it of dragState.items) {
                const newAbsQ = Math.max(0, Math.min(totalQ - gridQ, it.origAbsQ + deltaQ));
                const { barIdx: dstIdx, barStartQ: dstStartQ } = findBarAtQ(newAbsQ);
                const dstBar = bars[dstIdx];
                const dstLen = barLenQ(dstBar);
                const localOff = Math.max(0, Math.min(dstLen - gridQ, newAbsQ - dstStartQ));
                it.note.offset_q = localOff;
                it.note.dur_q = Math.max(gridQ, Math.min(it.origDurQ, dstLen - localOff));
                it.note.midi = it.origMidi + deltaMidi;
                getActiveList(dstBar).push(it.note);
            }
            drawGrid();
        }
    };

    const finishDrag = () => {
        if (!dragState) return;
        const wasMode = dragState.mode;
        dragState = null;
        if (wasMode === "slice") sliceHoverX = null;
        if (wasMode !== "box") {
            for (const b of bars) {
                b.vocal_notes?.sort((a, c) => a.offset_q - c.offset_q);
                b.ins_notes?.sort((a, c) => a.offset_q - c.offset_q);
            }
        }
        updateHarmonyButtons();
        drawGrid();
    };

    gridCanvas.onmousemove = handleMouseMove;

    gridCanvas.onmousedown = (e) => {
        e.preventDefault();
        e.stopPropagation();

        const { x, y, q, midi } = getCanvasPos(e);
        const hit = hitTestNote(x, midi);

        if (toolMode === "slice" && e.button === 0) {
            if (hit) {
                const localCut = Math.round((q - hit.barStartQ) / gridQ) * gridQ;
                const oldEnd = hit.note.offset_q + hit.note.dur_q;
                if (localCut - hit.note.offset_q >= gridQ - 1e-6 && oldEnd - localCut >= gridQ - 1e-6) {
                    pushUndo();
                    if (splitNoteAtLocal(hit.barIdx, hit.note, localCut)) {
                        dragState = { mode: "slice", lastAbsQ: hit.barStartQ + localCut, pushedUndo: true };
                        sliceHoverX = (hit.barStartQ + localCut) * pxPerQ;
                        playTone(hit.note.midi, 0.07);
                        updateSelStatus(`✂ Sliced note at ${midiName(hit.note.midi)} — drag across other notes to slice them too`);
                        drawGrid();
                    }
                } else {
                    updateSelStatus("✂ Not enough room to slice here — cut at least one grid step from each edge");
                }
            }
            return;
        }

        if (e.button === 2 || toolMode === "erase") {
            if (hit) {
                if (selectedNotes.has(hit.note) && selectedNotes.size > 1) {
                    deleteSelectedNotes();
                } else {
                    pushUndo();
                    const list = getActiveList(bars[hit.barIdx]);
                    list.splice(hit.noteIdx, 1);
                    selectedNotes.delete(hit.note);
                    updateHarmonyButtons();
                    updateSelStatus();
                    drawGrid();
                }
            }
            return;
        }

        if (!hit && (toolMode === "select" || e.shiftKey)) {
            dragState = { mode: "box", startX: x, startY: y, curX: x, curY: y, additive: e.shiftKey, initialSel: new Set(selectedNotes) };
            if (!e.shiftKey) {
                selectedNotes.clear();
                updateSelStatus();
            }
            drawGrid();
            return;
        }

        if (hit) {
            if (e.shiftKey) {
                if (selectedNotes.has(hit.note)) selectedNotes.delete(hit.note);
                else selectedNotes.add(hit.note);
                updateSelStatus();
                drawGrid();
                return;
            }

            pushUndo();
            if (hit.nearEdge && !e.shiftKey && selectedNotes.size <= 1) {
                selectedNotes.clear();
                selectedNotes.add(hit.note);
                updateSelStatus();
                dragState = { mode: "resize", barIdx: hit.barIdx, barStartQ: hit.barStartQ, note: hit.note };
                drawGrid();
                return;
            }

            if (!selectedNotes.has(hit.note)) {
                selectedNotes.clear();
                selectedNotes.add(hit.note);
                updateSelStatus();
            }

            const { starts } = computeBarStarts();
            const items = [];
            let minAbsQ = Infinity, maxEndQ = -Infinity, minM = Infinity, maxM = -Infinity;

            bars.forEach((b, bIdx) => {
                const bS = starts[bIdx];
                for (const n of getActiveList(b)) {
                    if (selectedNotes.has(n)) {
                        const absQ = bS + n.offset_q;
                        items.push({ note: n, origAbsQ: absQ, origDurQ: n.dur_q, origMidi: n.midi });
                        minAbsQ = Math.min(minAbsQ, absQ);
                        maxEndQ = Math.max(maxEndQ, absQ + n.dur_q);
                        minM = Math.min(minM, n.midi);
                        maxM = Math.max(maxM, n.midi);
                    }
                }
            });

            playTone(hit.note.midi, 0.12);
            dragState = {
                mode: "move_group",
                items,
                startQ: q,
                startMidi: midi,
                anchorOrigMidi: hit.note.midi,
                lastDeltaMidi: 0,
                minAbsQ,
                maxEndQ,
                minMidi: minM,
                maxMidi: maxM,
            };
            drawGrid();
        } else {
            const { barIdx, barStartQ } = findBarAtQ(q);
            const b = bars[barIdx];
            const bLen = barLenQ(b);
            const localOff = Math.max(0, Math.min(bLen - gridQ, Math.floor((q - barStartQ) / gridQ) * gridQ));
            pushUndo();
            const newNote = { offset_q: localOff, dur_q: gridQ, midi };
            getActiveList(b).push(newNote);
            selectedNotes.clear();
            selectedNotes.add(newNote);
            updateSelStatus();
            playTone(midi, 0.14);
            dragState = { mode: "resize", barIdx, barStartQ, note: newNote };
            drawGrid();
        }
    };

    const footer = document.createElement("div");
    footer.className = "ss2-pr-footer";

    const leftFoot = document.createElement("div");
    leftFoot.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:10px;flex:1 1 280px;min-width:0;";
    if (hasCustomEdits && onRevert) {
        const revBtn = document.createElement("button");
        revBtn.className = "ss2-pr-btn danger";
        revBtn.textContent = "↺ Revert to Original Source";
        revBtn.onclick = () => {
            closeModal();
            onRevert();
        };
        leftFoot.appendChild(revBtn);
        revertBtnEl = revBtn;
    }

    const selStatusEl = document.createElement("span");
    selStatusEl.style.color = "#94a3b8";
    const updateSelStatus = (msg = null) => {
        if (msg) {
            selStatusEl.textContent = msg;
        } else if (selectedNotes.size > 0) {
            selStatusEl.textContent = `Selected: ${selectedNotes.size} note${selectedNotes.size > 1 ? "s" : ""} (Drag to move · Ctrl+C/X/V · Del to remove · Esc to clear)`;
        } else {
            selStatusEl.textContent = "Click any Bar's Chord badge to detect/pick chords · Shift+Drag or ⬚ Select Box to multi-select · Space = Play/Pause";
        }
        const noSel = selectedNotes.size === 0;
        delSelBtn.disabled = noSel;
        deselBtn.disabled = noSel;
        copySelBtn.disabled = noSel;
        cutSelBtn.disabled = noSel;
        const noClipboard = !(sharedClipboardNotes?.items?.length);
        pasteBtn.disabled = noClipboard;
        pastePlaceBtn.disabled = noClipboard;
    };
    leftFoot.appendChild(selStatusEl);
    footer.appendChild(leftFoot);

    const rightFoot = document.createElement("div");
    rightFoot.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-left:auto;";

    const managePresetsBtn = document.createElement("button");
    managePresetsBtn.className = "ss2-pr-btn";
    managePresetsBtn.textContent = "💾 Save / Backup Presets";
    managePresetsBtn.title = "Save this section's chords as a reusable preset, or export/import a .json backup file";
    managePresetsBtn.onclick = () => {
        const curChords = bars.map((b) => b.chords?.[0]?.symbol || "").filter(Boolean);
        openUserPresetsModal({
            currentChords: curChords,
            userPresets,
            onPresetsChanged: (updated) => {
                userPresets = updated || {};
                refreshPresetDropdown();
                if (onUserPresetsChanged) onUserPresetsChanged(userPresets);
            },
        });
    };
    rightFoot.appendChild(managePresetsBtn);

    // View group: Horizontal Zoom, Vertical Zoom, Grid, Reset View, Zoom Presets
    const viewGroup = mkGroup("View:", "ss2-pr-group-view", rightFoot);

    const hZoomLbl = document.createElement("span");
    hZoomLbl.className = "ss2-pr-zoom-lbl";
    hZoomLbl.textContent = "↔ H-Zoom";
    viewGroup.appendChild(hZoomLbl);
    const zoomInp = document.createElement("input");
    zoomInp.type = "range";
    zoomInp.className = "ss2-pr-zoom";
    zoomInp.min = "44";
    zoomInp.max = "128";
    zoomInp.value = String(pxPerQ);
    zoomInp.title = "Horizontal Zoom (time / bars)";
    viewGroup.appendChild(zoomInp);

    const vZoomLbl = document.createElement("span");
    vZoomLbl.className = "ss2-pr-zoom-lbl";
    vZoomLbl.textContent = "↕ V-Zoom";
    viewGroup.appendChild(vZoomLbl);
    const vertZoomInp = document.createElement("input");
    vertZoomInp.type = "range";
    vertZoomInp.className = "ss2-pr-zoom";
    vertZoomInp.min = "9";
    vertZoomInp.max = "28";
    vertZoomInp.step = "1";
    vertZoomInp.value = String(rowH);
    vertZoomInp.title = "Vertical Zoom (pitch row height)";
    viewGroup.appendChild(vertZoomInp);

    const gridSel = document.createElement("select");
    gridSel.className = "ss2-pr-sel";
    gridSel.title = "Grid snap size for drawing, moving, resizing and slicing";
    gridSel.innerHTML = `
        <option value="1">Grid: 1/4</option>
        <option value="0.5">Grid: 1/8</option>
        <option value="0.25" selected>Grid: 1/16</option>
        <option value="0.125">Grid: 1/32</option>
    `;
    gridSel.value = String(gridQ);
    gridSel.onchange = () => {
        gridQ = Number(gridSel.value);
        updateTransportUI();
        drawGrid();
    };
    viewGroup.appendChild(gridSel);

    const hMin = Number(zoomInp.min);
    const hMax = Number(zoomInp.max);
    const vMin = Number(vertZoomInp.min);
    const vMax = Number(vertZoomInp.max);

    const resetViewBtn = document.createElement("button");
    resetViewBtn.type = "button";
    resetViewBtn.className = "ss2-pr-btn";
    resetViewBtn.textContent = "🔄 Reset View";
    resetViewBtn.title = `Reset H-Zoom & V-Zoom to defaults (H-Zoom ${DEFAULT_PX_PER_Q}, V-Zoom ${DEFAULT_ROW_H} px/row)`;
    viewGroup.appendChild(resetViewBtn);

    const zoomPresetSel = document.createElement("select");
    zoomPresetSel.className = "ss2-pr-sel ss2-pr-zoom-preset";
    zoomPresetSel.title = "Common zoom presets: Fit to View, Default, or H-Zoom / V-Zoom from slider min to max in 20% steps";
    viewGroup.appendChild(zoomPresetSel);

    const zoomPresets = [];
    const addZoomPreset = (value, label) => {
        const o = document.createElement("option");
        o.value = value;
        o.textContent = label;
        zoomPresetSel.appendChild(o);
        zoomPresets.push({ value, label });
    };
    addZoomPreset("fit", "Fit to View");
    addZoomPreset(`${DEFAULT_PX_PER_Q},${DEFAULT_ROW_H}`, `Default (H ${DEFAULT_PX_PER_Q} · V ${DEFAULT_ROW_H})`);
    for (let i = 0; i <= 5; i++) {
        const pct = i * 20;
        const h = Math.round(hMin + (hMax - hMin) * pct / 100);
        const v = Math.round(vMin + (vMax - vMin) * pct / 100);
        const tag = pct === 0 ? " (Min)" : pct === 100 ? " (Max)" : "";
        addZoomPreset(`${h},${v}`, `${pct}%${tag} (H ${h} · V ${v})`);
    }
    const customZoomOpt = document.createElement("option");
    customZoomOpt.value = "custom";
    customZoomOpt.textContent = "Custom zoom";
    zoomPresetSel.appendChild(customZoomOpt);

    const syncZoomPreset = () => {
        const key = `${Math.round(pxPerQ)},${Math.round(rowH)}`;
        const match = zoomPresets.find((p) => p.value === key);
        zoomPresetSel.value = match ? match.value : "custom";
    };

    const applyZoom = (nextPxPerQ, nextRowH, { scrollLeft = null, centerRow = null, syncPreset = true } = {}) => {
        const oldRowH = rowH;
        const oldCenterRow = oldRowH > 0 ? (canvasScroll.scrollTop + canvasScroll.clientHeight / 2) / oldRowH : 0;
        pxPerQ = Math.max(hMin, Math.min(hMax, Math.round(Number(nextPxPerQ) || pxPerQ)));
        rowH = Math.max(vMin, Math.min(vMax, Math.round(Number(nextRowH) || rowH)));
        zoomInp.value = String(pxPerQ);
        vertZoomInp.value = String(rowH);
        resizeCanvases();
        rebuildRuler();
        drawKeys();
        if (scrollLeft != null) canvasScroll.scrollLeft = Math.max(0, scrollLeft);
        rulerScroll.scrollLeft = canvasScroll.scrollLeft;
        const targetCenterRow = centerRow != null ? centerRow : oldCenterRow;
        const maxScroll = Math.max(0, gridCanvas.height - canvasScroll.clientHeight);
        canvasScroll.scrollTop = Math.min(maxScroll, Math.max(0, targetCenterRow * rowH - canvasScroll.clientHeight / 2));
        keysScroll.scrollTop = canvasScroll.scrollTop;
        drawGrid();
        if (syncPreset) syncZoomPreset();
    };

    const fitZoomToView = () => {
        const { totalQ } = computeBarStarts();
        const availW = Math.max(1, canvasScroll.clientWidth - 2);
        const availH = Math.max(1, canvasScroll.clientHeight);
        const fitPxPerQ = totalQ > 0 ? Math.floor(availW / totalQ) : DEFAULT_PX_PER_Q;
        const fitRowH = Math.round(availH / NUM_ROWS);
        const allNotes = bars.flatMap((b) => [...(b.vocal_notes || []), ...(b.ins_notes || [])]);
        const avgMidi = allNotes.length
            ? Math.round(allNotes.reduce((sum, n) => sum + (Number(n.midi) || 0), 0) / allNotes.length)
            : 66;
        applyZoom(fitPxPerQ, fitRowH, { scrollLeft: 0, centerRow: MAX_MIDI - avgMidi, syncPreset: false });
        zoomPresetSel.value = "fit";
    };

    resetViewBtn.onclick = () => applyZoom(DEFAULT_PX_PER_Q, DEFAULT_ROW_H);

    zoomInp.oninput = () => applyZoom(Number(zoomInp.value), rowH);
    vertZoomInp.oninput = () => applyZoom(pxPerQ, Number(vertZoomInp.value));

    zoomPresetSel.onchange = () => {
        const val = zoomPresetSel.value;
        if (val === "fit") {
            fitZoomToView();
            return;
        }
        if (val === "custom") {
            syncZoomPreset();
            return;
        }
        const [h, v] = val.split(",").map(Number);
        if (Number.isFinite(h) && Number.isFinite(v)) applyZoom(h, v);
    };

    syncZoomPreset();

    const cancelBtn = document.createElement("button");
    cancelBtn.className = "ss2-pr-btn";
    cancelBtn.textContent = "Cancel";
    cancelBtn.onclick = () => closeModal();
    rightFoot.appendChild(cancelBtn);

    const saveBtn = document.createElement("button");
    saveBtn.className = "ss2-pr-btn primary";
    saveBtn.textContent = "✓ Apply to Clip";
    saveBtn.onclick = async () => {
        if (isDraft) {
            if (typeof onCreateClip !== "function") {
                updateSelStatus("⚠ Creating a new clip is unavailable in this context");
                return;
            }
            saveBtn.disabled = true;
            try {
                await onCreateClip(JSON.parse(JSON.stringify(bars)));
                closeModal();
            } catch (err) {
                console.warn("Create Clip failed:", err);
                saveBtn.disabled = false;
                updateSelStatus("⚠ Create Clip failed: " + (err?.message || err));
            }
            return;
        }
        closeModal();
        onSave(bars);
    };
    rightFoot.appendChild(saveBtn);

    const enterEmptyDraft = () => {
        const dirty = JSON.stringify(bars) !== baselineBarsJson;
        if (dirty) {
            const ok = confirm(isDraft
                ? "This draft has unsaved edits. Open a fresh empty draft and discard them?\n\nCopied notes stay on the clipboard."
                : "This roll has unsaved edits. Opening an empty draft will discard those unsaved changes.\n\nCopied notes stay on the clipboard. If you want to keep these edits, cancel this prompt and use ✓ Apply to Clip first.");
            if (!ok) return;
        }
        pushUndo();
        if (isPlaying || isPaused) stopPlayback();
        bars = bars.map((b) => ({
            meter_num: b.meter_num || 4,
            meter_den: b.meter_den || 4,
            key: b.key || activeKey || "C",
            bpm: b.bpm || bpm,
            chords: [],
            vocal_notes: [],
            ins_notes: [],
        }));
        selectedNotes.clear();
        sliceHoverX = null;
        isDraft = true;
        baselineBarsJson = JSON.stringify(bars);
        updateDraftUI();
        refreshTitle();
        resizeCanvases();
        rebuildRuler();
        updateTransportUI();
        updateHarmonyButtons();
        updateSelStatus("📄 Empty draft ready — draw notes or use 📌 Paste in Place, then click ＋ Create Clip to add it right after the source clip");
        drawGrid();
    };
    emptyRollBtn.onclick = enterEmptyDraft;

    updateDraftUI = () => {
        if (saveBtn) {
            saveBtn.textContent = isDraft ? "＋ Create Clip" : "✓ Apply to Clip";
            saveBtn.title = isDraft
                ? "Insert this draft as a new independent clip right after the source clip (timeline undo + preview refresh)"
                : "Save these edits to the current clip";
        }
        if (revertBtnEl) revertBtnEl.style.display = isDraft ? "none" : "";
        if (emptyRollBtn) {
            emptyRollBtn.title = isDraft
                ? "Reset this draft to empty bars (keeps the same bar layout, meters, key and tempo)"
                : "Open an empty draft with this clip's bar layout/meters/key/tempo (both voices & chords removed). ＋ Create Clip adds it after this clip.";
        }
    };

    footer.appendChild(rightFoot);
    modal.appendChild(footer);

    const handleKeyDown = (e) => {
        const target = e.target;
        const isEditable = target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable);

        // Home / End on the seek bar jumps to start / end explicitly.
        if (target === seekInp && (e.key === "Home" || e.key === "End")) {
            e.preventDefault();
            e.stopPropagation();
            const { totalQ } = computeBarStarts();
            if (e.key === "Home") {
                playheadQ = 0;
                if (isPlaying) scheduleFrom(0);
                else { updateTransportUI(); drawGrid(); }
            } else if (isPlaying) {
                scheduleFrom(Math.max(0, totalQ - 0.001));
            } else {
                playheadQ = totalQ;
                updateTransportUI();
                drawGrid();
            }
            return;
        }
        // Text fields / selects / range inputs keep their normal editing shortcuts.
        if (isEditable) return;
        if (document.querySelector(".ss2-cp-overlay") || document.querySelector(".cabc-overlay")) return;

        // Modal isolation: while this dialog is open its handled shortcuts must not also reach the ComfyUI graph.
        e.stopPropagation();

        const mod = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();
        if (mod && key === "a") {
            e.preventDefault();
            selectAllNotes();
        } else if (mod && key === "z") {
            e.preventDefault();
            if (e.shiftKey) doRedo();
            else doUndo();
        } else if (mod && key === "y") {
            e.preventDefault();
            doRedo();
        } else if (mod && key === "c") {
            e.preventDefault();
            copySelectedNotes();
        } else if (mod && key === "x") {
            e.preventDefault();
            cutSelectedNotes();
        } else if (mod && key === "v") {
            e.preventDefault();
            if (e.shiftKey) pasteInPlace();
            else pasteNotes();
        } else if (e.key === "Delete" || e.key === "Backspace") {
            if (selectedNotes.size > 0) {
                e.preventDefault();
                deleteSelectedNotes();
            }
        } else if (e.key === "Escape") {
            if (selectedNotes.size > 0) deselectAllNotes();
            else closeModal();
        } else if (e.key === " ") {
            e.preventDefault();
            if (!e.repeat) togglePlayPause();
        }
    };

    const handleWindowMove = (e) => {
        if (dragState) handleMouseMove(e);
    };

    const closeModal = () => {
        stopPlayback();
        window.removeEventListener("mousemove", handleWindowMove);
        window.removeEventListener("mouseup", finishDrag);
        window.removeEventListener("blur", finishDrag);
        window.removeEventListener("keydown", handleKeyDown, true);
        window.removeEventListener("pointerup", onWindowPointerUp);
        overlay.remove();
    };

    window.addEventListener("mousemove", handleWindowMove);
    window.addEventListener("mouseup", finishDrag);
    window.addEventListener("blur", finishDrag);
    window.addEventListener("keydown", handleKeyDown, true);

    document.body.appendChild(overlay);
    baselineBarsJson = JSON.stringify(bars);
    updateSelStatus();
    updateHistoryButtons();
    updateVoiceUI();
    updateDraftUI();
    updateHarmonyButtons();
    refreshCrossClipChoices();
    resizeCanvases();
    drawKeys();
    rebuildRuler();
    updateTransportUI();
    drawGrid();

    const allNotes = bars.flatMap((b) => [...(b.vocal_notes || []), ...(b.ins_notes || [])]);
    const avgMidi = allNotes.length
        ? Math.round(allNotes.reduce((a, n) => a + n.midi, 0) / allNotes.length)
        : 66;
    const targetRow = MAX_MIDI - avgMidi;
    canvasScroll.scrollTop = Math.max(0, targetRow * rowH - canvasScroll.clientHeight / 2);
    keysScroll.scrollTop = canvasScroll.scrollTop;
}