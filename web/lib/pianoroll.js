import { api } from "../../../scripts/api.js";
import { openChordPickerModal, openUserPresetsModal } from "./chord_picker.js";
import { buildPresetOptions } from "./synth.js";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const BLACK_PCS = new Set([1, 3, 6, 8, 10]);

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
            width: min(1240px, 96vw);
            height: min(830px, 92vh);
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
            gap: 6px;
            padding: 8px 12px;
            background: #1b202c;
            border-bottom: 1px solid #2d3446;
            font-size: 12px;
        }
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
            padding: 3px 6px;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            font-size: 10px;
        }
        .ss2-pr-chord-pill {
            display: inline-block;
            background: #272d3d;
            border: 1px solid #475569;
            color: #fbbf24;
            border-radius: 3px;
            padding: 1px 6px;
            font-weight: 700;
            cursor: pointer;
            font-size: 10px;
            align-self: flex-start;
        }
        .ss2-pr-chord-pill:hover { background: #374151; border-color: #fbbf24; }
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
            align-items: center;
            justify-content: space-between;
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
    onUserPresetsChanged,
    onSave,
    onRevert,
}) {
    injectPianoRollStyles();

    const MIN_MIDI = 36;
    const MAX_MIDI = 88;
    const ROW_H = 14;
    const NUM_ROWS = MAX_MIDI - MIN_MIDI + 1;

    let bars = JSON.parse(JSON.stringify(initialBars || []));
    let userPresets = { ...(initialUserPresets || {}) };
    const undoStack = [];
    const pushUndo = () => {
        undoStack.push(JSON.stringify(bars));
        if (undoStack.length > 30) undoStack.shift();
    };

    let bpm = initialBpm || 120;
    let activeKey = initialKey || (bars[0]?.key) || "C";
    let editVoice = "vocal";
    let gridQ = 0.25;
    let pxPerQ = 72;
    let toolMode = "draw";
    let hoveredBarIdx = 0;

    const selectedNotes = new Set();

    let audioCtx = null;
    const ensureAudio = () => {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return false;
        if (!audioCtx) audioCtx = new AudioCtx();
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
        g.gain.linearRampToValueAtTime(0.12, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g);
        g.connect(audioCtx.destination);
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
            g.gain.linearRampToValueAtTime(0.06, t + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
            osc.connect(g);
            g.connect(audioCtx.destination);
            osc.start(t);
            osc.stop(t + 0.58);
        });
    };

    let isPlaying = false;
    let playRaf = null;
    let playNodes = [];
    let playStartCtxT = 0;
    let playheadQ = -1;
    const mutes = { vocal: false, ins: false, chords: false };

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

    const stopPlayback = () => {
        isPlaying = false;
        if (playRaf) cancelAnimationFrame(playRaf);
        playRaf = null;
        for (const n of playNodes) {
            try { n.stop(); } catch (_) {}
            try { n.disconnect(); } catch (_) {}
        }
        playNodes = [];
        playheadQ = -1;
        drawGrid();
        playBtn.textContent = "▶ Play Section";
        playBtn.classList.remove("danger");
    };

    const startPlayback = () => {
        stopPlayback();
        if (!ensureAudio()) return;

        const { starts, totalQ } = computeBarStarts();
        if (totalQ <= 0) return;

        isPlaying = true;
        playBtn.textContent = "■ Stop";
        playBtn.classList.add("danger");
        const secPerQ = 60 / Math.max(20, bpm);
        playStartCtxT = audioCtx.currentTime + 0.05;

        const sched = (startS, durS, midi, type, peak) => {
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
            g.connect(audioCtx.destination);
            osc.start(playStartCtxT + startS);
            osc.stop(playStartCtxT + startS + durS + 0.02);
            playNodes.push(osc);
        };

        bars.forEach((b, bIdx) => {
            const bStartQ = starts[bIdx];
            const bLen = barLenQ(b);
            if (!mutes.vocal) {
                for (const n of (b.vocal_notes || [])) {
                    sched((bStartQ + n.offset_q) * secPerQ, Math.max(0.04, n.dur_q * secPerQ), n.midi, "triangle", 0.13);
                }
            }
            if (!mutes.ins) {
                for (const n of (b.ins_notes || [])) {
                    sched((bStartQ + n.offset_q) * secPerQ, Math.max(0.04, n.dur_q * secPerQ), n.midi, "sine", 0.10);
                }
            }
            if (!mutes.chords && b.chords?.length) {
                b.chords.forEach((ch, c_i) => {
                    const parsed = parseChordPcs(ch.symbol);
                    if (!parsed) return;
                    const nextOff = c_i + 1 < b.chords.length ? b.chords[c_i + 1].offset_q : bLen;
                    const durS = Math.max(0.05, (nextOff - ch.offset_q) * secPerQ);
                    const startS = (bStartQ + ch.offset_q) * secPerQ;
                    for (const iv of parsed.ivs) {
                        sched(startS, durS, 48 + ((parsed.root + iv) % 12), "sine", 0.03);
                    }
                });
            }
        });

        const tick = () => {
            if (!isPlaying) return;
            const elapsed = audioCtx.currentTime - playStartCtxT;
            playheadQ = elapsed / secPerQ;
            if (playheadQ >= totalQ) {
                stopPlayback();
                return;
            }
            drawGrid();
            playRaf = requestAnimationFrame(tick);
        };
        playRaf = requestAnimationFrame(tick);
    };

    const overlay = document.createElement("div");
    overlay.className = "ss2-pr-overlay";
    overlay.draggable = false;
    overlay.addEventListener("dragstart", (e) => e.preventDefault());

    const modal = document.createElement("div");
    modal.className = "ss2-pr-modal";
    modal.draggable = false;
    modal.addEventListener("dragstart", (e) => e.preventDefault());
    overlay.appendChild(modal);

    // Top Header
    const topBar = document.createElement("div");
    topBar.className = "ss2-pr-top";
    const titleEl = document.createElement("strong");
    titleEl.textContent = `🎹 Piano Roll — % ${clipLabel} (${bars.length} bars · Key: ${activeKey} · ♩=${bpm})`;
    topBar.appendChild(titleEl);

    const playBtn = document.createElement("button");
    playBtn.className = "ss2-pr-btn primary";
    playBtn.textContent = "▶ Play Section";
    playBtn.onclick = () => (isPlaying ? stopPlayback() : startPlayback());
    topBar.appendChild(playBtn);

    for (const [mKey, mLbl] of [["vocal", "V-Mute"], ["ins", "I-Mute"], ["chords", "C-Mute"]]) {
        const mb = document.createElement("button");
        mb.className = "ss2-pr-btn";
        mb.textContent = mLbl;
        mb.onclick = () => {
            mutes[mKey] = !mutes[mKey];
            mb.classList.toggle("danger", mutes[mKey]);
        };
        topBar.appendChild(mb);
    }

    const voiceSel = document.createElement("select");
    voiceSel.className = "ss2-pr-sel";
    voiceSel.innerHTML = `<option value="vocal">Edit: Vocal Melody (Pink)</option><option value="ins">Edit: Inst. Melody (Cyan)</option>`;
    voiceSel.value = editVoice;
    voiceSel.onchange = () => {
        editVoice = voiceSel.value;
        selectedNotes.clear();
        updateSelStatus();
        drawGrid();
    };
    topBar.appendChild(voiceSel);

    const gridSel = document.createElement("select");
    gridSel.className = "ss2-pr-sel";
    gridSel.innerHTML = `
        <option value="1">Grid: 1/4</option>
        <option value="0.5">Grid: 1/8</option>
        <option value="0.25" selected>Grid: 1/16</option>
        <option value="0.125">Grid: 1/32</option>
    `;
    gridSel.value = String(gridQ);
    gridSel.onchange = () => {
        gridQ = Number(gridSel.value);
        drawGrid();
    };
    topBar.appendChild(gridSel);

    const toolDrawBtn = document.createElement("button");
    toolDrawBtn.className = "ss2-pr-btn active";
    toolDrawBtn.textContent = "✏ Draw / Move";

    const toolSelectBtn = document.createElement("button");
    toolSelectBtn.className = "ss2-pr-btn";
    toolSelectBtn.textContent = "⬚ Select Box";

    const toolEraseBtn = document.createElement("button");
    toolEraseBtn.className = "ss2-pr-btn";
    toolEraseBtn.textContent = "🗑 Erase";

    const setTool = (mode) => {
        toolMode = mode;
        toolDrawBtn.classList.toggle("active", mode === "draw");
        toolSelectBtn.classList.toggle("active", mode === "select");
        toolEraseBtn.classList.toggle("active", mode === "erase");
    };
    toolDrawBtn.onclick = () => setTool("draw");
    toolSelectBtn.onclick = () => setTool("select");
    toolEraseBtn.onclick = () => setTool("erase");
    topBar.appendChild(toolDrawBtn);
    topBar.appendChild(toolSelectBtn);
    topBar.appendChild(toolEraseBtn);

    const selAllBtn = document.createElement("button");
    selAllBtn.className = "ss2-pr-btn";
    selAllBtn.textContent = "☑ Select All";

    const deselBtn = document.createElement("button");
    deselBtn.className = "ss2-pr-btn";
    deselBtn.textContent = "☐ Deselect All";

    const delSelBtn = document.createElement("button");
    delSelBtn.className = "ss2-pr-btn danger";
    delSelBtn.textContent = "✕ Del Sel";

    const selectAllNotes = () => {
        selectedNotes.clear();
        for (const b of bars) {
            for (const n of getActiveList(b)) selectedNotes.add(n);
        }
        updateSelStatus();
        drawGrid();
    };

    const deselectAllNotes = () => {
        selectedNotes.clear();
        updateSelStatus();
        drawGrid();
    };

    const deleteSelectedNotes = () => {
        if (selectedNotes.size === 0) return;
        pushUndo();
        for (const b of bars) {
            const list = getActiveList(b);
            const filtered = list.filter((n) => !selectedNotes.has(n));
            if (editVoice === "vocal") b.vocal_notes = filtered;
            else b.ins_notes = filtered;
        }
        selectedNotes.clear();
        updateSelStatus();
        drawGrid();
    };

    selAllBtn.onclick = selectAllNotes;
    deselBtn.onclick = deselectAllNotes;
    delSelBtn.onclick = deleteSelectedNotes;
    topBar.appendChild(selAllBtn);
    topBar.appendChild(deselBtn);
    topBar.appendChild(delSelBtn);

    const undoBtn = document.createElement("button");
    undoBtn.className = "ss2-pr-btn";
    undoBtn.textContent = "↩ Undo";
    undoBtn.onclick = () => {
        if (undoStack.length > 0) {
            bars = JSON.parse(undoStack.pop());
            selectedNotes.clear();
            updateSelStatus();
            rebuildRuler();
            drawGrid();
        }
    };
    topBar.appendChild(undoBtn);

    const zoomInp = document.createElement("input");
    zoomInp.type = "range";
    zoomInp.min = "44";
    zoomInp.max = "128";
    zoomInp.value = String(pxPerQ);
    zoomInp.style.width = "64px";
    zoomInp.title = "Horizontal Zoom";
    zoomInp.oninput = () => {
        pxPerQ = Number(zoomInp.value);
        resizeCanvases();
        rebuildRuler();
        drawGrid();
    };
    topBar.appendChild(zoomInp);
    modal.appendChild(topBar);

    // Harmony & Chord-Preset Bar
    const harmBar = document.createElement("div");
    harmBar.className = "ss2-pr-harmony";
    const harmLbl = document.createElement("span");
    harmLbl.textContent = "🎸 Chords & Snap:";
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
                    selectedNotes.clear();
                    updateSelStatus();
                    rebuildRuler();
                    drawGrid();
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
    harmBar.appendChild(managePresetsBtn);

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
    keysCanvas.height = NUM_ROWS * ROW_H;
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
            const y = r * ROW_H;
            const pc = m % 12;
            const isBlack = BLACK_PCS.has(pc);
            const inScale = scaleSet.has(pc);
            ctx.fillStyle = isBlack ? "#1e222e" : (inScale ? "#e2e8f0" : "#cbd5e1");
            ctx.fillRect(0, y, 62, ROW_H - 1);
            if (!isBlack && inScale) {
                ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
                ctx.fillRect(0, y, 6, ROW_H - 1);
            }
            ctx.fillStyle = isBlack ? "#94a3b8" : "#1e293b";
            ctx.font = pc === 0 ? "bold 10px sans-serif" : "9px sans-serif";
            ctx.fillText(midiName(m), 10, y + ROW_H - 3);
        }
    };

    const resizeCanvases = () => {
        const { totalQ } = computeBarStarts();
        gridCanvas.width = Math.max(400, Math.ceil(totalQ * pxPerQ));
        gridCanvas.height = NUM_ROWS * ROW_H;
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

            const bTitle = document.createElement("span");
            bTitle.style.color = "#94a3b8";
            bTitle.textContent = `Bar ${bIdx + 1}`;
            bEl.appendChild(bTitle);

            const chordSym = b.chords?.[0]?.symbol || "-";
            const chPill = document.createElement("span");
            chPill.className = "ss2-pr-chord-pill";
            chPill.textContent = chordSym === "-" ? "+ Chord" : chordSym;
            chPill.title = "Click to detect chord from bar notes or pick visually";
            chPill.onclick = () => {
                openChordPickerModal({
                    barIndex: bIdx,
                    barData: b,
                    activeKey,
                    currentChord: chordSym,
                    onPlayChord: playChordPreview,
                    onPick: (picked) => {
                        pushUndo();
                        b.chords = picked ? [{ offset_q: 0, symbol: picked }] : [];
                        rebuildRuler();
                        drawGrid();
                    },
                });
            };
            bEl.appendChild(chPill);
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
        const hoveredChordSym = bars[hoveredBarIdx]?.chords?.[0]?.symbol;
        const chordInfo = parseChordPcs(hoveredChordSym);

        for (let m = MAX_MIDI; m >= MIN_MIDI; m--) {
            const r = MAX_MIDI - m;
            const y = r * ROW_H;
            const pc = m % 12;
            const isBlack = BLACK_PCS.has(pc);
            const inScale = scaleSet.has(pc);
            const inChord = chordInfo?.pcs.has(pc);

            let bg = isBlack ? "#0c0f15" : "#121620";
            if (inScale) bg = isBlack ? "#111622" : "#171d2b";
            if (inChord) bg = "#1e2420";
            ctx.fillStyle = bg;
            ctx.fillRect(0, y, w, ROW_H);

            ctx.strokeStyle = pc === 0 ? "#2c3548" : "#191f2e";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, y + ROW_H - 0.5);
            ctx.lineTo(w, y + ROW_H - 0.5);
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
                    const y = (MAX_MIDI - n.midi) * ROW_H + 1;
                    const nh = ROW_H - 2;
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
            drawVoice("vocal", "#ec4899", "#fbcfe8", true);
        } else {
            drawVoice("vocal", "rgba(236, 72, 153, 0.25)", "", false);
            drawVoice("ins", "#0ea5e9", "#bae6fd", true);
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

        if (playheadQ >= 0) {
            const px = Math.round(playheadQ * pxPerQ) + 0.5;
            ctx.strokeStyle = "#facc15";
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
        const midi = MAX_MIDI - Math.floor(y / ROW_H);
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

    gridCanvas.oncontextmenu = (e) => e.preventDefault();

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
            else if (hit) gridCanvas.style.cursor = hit.nearEdge ? "ew-resize" : "grab";
            else gridCanvas.style.cursor = toolMode === "select" ? "cell" : "crosshair";
            return;
        }

        if (dragState.mode === "box") {
            dragState.curX = x;
            dragState.curY = y;
            const qMin = Math.min(dragState.startX, x) / pxPerQ;
            const qMax = Math.max(dragState.startX, x) / pxPerQ;
            const mMax = MAX_MIDI - Math.floor(Math.min(dragState.startY, y) / ROW_H);
            const mMin = MAX_MIDI - Math.floor(Math.max(dragState.startY, y) / ROW_H);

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
        if (wasMode !== "box") {
            for (const b of bars) {
                b.vocal_notes?.sort((a, c) => a.offset_q - c.offset_q);
                b.ins_notes?.sort((a, c) => a.offset_q - c.offset_q);
            }
        }
        drawGrid();
    };

    gridCanvas.onmousemove = handleMouseMove;

    gridCanvas.onmousedown = (e) => {
        e.preventDefault();
        e.stopPropagation();

        const { x, y, q, midi } = getCanvasPos(e);
        const hit = hitTestNote(x, midi);

        if (e.button === 2 || toolMode === "erase") {
            if (hit) {
                pushUndo();
                if (selectedNotes.has(hit.note) && selectedNotes.size > 1) {
                    deleteSelectedNotes();
                } else {
                    const list = getActiveList(bars[hit.barIdx]);
                    list.splice(hit.noteIdx, 1);
                    selectedNotes.delete(hit.note);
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
    leftFoot.style.cssText = "display:flex;align-items:center;gap:10px;";
    if (hasCustomEdits && onRevert) {
        const revBtn = document.createElement("button");
        revBtn.className = "ss2-pr-btn danger";
        revBtn.textContent = "↺ Revert to Original Source";
        revBtn.onclick = () => {
            closeModal();
            onRevert();
        };
        leftFoot.appendChild(revBtn);
    }

    const selStatusEl = document.createElement("span");
    selStatusEl.style.color = "#94a3b8";
    const updateSelStatus = () => {
        selStatusEl.textContent = selectedNotes.size > 0
            ? `Selected: ${selectedNotes.size} note${selectedNotes.size > 1 ? "s" : ""} (Drag to move · Del to remove · Esc to clear)`
            : "Click any Bar's Chord badge to detect/pick chords · Shift+Drag or ⬚ Select Box to multi-select";
        delSelBtn.disabled = selectedNotes.size === 0;
        deselBtn.disabled = selectedNotes.size === 0;
    };
    leftFoot.appendChild(selStatusEl);
    footer.appendChild(leftFoot);

    const rightFoot = document.createElement("div");
    rightFoot.style.cssText = "display:flex;gap:8px;";

    const cancelBtn = document.createElement("button");
    cancelBtn.className = "ss2-pr-btn";
    cancelBtn.textContent = "Cancel";
    cancelBtn.onclick = () => closeModal();
    rightFoot.appendChild(cancelBtn);

    const saveBtn = document.createElement("button");
    saveBtn.className = "ss2-pr-btn primary";
    saveBtn.textContent = "✓ Apply to Clip";
    saveBtn.onclick = () => {
        closeModal();
        onSave(bars);
    };
    rightFoot.appendChild(saveBtn);

    footer.appendChild(rightFoot);
    modal.appendChild(footer);

    const handleKeyDown = (e) => {
        if (document.querySelector(".ss2-cp-overlay")) return;
        if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
            e.preventDefault();
            selectAllNotes();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
            e.preventDefault();
            undoBtn.click();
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
            if (isPlaying) stopPlayback();
            else startPlayback();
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
        window.removeEventListener("keydown", handleKeyDown);
        overlay.remove();
    };

    window.addEventListener("mousemove", handleWindowMove);
    window.addEventListener("mouseup", finishDrag);
    window.addEventListener("blur", finishDrag);
    window.addEventListener("keydown", handleKeyDown);

    document.body.appendChild(overlay);
    updateSelStatus();
    resizeCanvases();
    drawKeys();
    rebuildRuler();
    drawGrid();

    const allNotes = bars.flatMap((b) => [...(b.vocal_notes || []), ...(b.ins_notes || [])]);
    const avgMidi = allNotes.length
        ? Math.round(allNotes.reduce((a, n) => a + n.midi, 0) / allNotes.length)
        : 66;
    const targetRow = MAX_MIDI - avgMidi;
    canvasScroll.scrollTop = Math.max(0, targetRow * ROW_H - canvasScroll.clientHeight / 2);
    keysScroll.scrollTop = canvasScroll.scrollTop;
}