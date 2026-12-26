import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import {
    renderCacheDrawer,
    renderDawAbcDrawer,
    renderInstLyricsDrawer,
    renderManualPasteDrawer,
    renderStemAbcDrawer,
} from "./lib/params_panel.js";
import { openPianoRollModal } from "./lib/pianoroll.js";
import { showAbcMismatchDialog } from "./lib/clip_abc_dialog.js";
import { listWholeAbcSources } from "./lib/clip_abc.js";
import {
    COLLAPSIBLE_SECTION_IDS,
    DEFAULT_SECTION_ORDER,
    buildSection,
    defaultLayout,
    normalizeLayout,
} from "./lib/sections.js";
import { injectStylesOnce } from "./lib/styles.js";
import { MiniABCSynth, SECTION_COLORS, SECTION_LABELS } from "./lib/synth.js";
import {
    expandLyricLabelsToCount,
    normalizeSectionName,
    orderItemsIntroToOutro,
    orderLabelsIntroToOutro,
    randomBarMeta,
    randomInt,
    randomizeBarsContents,
    randomSectionTitle,
    shuffleVoiceOrChordEvents,
    shuffledDifferent,
    sortClipsByBars,
    sortClipsByMainOrder,
    sortLabelsByMainOrder,
} from "./lib/timeline_order.js";

const SEED_CONTROL_OPTIONS = ["fixed", "increment", "decrement", "randomize"];
const CACHE_MODES = ["ram_and_disk", "ram_only", "disk_only"];
const PARSE_COMBOS = ["all", "ins+chords", "ins+vocal", "chords+vocal", "ins", "chords", "vocal"];
const NOTE_MERGE_MODES = ["off", "vocal_to_ins_takeover", "vocal_to_ins_fill", "ins_to_vocal_takeover", "ins_to_vocal_fill"];
const NOTE_MERGE_MODE_ALIASES = {
    none: "off",
    vocal_to_ins: "vocal_to_ins_takeover",
    inst_takeover: "vocal_to_ins_takeover",
    inst_fill_rests: "vocal_to_ins_fill",
    ins_to_vocal: "ins_to_vocal_takeover",
    vocal_takeover: "ins_to_vocal_takeover",
    vocal_fill_rests: "ins_to_vocal_fill",
};
const PARSE_COMBO_ALIASES = {
    standard: "all", both: "all", full: "all",
    instrumental: "ins", instrumental_only: "ins", inst: "ins", ins_only: "ins",
    chords_only: "chords", chord: "chords", chords: "chords",
    vocal_only: "vocal", vocals: "vocal",
    ins_chords: "ins+chords", inschords: "ins+chords", instrumental_chords: "ins+chords",
    ins_vocal: "ins+vocal", instrumental_vocal: "ins+vocal",
    chords_vocal: "chords+vocal", vocal_chords: "chords+vocal",
};

function normalizeCacheMode(v) {
    return CACHE_MODES.includes(v) ? v : "ram_only";
}

function normalizeParseCombo(v, legacyHeader = null) {
    const raw = String(v ?? "").trim().toLowerCase();
    if (PARSE_COMBOS.includes(raw)) return raw;
    if (PARSE_COMBO_ALIASES[raw]) return PARSE_COMBO_ALIASES[raw];
    const compact = raw.replace(/\s+/g, "").replace(/[_\-]+/g, "+");
    if (PARSE_COMBOS.includes(compact)) return compact;
    if (PARSE_COMBO_ALIASES[compact]) return PARSE_COMBO_ALIASES[compact];
    if (legacyHeader && typeof legacyHeader === "object") {
        if (legacyHeader.inst_lock) return "ins";
        if (legacyHeader.vocal_lock) return "vocal";
    }
    return "all";
}

function normalizeNoteMergeMode(v) {
    const raw = String(v ?? "").trim().toLowerCase();
    if (NOTE_MERGE_MODES.includes(raw)) return raw;
    if (NOTE_MERGE_MODE_ALIASES[raw]) return NOTE_MERGE_MODE_ALIASES[raw];
    const compact = raw.replace(/\s+/g, "_").replace(/-/g, "_");
    if (NOTE_MERGE_MODES.includes(compact)) return compact;
    if (NOTE_MERGE_MODE_ALIASES[compact]) return NOTE_MERGE_MODE_ALIASES[compact];
    return "off";
}

function normalizeNoteMergeChords(v) {
    const raw = String(v ?? "").trim().toLowerCase();
    return ["remove", "removed", "no", "false", "off", "none", "without"].includes(raw) ? "remove" : "keep";
}

function normalizeNoteMergeHeaderFields(header) {
    if (!header || typeof header !== "object") return;
    header.note_merge_mode = normalizeNoteMergeMode(header.note_merge_mode);
    header.note_merge_chords = normalizeNoteMergeChords(header.note_merge_chords);
}

function migrateLegacyHeaderFields(header, rawIncomingHeader = null) {
    if (!header || typeof header !== "object") return;
    const incoming = (rawIncomingHeader && typeof rawIncomingHeader === "object") ? rawIncomingHeader : null;
    const hasIncomingCombo = Boolean(incoming)
        && Object.prototype.hasOwnProperty.call(incoming, "parse_combo")
        && String(incoming.parse_combo ?? "").trim() !== "";
    if (hasIncomingCombo) {
        header.parse_combo = normalizeParseCombo(incoming.parse_combo);
    } else if (incoming && Object.keys(incoming).length > 0) {
        // Legacy saved state/preset with no parse_combo: migrate old lock flags.
        if (incoming.inst_lock) header.parse_combo = "ins";
        else if (incoming.vocal_lock) header.parse_combo = "vocal";
        else header.parse_combo = "all";
    } else {
        header.parse_combo = normalizeParseCombo(header.parse_combo);
    }
    for (const k of ["inst_lock", "vocal_lock", "instrumental_abc_chords", "vocal_abc_chords"]) {
        delete header[k];
    }
}

function randomSeedValue(maxSeed = 0xFFFFFFFFFFFFFFFF) {
    // Match ComfyUI's seed randomize range (capped at 2^50 for safe JS integers)
    const cap = Math.max(1, Math.min(Number(maxSeed) || 0x4000000000000, 0x4000000000000));
    return Math.floor(Math.random() * cap);
}

function defaultState() {
    return {
        seed_after_generate: "randomize",
        cache_mode: "ram_only",
        header: {
            tune_index: 1,
            title: "",
            bpm_mode: "keep",
            bpm: 120,
            bpm_mult: 1.0,
            meter: "keep",
            unit_length: "auto",
            key: "keep",
            transpose_semitones: 0,
            global_remix_pct: 0,
            remix_mode: "Balanced (Theory + Bucket)",
            length_mode: "Natural DAW Timeline (Off)",
            custom_duration_mode: "keep",
            custom_duration_value: "auto",
            custom_duration_mult: 1.0,
            voice_mode: "both",
            parse_combo: "all",
            note_merge_mode: "off",
            note_merge_chords: "keep",
            neutralize_vocal_labels: false,
            explicit_z_rests_in_vocal: false,
            ending_style: "none",
            ending_picker: "flourish",
            conform_append_keys: true,
            auto_append_connected: true,
            auto_reset_on_new_input: true,
            auto_extend_remix_pct: 20,
            preview_instrument: "piano",
        },
        layout: defaultLayout(),
        sources_sig: "",
        audio_hashes: {},
        timeline: [],
        timeline_cleared: false,
        manual_abc_inputs: {},
        lyrics_input_active: false,
        lyrics_input_sections: [],
        randomize_rules: "structured",
    };
}

function enableAutoSelect(inp) {
    const sel = () => { try { inp.select(); } catch (_) {} };
    inp.addEventListener("focus", () => setTimeout(sel, 0));
    inp.addEventListener("dblclick", (e) => { e.stopPropagation(); sel(); });
}

function sanitizeNodeInputs(node) {
    if (!Array.isArray(node.inputs)) return;
    for (let i = node.inputs.length - 1; i >= 0; i--) {
        const inp = node.inputs[i];
        if (!inp || !inp.name || inp.name === "editor_state_json" || inp.name === "connected_outputs_key" || inp.name === "unique_id") {
            node.removeInput(i);
            continue;
        }
        if ((inp.name === "abc_main" || /^abc_append_[1-9]$/.test(inp.name)) && inp.link == null) {
            node.removeInput(i);
            continue;
        }
        if (
            (inp.name === "audio_abc_main" || /^audio_abc_append_[1-9]$/.test(inp.name)) &&
            inp.link == null &&
            inp.type === "STRING"
        ) {
            inp.type = "AUDIO";
        }
    }
}

function syncDynamicAppendInputs(node) {
    if (node._ss2SyncingInputs) return;
    node._ss2SyncingInputs = true;
    try {
        sanitizeNodeInputs(node);
        if (!Array.isArray(node.inputs)) return;

        let highestConnected = 0;
        for (let k = 1; k <= 9; k++) {
            const slot = node.inputs.find((x) => x.name === `audio_abc_append_${k}`);
            if (slot && slot.link != null) highestConnected = k;
        }
        const desiredCount = Math.max(1, Math.min(9, highestConnected + 1));

        for (let k = 9; k > desiredCount; k--) {
            const idx = node.inputs.findIndex((x) => x.name === `audio_abc_append_${k}`);
            if (idx !== -1 && node.inputs[idx].link == null) node.removeInput(idx);
        }
        for (let k = 1; k <= desiredCount; k++) {
            const name = `audio_abc_append_${k}`;
            if (!node.inputs.some((x) => x.name === name)) node.addInput(name, "AUDIO");
        }
        app.graph?.setDirtyCanvas(true, true);
    } finally {
        node._ss2SyncingInputs = false;
    }
}

app.registerExtension({
    name: "MusicModelABCRem.Editor",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "MusicModel-ABC-REM") return;
        injectStylesOnce();

        const origCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const res = origCreated ? origCreated.apply(this, arguments) : undefined;
            const node = this;
            sanitizeNodeInputs(node);

            const stateWidget = node.widgets?.find((w) => w.name === "editor_state_json");
            if (stateWidget) {
                stateWidget.hidden = true;
                stateWidget.computeSize = () => [0, -4];
            }

            // Seed + "control after generate" widgets moved into the custom UI.
            const seedW = node.widgets?.find((w) => w.name === "seed");
            const isSeedControlWidget = (w) => Boolean(
                w && w !== seedW && typeof w.name === "string"
                && (w.name === "control_after_generate" || w.name.endsWith("control_after_generate") || w.name.toLowerCase().includes("control_after_generate"))
            );
            let seedControlW = seedW?.linkedWidgets?.find(isSeedControlWidget)
                || node.widgets?.find(isSeedControlWidget);
            const refreshSeedControlWidgetRef = () => {
                let found = Array.isArray(seedW?.linkedWidgets) ? seedW.linkedWidgets.find(isSeedControlWidget) : null;
                if (!found && Array.isArray(node.widgets)) found = node.widgets.find(isSeedControlWidget);
                if (found) seedControlW = found;
                if (seedControlW) {
                    seedControlW.hidden = true;
                    seedControlW.computeSize = () => [0, -4];
                }
                return seedControlW;
            };
            if (seedW) {
                seedW.hidden = true;
                seedW.computeSize = () => [0, -4];
            }
            refreshSeedControlWidgetRef();
            let committedSeedValue = Number(seedW?.value ?? 42);
            if (!Number.isFinite(committedSeedValue)) committedSeedValue = 42;

            // Hidden widget mirroring which output slots are linked so ComfyUI's
            // cache re-runs the node when output connections change (backend also
            // inspects the prompt graph to only compute the requested outputs).
            const outputsKeyW = node.widgets?.find((w) => w.name === "connected_outputs_key");
            if (outputsKeyW) {
                outputsKeyW.hidden = true;
                outputsKeyW.computeSize = () => [0, -4];
            }
            const OUTPUT_SLOT_NAMES = ["abc", "duration", "duration_int", "inst_lyrics", "instrumental_abc", "chords_abc", "vocal_abc", "abc_passthrough", "plan"];
            const isOutputSlotLinked = (slot) => {
                if (!slot) return false;
                if (Array.isArray(slot.links)) return slot.links.length > 0;
                if (Array.isArray(slot.link)) return slot.link.length > 0;
                return slot.link !== null && slot.link !== undefined;
            };
            const syncConnectedOutputsKey = () => {
                if (!outputsKeyW) return;
                const names = [];
                (node.outputs || []).forEach((slot, idx) => {
                    if (isOutputSlotLinked(slot)) {
                        const nm = slot?.name || OUTPUT_SLOT_NAMES[idx] || `out_${idx}`;
                        names.push(nm);
                    }
                });
                const key = names.join(",");
                if (outputsKeyW.value !== key) {
                    outputsKeyW.value = key;
                    if (typeof outputsKeyW.callback === "function") outputsKeyW.callback(key);
                }
            };

            let state = defaultState();
            const loadStateFromWidget = () => {
                let rawIncomingHeader = null;
                try {
                    if (stateWidget?.value) {
                        const parsed = JSON.parse(stateWidget.value);
                        if (parsed && typeof parsed === "object") {
                            rawIncomingHeader = (parsed.header && typeof parsed.header === "object") ? parsed.header : {};
                            state = {
                                ...defaultState(),
                                ...parsed,
                                header: { ...defaultState().header, ...rawIncomingHeader },
                                layout: normalizeLayout(parsed.layout),
                                audio_hashes: (parsed.audio_hashes && typeof parsed.audio_hashes === "object") ? parsed.audio_hashes : {},
                            };
                        }
                    }
                } catch (_) {}
                if (!SEED_CONTROL_OPTIONS.includes(state.seed_after_generate)) {
                    state.seed_after_generate = "randomize";
                }
                state.cache_mode = normalizeCacheMode(state.cache_mode);
                if (!["structured", "wild"].includes(String(state.randomize_rules || ""))) {
                    state.randomize_rules = "structured";
                }
                if (typeof state.lyrics_input_active !== "boolean") state.lyrics_input_active = false;
                if (!Array.isArray(state.lyrics_input_sections)) state.lyrics_input_sections = [];
                else state.lyrics_input_sections = state.lyrics_input_sections
                    .map((x) => String(x ?? "").trim())
                    .filter(Boolean);
                migrateLegacyHeaderFields(state.header, rawIncomingHeader);
                normalizeNoteMergeHeaderFields(state.header);
            };
            loadStateFromWidget();

            let cachedPayload = null;
            let cachedAbcInputs = state.manual_abc_inputs || {};
            let wiredAbcInputs = {};
            let cachedAudioHashes = state.audio_hashes || {};
            let cacheEntryCount = 0;
            let userPresets = {};
            let dawPresetPick = "none";
            let dawCustomChords = "";
            let openSplitClipId = null;
            let showPasteDrawer = false;
            let showDawAbcDrawer = false;
            let showCacheDrawer = false;
            let showLyricsDrawer = false;
            let showInstAbcDrawer = false;
            let showChordsAbcDrawer = false;
            let showVocalAbcDrawer = false;
            let manualAbcDrafts = {};
            let displayAbcStatus = {};
            let activePlayIdx = -1;
            let dawSeekSec = 0;
            let lastSectionsScroll = 0;
            let lastFocusTarget = null;
            let isExpandedFit = false;
            let savedPreFitSize = null;
            let settingsFlash = null;
            let selOrderCounter = state.timeline.reduce((mx, c) => Math.max(mx, Number(c.sel_order || 0)), 0);
            const undoStack = [];
            const redoStack = [];
            const synth = new MiniABCSynth();
            synth.setInstrument(state.header?.preview_instrument || "piano");

            const syncWidget = () => {
                if (!stateWidget) return;
                const serialized = JSON.stringify(state);
                stateWidget.value = serialized;
                if (typeof stateWidget.callback === "function") stateWidget.callback(serialized);
                syncSeedControlWidget();
            };

            const getWidgetVal = (name, fallback) => {
                const w = node.widgets?.find((x) => x.name === name);
                return w ? w.value : fallback;
            };

            const getGlobalRemixPct = () => {
                const n = Math.round(Number(state.header?.global_remix_pct ?? 0));
                return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
            };

            const getSeedValue = () => {
                const n = Number(seedW?.value);
                return Number.isFinite(n) ? n : 42;
            };

            const getSeedControlMode = () => {
                const v = String(state.seed_after_generate || "randomize");
                return SEED_CONTROL_OPTIONS.includes(v) ? v : "randomize";
            };

            const syncSeedControlWidget = () => {
                const ctrl = refreshSeedControlWidgetRef();
                if (!ctrl) return;
                const desired = SEED_CONTROL_OPTIONS.includes(state.seed_after_generate)
                    ? state.seed_after_generate
                    : "randomize";
                if (ctrl.value !== desired) ctrl.value = desired;
            };
            syncSeedControlWidget();

            const setSeedValue = (rawValue) => {
                if (!seedW) return false;
                const txt = String(rawValue ?? "").trim();
                if (!txt) return false;
                const num = Number(txt);
                const maxSeed = Number(seedW.options?.max ?? 0xFFFFFFFFFFFFFFFF);
                if (!Number.isFinite(num) || num < 0 || num > maxSeed) return false;
                const n = Math.trunc(num);
                committedSeedValue = n;
                seedW.value = n;
                if (typeof seedW.callback === "function") seedW.callback(n);
                const inp = root.querySelector(".ss2-seed-input");
                if (inp) inp.value = String(n);
                return true;
            };

            const setSeedControlMode = (mode) => {
                if (!SEED_CONTROL_OPTIONS.includes(mode)) return;
                state.seed_after_generate = mode;
                const ctrl = refreshSeedControlWidgetRef();
                if (ctrl) {
                    ctrl.value = mode;
                    if (typeof ctrl.callback === "function") ctrl.callback(mode);
                }
                syncWidget();
                render();
            };

            const randomizeSeed = () => {
                const maxSeed = Number(seedW?.options?.max ?? 0xFFFFFFFFFFFFFFFF);
                setSeedValue(randomSeedValue(maxSeed));
            };

            const buildRequestBody = () => ({
                abc_inputs: cachedAbcInputs,
                audio_hashes: cachedAudioHashes,
                editor_state: state,
                seed: Number(getWidgetVal("seed", 42)),
                global_remix_pct: getGlobalRemixPct(),
                remix_mode: String(state.header?.remix_mode || "Balanced (Theory + Bucket)"),
                abc_input_transcription_mode: String(getWidgetVal("abc_input_transcription_mode", "melody")),
                length_mode: String(state.header?.length_mode || "Natural DAW Timeline (Off)"),
            });

            const fetchUserPresets = async () => {
                try {
                    const resp = await api.fetchApi("/sheetsage2_abc_editor/chord_presets");
                    if (resp.ok) { userPresets = (await resp.json()).user_presets || {}; render(); }
                } catch (_) {}
            };
            fetchUserPresets();

            const fetchCacheStatus = async () => {
                try {
                    const mode = normalizeCacheMode(state.cache_mode);
                    const resp = await api.fetchApi(`/sheetsage2_abc_editor/cache_status?mode=${encodeURIComponent(mode)}`);
                    if (resp.ok) {
                        cacheEntryCount = Number((await resp.json()).count || 0);
                        render();
                    }
                } catch (_) {}
            };
            fetchCacheStatus();

            const setCacheMode = (mode) => {
                const m = normalizeCacheMode(mode);
                if (state.cache_mode === m) return;
                state.cache_mode = m;
                syncWidget();
                fetchCacheStatus();
                render();
            };

            const clearAbcCache = async () => {
                if (!confirm("Clear all cached SheetSage2 audio→ABC transcriptions from RAM and Disk?\n\nConnected AUDIO inputs will be re-transcribed the next time you queue.")) return;
                try {
                    const resp = await api.fetchApi("/sheetsage2_abc_editor/clear_cache", { method: "POST" });
                    if (resp.ok) {
                        cacheEntryCount = 0;
                        if (cachedPayload?.stats) {
                            cachedPayload.stats.cache_count = 0;
                            if (cachedPayload.stats.transcription_cache) {
                                cachedPayload.stats.transcription_cache.total_cached = 0;
                                cachedPayload.stats.transcription_cache.hits = 0;
                                cachedPayload.stats.transcription_cache.transcribed = 0;
                            }
                        }
                        render();
                    }
                } catch (err) {
                    console.warn("Clear ABC cache failed:", err);
                }
            };

            const snapshotState = () => ({
                timeline: JSON.parse(JSON.stringify(state.timeline)),
                header: JSON.parse(JSON.stringify(state.header)),
                sources_sig: state.sources_sig || "",
                timeline_cleared: Boolean(state.timeline_cleared),
                audio_hashes: JSON.parse(JSON.stringify(state.audio_hashes || {})),
                manual_abc_inputs: JSON.parse(JSON.stringify(state.manual_abc_inputs || {})),
                cachedAbcInputs: JSON.parse(JSON.stringify(cachedAbcInputs || {})),
            });

            const pushUndo = () => {
                undoStack.push(snapshotState());
                if (undoStack.length > 40) undoStack.shift();
                redoStack.length = 0;
            };

            const restoreSnapshot = (snap) => {
                state.timeline = snap.timeline;
                state.header = snap.header;
                state.sources_sig = snap.sources_sig;
                state.timeline_cleared = Boolean(snap.timeline_cleared);
                state.audio_hashes = snap.audio_hashes || {};
                cachedAudioHashes = state.audio_hashes;
                state.manual_abc_inputs = snap.manual_abc_inputs || {};
                cachedAbcInputs = snap.cachedAbcInputs || {};
                openSplitClipId = null;
                runLivePreview();
            };

            const performUndo = () => {
                if (undoStack.length === 0) return;
                redoStack.push(snapshotState());
                restoreSnapshot(undoStack.pop());
            };

            const performRedo = () => {
                if (redoStack.length === 0) return;
                undoStack.push(snapshotState());
                restoreSnapshot(redoStack.pop());
            };

            const root = document.createElement("div");
            root.className = "ss2-root";
            root.tabIndex = 0;
            root.addEventListener("keydown", (e) => {
                if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
                if (document.querySelector(".ss2-pr-overlay") || document.querySelector(".ss2-cp-overlay") || document.querySelector(".cabc-overlay")) return;
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
                    e.preventDefault();
                    if (e.shiftKey) performRedo();
                    else performUndo();
                } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
                    e.preventDefault();
                    performRedo();
                }
            });

            node.addDOMWidget("daw_editor", "custom_daw", root, {
                serialize: false,
                hideOnZoom: false,
                getMinHeight: () => 560,
                getMaxHeight: () => 6000,
                getHeight: () => 860,
            });

            const toggleFitNode = () => {
                if (isExpandedFit && savedPreFitSize) {
                    isExpandedFit = false;
                    node.setSize(savedPreFitSize);
                    render();
                    app.graph?.setDirtyCanvas(true, true);
                    return;
                }
                savedPreFitSize = [node.size?.[0] || 900, node.size?.[1] || 1040];
                // Render in fit mode first (scroll area un-clipped)
                // so root.scrollHeight reflects the true full content height.
                isExpandedFit = true;
                render();
                const fullRootH = root.scrollHeight + 18;
                node.setSize([Math.max(node.size?.[0] || 900, 900), Math.max(920, Math.min(5800, fullRootH + 185))]);
                render();
                app.graph?.setDirtyCanvas(true, true);
            };

            const getClipBarInfo = (clip, idx) => {
                const sources = cachedPayload?.sources || {};
                const clipPrev = cachedPayload?.clip_previews?.[idx];
                const bars = [];
                const srcTags = new Set();
                if (clip.custom_bars?.length) {
                    clip.custom_bars.forEach((cb, b_i) => {
                        bars.push({ bar: b_i + 1, chords: cb.chords?.length ? cb.chords.map((c) => c.symbol).join(" ") : "-" });
                    });
                }
                for (const seg of (clip.segments || [])) {
                    srcTags.add(seg.source);
                    if (!clip.custom_bars?.length) {
                        const sec = sources[seg.source]?.sections?.[seg.section_idx];
                        if (sec?.bars) {
                            sec.bars.slice(seg.start_bar, seg.end_bar).forEach((b, b_i) => {
                                bars.push({ ...b, segSource: seg.source, localBarIdx: seg.start_bar + b_i });
                            });
                        }
                    }
                }
                return { bars: clipPrev?.bars?.length ? clipPrev.bars : bars, srcTags: Array.from(srcTags), clipPrev };
            };

            const applyPayload = (payload) => {
                if (!payload) return;
                // On node execution only connected outputs are computed; keep the
                // last preview values for any omitted ABC/stems/lyrics/validation fields.
                if (cachedPayload) {
                    for (const k of ["output_abc", "inst_lyrics", "instrumental_abc", "chords_abc", "vocal_abc", "abc_passthrough", "plan"]) {
                        if ((payload[k] === undefined || payload[k] === null) && cachedPayload[k] !== undefined) {
                            payload[k] = cachedPayload[k];
                        }
                    }
                    if (payload.playback === undefined && cachedPayload.playback !== undefined) {
                        payload.playback = cachedPayload.playback;
                    }
                    if (payload.stats && cachedPayload.stats) {
                        for (const k of ["validation_ok", "validation_warnings"]) {
                            if (payload.stats[k] === undefined && cachedPayload.stats[k] !== undefined) {
                                payload.stats[k] = cachedPayload.stats[k];
                            }
                        }
                    }
                }
                cachedPayload = payload;
                if (payload.abc_inputs) cachedAbcInputs = payload.abc_inputs;
                if (payload.wired_abc_inputs) wiredAbcInputs = payload.wired_abc_inputs;
                if (payload.audio_hashes && typeof payload.audio_hashes === "object") {
                    cachedAudioHashes = payload.audio_hashes;
                    state.audio_hashes = payload.audio_hashes;
                }
                if (payload.user_presets) userPresets = payload.user_presets;
                if (typeof payload.stats?.cache_count === "number") cacheEntryCount = payload.stats.cache_count;
                else if (typeof payload.stats?.transcription_cache?.total_cached === "number") cacheEntryCount = payload.stats.transcription_cache.total_cached;
                if (typeof payload.lyrics_input_active === "boolean") {
                    state.lyrics_input_active = payload.lyrics_input_active;
                }
                if (Array.isArray(payload.lyrics_input_sections)) {
                    state.lyrics_input_sections = payload.lyrics_input_sections
                        .map((x) => String(x ?? "").trim())
                        .filter(Boolean);
                }

                const newSig = payload.sources_sig || "";
                const shouldAutoReset = Boolean(state.header?.auto_reset_on_new_input ?? true);
                const sigChanged = Boolean(newSig && state.sources_sig && newSig !== state.sources_sig);
                if (Array.isArray(payload.timeline)) {
                    const shouldFillInitial = state.timeline.length === 0 && !state.timeline_cleared;
                    // Only populate an initially empty timeline or auto-reset on a genuinely new
                    // song input (if enabled). Execution payloads never overwrite/reorder existing
                    // user DAW clips, BLANK/custom clips, notes/chords, titles, or settings.
                    if (shouldFillInitial || (shouldAutoReset && sigChanged)) {
                        state.timeline = payload.timeline;
                        if (payload.timeline.length > 0) state.timeline_cleared = false;
                    }
                }
                if (newSig) state.sources_sig = newSig;
                syncWidget();
                render();
            };

            const timelineHasCustomBars = () => Array.isArray(state.timeline)
                && state.timeline.some((c) => Array.isArray(c?.custom_bars) && c.custom_bars.length > 0);

            const runLivePreview = async () => {
                syncWidget();
                const hasAbcInputs = Object.values(cachedAbcInputs || {}).some((v) => v && v.trim());
                if (!hasAbcInputs && !timelineHasCustomBars()) { render(); return; }
                try {
                    const resp = await api.fetchApi("/sheetsage2_abc_editor/preview", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(buildRequestBody()),
                    });
                    if (resp.ok) {
                        const data = await resp.json();
                        if (data?.payload) { applyPayload(data.payload); return; }
                    }
                } catch (err) {
                    console.warn("SheetSage2 ABC preview error:", err);
                }
                render();
            };

            const loadPastedAbc = (rawText, slot = "main") => {
                const key = slot || "main";
                const txt = String(rawText || "").trim();
                if (!txt) {
                    displayAbcStatus[key] = { kind: "error", text: "⚠ Empty ABC." };
                    render();
                    return;
                }
                pushUndo();
                if (key === "main") {
                    cachedAbcInputs = { ...cachedAbcInputs, main: txt };
                    cachedAudioHashes = {};
                    state.audio_hashes = {};
                    state.timeline = [];
                    state.timeline_cleared = false;
                    state.sources_sig = "";
                } else {
                    cachedAbcInputs = { ...cachedAbcInputs, [key]: txt };
                    cachedAudioHashes = { ...(cachedAudioHashes || {}) };
                    delete cachedAudioHashes[key];
                    state.audio_hashes = { ...(state.audio_hashes || {}) };
                    delete state.audio_hashes[key];
                }
                state.manual_abc_inputs = { ...(state.manual_abc_inputs || {}), [key]: txt };
                showDawAbcDrawer = true;
                manualAbcDrafts[key] = txt;
                runLivePreview();
            };

            const validateManualAbc = async (slot, rawText) => {
                const key = slot || "main";
                const txt = String(rawText ?? "").trim();
                manualAbcDrafts[key] = String(rawText ?? "");
                if (!txt) {
                    displayAbcStatus[key] = { kind: "error", text: "✕ ABC text is empty." };
                    render();
                    return { valid: false, error: "ABC text is empty." };
                }
                displayAbcStatus[key] = { kind: "info", text: "⏳ Validating ABC..." };
                render();
                try {
                    const resp = await api.fetchApi("/sheetsage2_abc_editor/validate_abc", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ abc_text: txt }),
                    });
                    let data = {};
                    try { data = await resp.json(); } catch (_) {}
                    if (resp.ok && data?.valid) {
                        manualAbcDrafts[key] = txt;
                        const targetLabel = key === "main" ? "Main" : `audio_abc_${key}`;
                        displayAbcStatus[key] = {
                            kind: "ok",
                            text: `✓ Valid ABC (${data.sections ?? "?"} sections, ${data.bars ?? "?"} bars) — loaded into ${targetLabel} for the regular node functions.`,
                        };
                        loadPastedAbc(txt, key);
                        render();
                        return { valid: true };
                    }
                    const err = data?.error || "ABC validation failed.";
                    displayAbcStatus[key] = { kind: "error", text: "✕ " + err };
                    render();
                    return { valid: false, error: err };
                } catch (err) {
                    const msg = String(err?.message || err);
                    displayAbcStatus[key] = { kind: "error", text: "✕ Validation request failed: " + msg };
                    render();
                    return { valid: false, error: msg };
                }
            };

            const resetToOriginalMain = () => {
                pushUndo();
                state.header = defaultState().header;
                state.manual_abc_inputs = {};
                manualAbcDrafts = {};
                displayAbcStatus = {};
                const hasWired = Object.values(wiredAbcInputs || {}).some((v) => v && v.trim());
                if (hasWired) cachedAbcInputs = { ...wiredAbcInputs };
                else {
                    cachedAbcInputs = { main: cachedAbcInputs.main || "" };
                    cachedAudioHashes = {};
                    state.audio_hashes = {};
                    if (cachedAbcInputs.main) state.manual_abc_inputs = { main: cachedAbcInputs.main };
                }
                state.timeline = [];
                state.timeline_cleared = false;
                state.sources_sig = "";
                openSplitClipId = null;
                runLivePreview();
            };

            const mergeClipsByIndices = async (orderedIndices) => {
                if (!orderedIndices || orderedIndices.length < 2) return;
                const clips = orderedIndices.map((i) => state.timeline[i]).filter(Boolean);
                if (clips.length < 2) return;
                const hasCustom = clips.some((c) => Array.isArray(c.custom_bars) && c.custom_bars.length > 0);
                const sigs = new Set(clips.map((c) => JSON.stringify([c.remix_pct ?? -1, Boolean(c.mirror), Number(c.transpose || 0), c.chord_preset || "none", c.custom_chords || ""])));
                if (hasCustom || sigs.size > 1) {
                    if (!confirm("One or more selected clips have custom Piano Roll edits or per-clip settings.\n\nClick OK to bake/apply those edits into the merged clip (Undo is available).")) return;
                }
                try {
                    const resp = await api.fetchApi("/sheetsage2_abc_editor/merge_clips", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ ...buildRequestBody(), clip_indices: orderedIndices }),
                    });
                    const data = await resp.json();
                    if (!resp.ok || !data?.merged_clip) { alert(data?.error || "Could not merge clips."); return; }
                    pushUndo();
                    const firstOrigIdx = orderedIndices[0];
                    const indexSet = new Set(orderedIndices);
                    const insertPos = Math.max(0, firstOrigIdx - orderedIndices.filter((i) => i < firstOrigIdx).length);
                    state.timeline = state.timeline.filter((_, i) => !indexSet.has(i));
                    state.timeline.splice(insertPos, 0, data.merged_clip);
                    state.timeline.forEach((c) => { c.selected = false; c.sel_order = 0; });
                    openSplitClipId = null;
                    runLivePreview();
                } catch (err) {
                    console.warn("Merge clips error:", err);
                }
            };

            const getClipLiveId = (clip, idx) => clip?.id || `__idx_${idx}`;

            const getDawClipSummaries = () => state.timeline.map((c, i) => {
                const barCount = (Array.isArray(c?.custom_bars) && c.custom_bars.length)
                    ? c.custom_bars.length
                    : (c?.segments || []).reduce((acc, seg) => acc + Math.max(0, Number(seg.end_bar || 0) - Number(seg.start_bar || 0)), 0);
                return {
                    id: getClipLiveId(c, i),
                    label: String(c?.label || "section"),
                    isBlank: Boolean(c?.is_blank),
                    barCount,
                };
            });

            const fetchDawClipBarsById = async (clipId) => {
                const idx = state.timeline.findIndex((c, i) => getClipLiveId(c, i) === clipId);
                if (idx < 0) throw new Error("Clip not found in DAW Timeline.");
                const resp = await api.fetchApi("/sheetsage2_abc_editor/get_clip_bars", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ...buildRequestBody(), clip_idx: idx }),
                });
                if (!resp.ok) throw new Error("Could not load bars for that clip.");
                const data = await resp.json();
                const live = state.timeline[idx];
                return {
                    bars: Array.isArray(data?.bars) ? data.bars : [],
                    label: String(live?.label || "section"),
                    isBlank: Boolean(live?.is_blank),
                    bpm: data?.bpm || 120,
                    key: data?.key || "C",
                };
            };

            const insertBlankClipWithBars = async (newBars) => {
                pushUndo();
                const newId = `clip_blank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                const newClip = {
                    id: newId,
                    label: "blank",
                    is_blank: true,
                    selected: false,
                    sel_order: 0,
                    remix_pct: 0,
                    mirror: false,
                    transpose: 0,
                    chord_preset: "none",
                    custom_chords: "",
                    custom_bars: JSON.parse(JSON.stringify(newBars || [])),
                };
                const firstNonBlank = state.timeline.findIndex((c) => !c?.is_blank);
                if (firstNonBlank === -1) state.timeline.push(newClip);
                else state.timeline.splice(firstNonBlank, 0, newClip);
                state.timeline_cleared = false;
                await runLivePreview();
                return { id: newId, label: "blank", isBlank: true };
            };

            const saveDawClipBarsById = async (clipId, newBars) => {
                const idx = state.timeline.findIndex((c, i) => getClipLiveId(c, i) === clipId);
                if (idx < 0) throw new Error("Target clip not found in DAW Timeline.");
                pushUndo();
                const live = state.timeline[idx];
                live.custom_bars = JSON.parse(JSON.stringify(newBars || []));
                live.remix_pct = 0;
                live.mirror = false;
                live.transpose = 0;
                live.chord_preset = "none";
                live.custom_chords = "";
                state.timeline_cleared = false;
                await runLivePreview();
                return true;
            };

            const createDawClipAfterSource = async (sourceClipId, newBars) => {
                const srcIdx = state.timeline.findIndex((c, i) => getClipLiveId(c, i) === sourceClipId);
                if (srcIdx < 0) throw new Error("Source clip not found in DAW Timeline.");
                pushUndo();
                const source = state.timeline[srcIdx];
                const newClip = {
                    id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    label: source?.label || "section",
                    selected: false,
                    sel_order: 0,
                    remix_pct: 0,
                    mirror: false,
                    transpose: 0,
                    chord_preset: "none",
                    custom_chords: "",
                    custom_bars: JSON.parse(JSON.stringify(newBars || [])),
                };
                state.timeline.splice(srcIdx + 1, 0, newClip);
                state.timeline_cleared = false;
                await runLivePreview();
                return { id: newClip.id, label: newClip.label };
            };

            const splitDawClipWithBars = async (clipId, currentBars, otherBars, placeOther) => {
                const idx = state.timeline.findIndex((c, i) => getClipLiveId(c, i) === clipId);
                if (idx < 0) throw new Error("Clip not found in DAW Timeline.");
                pushUndo();
                const live = state.timeline[idx];
                live.custom_bars = JSON.parse(JSON.stringify(currentBars || []));
                live.remix_pct = 0;
                live.mirror = false;
                live.transpose = 0;
                live.chord_preset = "none";
                live.custom_chords = "";
                live.selected = false;
                live.sel_order = 0;
                const newClip = {
                    id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    label: live.label || "section",
                    selected: false,
                    sel_order: 0,
                    remix_pct: 0,
                    mirror: false,
                    transpose: 0,
                    chord_preset: "none",
                    custom_chords: "",
                    custom_bars: JSON.parse(JSON.stringify(otherBars || [])),
                };
                if (live.is_blank) newClip.is_blank = true;
                if (placeOther === "before") state.timeline.splice(idx, 0, newClip);
                else state.timeline.splice(idx + 1, 0, newClip);
                state.timeline_cleared = false;
                syncWidget();
                await runLivePreview();
                return { id: newClip.id, label: newClip.label };
            };

            const openClipPianoRoll = async (clip, idx) => {
                if (!Object.values(cachedAbcInputs || {}).some((v) => v && v.trim()) && !clip.custom_bars?.length) {
                    alert("Please queue once (or import MIDI / use Display ABC from inputs) so notes for this clip are available.");
                    return;
                }
                const currentClipId = getClipLiveId(clip, idx);
                try {
                    const resp = await api.fetchApi("/sheetsage2_abc_editor/get_clip_bars", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ ...buildRequestBody(), clip_idx: idx }),
                    });
                    if (!resp.ok) return;
                    const data = await resp.json();
                    const findLiveClip = () => state.timeline.find((c, i) => getClipLiveId(c, i) === currentClipId) || clip;
                    openPianoRollModal({
                        clipLabel: clip.label || "section",
                        bars: data.bars || [],
                        bpm: data.bpm || 120,
                        key: data.key || "C",
                        hasCustomEdits: Boolean(clip.custom_bars?.length) && !clip.is_blank && Array.isArray(clip.segments) && clip.segments.length > 0,
                        userPresets,
                        currentClipId,
                        getDawClips: getDawClipSummaries,
                        fetchClipBarsById: fetchDawClipBarsById,
                        createBlankDawClip: insertBlankClipWithBars,
                        saveDawClipBarsById,
                        onCreateClip: (newBars) => createDawClipAfterSource(currentClipId, newBars),
                        onSplitClip: ({ currentBars, otherBars, placeOther }) => splitDawClipWithBars(currentClipId, currentBars, otherBars, placeOther),
                        onUserPresetsChanged: (updated) => { userPresets = updated || {}; render(); },
                        onSave: (editedBars) => {
                            pushUndo();
                            const live = findLiveClip();
                            live.custom_bars = editedBars;
                            live.remix_pct = 0; live.mirror = false; live.transpose = 0; live.chord_preset = "none";
                            syncWidget();
                            runLivePreview();
                        },
                        onRevert: () => {
                            pushUndo();
                            const live = findLiveClip();
                            delete live.custom_bars;
                            live.remix_pct = -1;
                            syncWidget();
                            runLivePreview();
                        },
                    });
                } catch (err) {
                    console.warn("Open Piano Roll failed:", err);
                }
            };

            const addGeneratedEndingClip = async () => {
                try {
                    const resp = await api.fetchApi("/sheetsage2_abc_editor/generate_ending_clip", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ ...buildRequestBody(), ending_style: state.header?.ending_picker || "flourish" }),
                    });
                    if (!resp.ok) {
                        try {
                            const errData = await resp.json();
                            if (errData?.error) alert(errData.error);
                        } catch (_) {}
                        return;
                    }
                    const data = await resp.json();
                    if (Array.isArray(data?.bars) && data.bars.length > 0) {
                        pushUndo();
                        state.timeline.push({
                            id: `clip_end_${Date.now()}`, label: data.label || "outro",
                            selected: false, sel_order: 0, remix_pct: 0, mirror: false, transpose: 0,
                            chord_preset: "none", custom_chords: "", custom_bars: data.bars,
                        });
                        state.timeline_cleared = false;
                        runLivePreview();
                    }
                } catch (err) {
                    console.warn("Generate ending failed:", err);
                }
            };

            const addBlankClip = () => {
                pushUndo();
                const hdr = state.header || {};
                let meterNum = 4;
                let meterDen = 4;
                const meterStr = String(hdr.meter || "keep");
                if (meterStr !== "keep" && meterStr.includes("/")) {
                    const [mn, md] = meterStr.split("/").map((x) => parseInt(x, 10));
                    if (Number.isFinite(mn) && mn > 0 && Number.isFinite(md) && md > 0) {
                        meterNum = mn;
                        meterDen = md;
                    }
                }
                const key = (hdr.key && hdr.key !== "keep") ? String(hdr.key) : "C";
                let bpm = 120;
                const hb = Number(hdr.bpm);
                if (hdr.bpm_mode === "override" && Number.isFinite(hb)) {
                    bpm = Math.round(Math.max(20, Math.min(320, hb)));
                } else if (hdr.bpm_mode === "multiply" && Number.isFinite(hb)) {
                    const mult = Number(hdr.bpm_mult) || 1;
                    bpm = Math.round(Math.max(20, Math.min(320, hb * mult)));
                } else {
                    const mainBpm = Number(cachedPayload?.sources?.main?.bpm);
                    if (Number.isFinite(mainBpm) && mainBpm >= 20) bpm = Math.round(mainBpm);
                    else if (Number.isFinite(hb) && hb >= 20) bpm = Math.round(hb);
                }
                const BLANK_BARS = 8;
                const blankBars = Array.from({ length: BLANK_BARS }, () => ({
                    meter_num: meterNum,
                    meter_den: meterDen,
                    key,
                    bpm,
                    chords: [],
                    vocal_notes: [],
                    ins_notes: [],
                }));
                const blankClip = {
                    id: `clip_blank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    label: "blank",
                    is_blank: true,
                    selected: false,
                    sel_order: 0,
                    remix_pct: 0,
                    mirror: false,
                    transpose: 0,
                    chord_preset: "none",
                    custom_chords: "",
                    custom_bars: blankBars,
                };
                const firstNonBlank = state.timeline.findIndex((c) => !c?.is_blank);
                if (firstNonBlank === -1) state.timeline.push(blankClip);
                else state.timeline.splice(firstNonBlank, 0, blankClip);
                state.timeline_cleared = false;
                runLivePreview();
            };

            const getClipBarCount = (clip) => {
                if (Array.isArray(clip?.custom_bars) && clip.custom_bars.length) return clip.custom_bars.length;
                return (clip?.segments || []).reduce(
                    (acc, seg) => acc + Math.max(0, Number(seg?.end_bar || 0) - Number(seg?.start_bar || 0)),
                    0
                );
            };
            const sameRefOrder = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
            const sameLabelOrder = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
            const commitTimelineOrder = (newOrder) => {
                if (!Array.isArray(newOrder) || newOrder.length !== state.timeline.length) return false;
                if (sameRefOrder(state.timeline, newOrder)) return false;
                pushUndo();
                state.timeline = newOrder;
                syncWidget();
                runLivePreview();
                return true;
            };
            const commitTimelineLabels = (newLabels) => {
                if (!Array.isArray(newLabels) || newLabels.length !== state.timeline.length) return false;
                const oldLabels = state.timeline.map((c) => c.label);
                if (sameLabelOrder(oldLabels, newLabels)) return false;
                pushUndo();
                state.timeline.forEach((clip, i) => { clip.label = newLabels[i]; });
                syncWidget();
                runLivePreview();
                return true;
            };
            const getShuffleTargetIndices = () => {
                const selected = [];
                state.timeline.forEach((clip, idx) => {
                    if (clip?.selected) selected.push(idx);
                });
                return selected.length ? selected : state.timeline.map((_, idx) => idx);
            };
            const shuffleClipTitles = () => {
                const idxs = getShuffleTargetIndices();
                if (idxs.length < 2) return;
                const labels = idxs.map((idx) => state.timeline[idx].label);
                const shuffled = shuffledDifferent(labels, (x) => String(x));
                if (sameLabelOrder(labels, shuffled)) return;
                pushUndo();
                idxs.forEach((slot, k) => { state.timeline[slot].label = shuffled[k]; });
                syncWidget();
                runLivePreview();
            };
            const shuffleClipPositions = () => {
                const idxs = getShuffleTargetIndices();
                if (idxs.length < 2) return;
                const targetClips = idxs.map((idx) => state.timeline[idx]);
                const shuffled = shuffledDifferent(targetClips, (c) => c);
                if (sameRefOrder(targetClips, shuffled)) return;
                pushUndo();
                idxs.forEach((slot, k) => { state.timeline[slot] = shuffled[k]; });
                syncWidget();
                runLivePreview();
            };
            const shuffleBothClipsAndTitles = () => {
                const idxs = getShuffleTargetIndices();
                if (idxs.length < 2) return;
                const labels = idxs.map((idx) => state.timeline[idx].label);
                const targetClips = idxs.map((idx) => state.timeline[idx]);
                const shuffledLabels = shuffledDifferent(labels, (x) => String(x));
                const shuffledClips = shuffledDifferent(targetClips, (c) => c);
                const labelsChanged = !sameLabelOrder(labels, shuffledLabels);
                const orderChanged = !sameRefOrder(targetClips, shuffledClips);
                if (!labelsChanged && !orderChanged) return;
                pushUndo();
                idxs.forEach((slot, k) => {
                    state.timeline[slot] = shuffledClips[k];
                    state.timeline[slot].label = shuffledLabels[k];
                });
                syncWidget();
                runLivePreview();
            };
            const shuffleVoiceEvents = async (kindOrKinds) => {
                const kinds = Array.isArray(kindOrKinds) ? kindOrKinds : [kindOrKinds];
                const kindLabels = { ins: "instrumental notes", chords: "chords", vocal: "vocal notes" };
                const pretty = kinds.map((k) => kindLabels[k] || k).join(" + ");
                const idxs = getShuffleTargetIndices();
                if (!idxs.length) return;
                try {
                    const clipData = await Promise.all(idxs.map(async (idx) => {
                        const clip = state.timeline[idx];
                        const clipId = getClipLiveId(clip, idx);
                        const data = await fetchDawClipBarsById(clipId);
                        const bars = Array.isArray(data?.bars) ? JSON.parse(JSON.stringify(data.bars)) : [];
                        return {
                            id: clipId,
                            idx,
                            bars,
                            originalJson: JSON.stringify(bars),
                        };
                    }));
                    const barsList = clipData.map((cd) => cd.bars);
                    let anyOk = false;
                    let anyChanged = false;
                    for (const kind of kinds) {
                        const result = shuffleVoiceOrChordEvents(barsList, kind);
                        if (result.ok) anyOk = true;
                        if (result.changed) anyChanged = true;
                    }
                    if (!anyOk) {
                        alert(`Need at least 2 ${pretty} events in the target clips to shuffle.`);
                        return;
                    }
                    if (!anyChanged) return;
                    const changed = clipData.filter((cd) => JSON.stringify(cd.bars) !== cd.originalJson);
                    if (!changed.length) return;
                    pushUndo();
                    for (const cd of changed) {
                        const liveIdx = state.timeline.findIndex((c, i) => getClipLiveId(c, i) === cd.id);
                        const live = liveIdx >= 0 ? state.timeline[liveIdx] : state.timeline[cd.idx];
                        if (!live) continue;
                        live.custom_bars = JSON.parse(JSON.stringify(cd.bars));
                        live.remix_pct = 0;
                        live.mirror = false;
                        live.transpose = 0;
                        live.chord_preset = "none";
                        live.custom_chords = "";
                    }
                    state.timeline_cleared = false;
                    syncWidget();
                    runLivePreview();
                } catch (err) {
                    console.warn(`Shuffle ${pretty} failed:`, err);
                    alert(`Could not shuffle ${pretty}: ${err?.message || err}`);
                }
            };
            const shuffleEverything = async () => {
                const idxs = getShuffleTargetIndices();
                if (!idxs.length) return;
                try {
                    const clipData = await Promise.all(idxs.map(async (idx) => {
                        const clip = state.timeline[idx];
                        const clipId = getClipLiveId(clip, idx);
                        const data = await fetchDawClipBarsById(clipId);
                        const bars = Array.isArray(data?.bars) ? JSON.parse(JSON.stringify(data.bars)) : [];
                        return { id: clipId, idx, bars, originalJson: JSON.stringify(bars) };
                    }));
                    const barsList = clipData.map((cd) => cd.bars);
                    for (const kind of ["ins", "chords", "vocal"]) {
                        shuffleVoiceOrChordEvents(barsList, kind);
                    }
                    const targetClips = idxs.map((idx) => state.timeline[idx]);
                    const clipIdByObj = new Map(targetClips.map((clip, k) => [clip, getClipLiveId(clip, idxs[k])]));
                    const targetLabels = targetClips.map((c) => c.label);
                    const shuffledLabels = (targetClips.length > 1)
                        ? shuffledDifferent(targetLabels, (x) => String(x))
                        : targetLabels.slice();
                    const shuffledClips = (targetClips.length > 1)
                        ? shuffledDifferent(targetClips, (c) => c)
                        : targetClips.slice();
                    const changedById = new Map();
                    for (const cd of clipData) {
                        if (JSON.stringify(cd.bars) !== cd.originalJson) changedById.set(cd.id, cd.bars);
                    }
                    pushUndo();
                    idxs.forEach((slot, k) => {
                        const clip = shuffledClips[k];
                        const clipId = clipIdByObj.get(clip);
                        clip.label = shuffledLabels[k];
                        if (changedById.has(clipId)) {
                            clip.custom_bars = JSON.parse(JSON.stringify(changedById.get(clipId)));
                            clip.remix_pct = 0;
                            clip.mirror = false;
                            clip.transpose = 0;
                            clip.chord_preset = "none";
                            clip.custom_chords = "";
                        }
                        state.timeline[slot] = clip;
                    });
                    state.timeline_cleared = false;
                    syncWidget();
                    runLivePreview();
                } catch (err) {
                    console.warn("Shuffle Everything failed:", err);
                    alert(`Could not shuffle everything: ${err?.message || err}`);
                }
            };
            const getBlankBarBaseSettings = () => {
                const hdr = state.header || {};
                let meterNum = 4;
                let meterDen = 4;
                const meterStr = String(hdr.meter || "keep");
                if (meterStr !== "keep" && meterStr.includes("/")) {
                    const [mn, md] = meterStr.split("/").map((x) => parseInt(x, 10));
                    if (Number.isFinite(mn) && mn > 0 && Number.isFinite(md) && md > 0) {
                        meterNum = mn;
                        meterDen = md;
                    }
                }
                const key = (hdr.key && hdr.key !== "keep") ? String(hdr.key) : "C";
                let bpm = 120;
                const hb = Number(hdr.bpm);
                if (hdr.bpm_mode === "override" && Number.isFinite(hb)) {
                    bpm = Math.round(Math.max(20, Math.min(320, hb)));
                } else if (hdr.bpm_mode === "multiply" && Number.isFinite(hb)) {
                    const mult = Number(hdr.bpm_mult) || 1;
                    bpm = Math.round(Math.max(20, Math.min(320, hb * mult)));
                } else {
                    const mainBpm = Number(cachedPayload?.sources?.main?.bpm);
                    if (Number.isFinite(mainBpm) && mainBpm >= 20) bpm = Math.round(mainBpm);
                    else if (Number.isFinite(hb) && hb >= 20) bpm = Math.round(hb);
                }
                return { meter_num: meterNum, meter_den: meterDen, key, bpm };
            };
            const makeRandomBlankClip = (wildMeta = null) => {
                const wild = wildMeta === null ? state.randomize_rules === "wild" : Boolean(wildMeta);
                const base = getBlankBarBaseSettings();
                const barCount = randomInt(2, 12);
                const bars = [];
                for (let i = 0; i < barCount; i++) {
                    const meta = randomBarMeta(wild, base);
                    bars.push({
                        ...meta,
                        chords: [],
                        vocal_notes: [],
                        ins_notes: [],
                    });
                }
                return {
                    id: `clip_rand_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                    label: randomSectionTitle(),
                    is_blank: true,
                    selected: false,
                    sel_order: 0,
                    remix_pct: 0,
                    mirror: false,
                    transpose: 0,
                    chord_preset: "none",
                    custom_chords: "",
                    custom_bars: bars,
                };
            };
            const buildRandomTimelineClips = (wildMeta = null) => {
                const count = randomInt(3, 7);
                const clips = [];
                for (let i = 0; i < count; i++) clips.push(makeRandomBlankClip(wildMeta));
                return clips;
            };
            const randomizeTitles = () => {
                const idxs = getShuffleTargetIndices();
                if (!idxs.length) return;
                const newLabels = idxs.map((idx) => randomSectionTitle(state.timeline[idx].label));
                pushUndo();
                idxs.forEach((slot, k) => { state.timeline[slot].label = newLabels[k]; });
                syncWidget();
                runLivePreview();
            };
            const randomizeClipsSetup = () => {
                pushUndo();
                state.timeline = buildRandomTimelineClips();
                state.timeline_cleared = false;
                syncWidget();
                runLivePreview();
            };
            const randomizeBoth = () => {
                pushUndo();
                const clips = buildRandomTimelineClips();
                clips.forEach((clip) => { clip.label = randomSectionTitle(clip.label); });
                state.timeline = clips;
                state.timeline_cleared = false;
                syncWidget();
                runLivePreview();
            };
            const randomizeAllChaos = () => {
                const wild = state.randomize_rules === "wild";
                pushUndo();
                const clips = buildRandomTimelineClips(false);
                for (const clip of clips) {
                    randomizeBarsContents(clip.custom_bars, ["ins", "chords", "vocal"], wild);
                }
                state.timeline = clips;
                state.timeline_cleared = false;
                syncWidget();
                runLivePreview();
            };
            const randomizeClipContents = async (kinds) => {
                const kindLabels = { ins: "instrumental notes", chords: "chords", vocal: "vocal notes" };
                const pretty = kinds.map((k) => kindLabels[k] || k).join(" + ");
                const idxs = getShuffleTargetIndices();
                if (!idxs.length) return;
                const wild = state.randomize_rules === "wild";
                try {
                    const clipData = await Promise.all(idxs.map(async (idx) => {
                        const clip = state.timeline[idx];
                        const clipId = getClipLiveId(clip, idx);
                        const data = await fetchDawClipBarsById(clipId);
                        const bars = Array.isArray(data?.bars) ? JSON.parse(JSON.stringify(data.bars)) : [];
                        return { id: clipId, idx, bars, originalJson: JSON.stringify(bars) };
                    }));
                    let totalBars = 0;
                    for (const cd of clipData) {
                        if (!cd.bars.length) continue;
                        totalBars += cd.bars.length;
                        randomizeBarsContents(cd.bars, kinds, wild);
                    }
                    if (!totalBars) {
                        alert("No clip bars found in the target clips to randomize.");
                        return;
                    }
                    const changed = clipData.filter((cd) => JSON.stringify(cd.bars) !== cd.originalJson);
                    if (!changed.length) return;
                    pushUndo();
                    for (const cd of changed) {
                        const liveIdx = state.timeline.findIndex((c, i) => getClipLiveId(c, i) === cd.id);
                        const live = liveIdx >= 0 ? state.timeline[liveIdx] : state.timeline[cd.idx];
                        if (!live) continue;
                        live.custom_bars = JSON.parse(JSON.stringify(cd.bars));
                        live.remix_pct = 0;
                        live.mirror = false;
                        live.transpose = 0;
                        live.chord_preset = "none";
                        live.custom_chords = "";
                    }
                    state.timeline_cleared = false;
                    syncWidget();
                    runLivePreview();
                } catch (err) {
                    console.warn(`Randomize ${pretty} failed:`, err);
                    alert(`Could not randomize ${pretty}: ${err?.message || err}`);
                }
            };
            const setRandomizeRules = (value) => {
                const next = value === "wild" ? "wild" : "structured";
                if (state.randomize_rules === next) return;
                state.randomize_rules = next;
                syncWidget();
                render();
            };
            const getMainSourceSections = () => {
                const secs = cachedPayload?.sources?.main?.sections;
                return Array.isArray(secs) ? secs : [];
            };
            const orderTimelineByMain = () => {
                const mainSecs = getMainSourceSections();
                if (!mainSecs.length || state.timeline.length < 2) return;
                commitTimelineOrder(sortClipsByMainOrder(state.timeline, mainSecs));
            };
            const orderTimelineIntroToOutro = () => {
                if (state.timeline.length < 2) return;
                commitTimelineOrder(orderItemsIntroToOutro(state.timeline, (c) => c?.label));
            };
            const orderTimelineByBars = (descending) => {
                if (state.timeline.length < 2) return;
                commitTimelineOrder(sortClipsByBars(state.timeline, getClipBarCount, descending));
            };
            const orderTitlesByMain = () => {
                const mainLabels = getMainSourceSections().map((s) => s?.label).filter(Boolean);
                if (!mainLabels.length || state.timeline.length < 2) return;
                commitTimelineLabels(sortLabelsByMainOrder(state.timeline.map((c) => c.label), mainLabels));
            };
            const orderTitlesIntroToOutro = () => {
                if (state.timeline.length < 2) return;
                commitTimelineLabels(orderLabelsIntroToOutro(state.timeline.map((c) => c.label)));
            };
            const getLyricsInputSections = () => {
                if (!state.lyrics_input_active || !Array.isArray(state.lyrics_input_sections)) return [];
                return state.lyrics_input_sections
                    .map((s) => String(s ?? "").trim())
                    .filter(Boolean);
            };
            const applyLyricsTitleSelection = (selectedRaw) => {
                const selected = (Array.isArray(selectedRaw) ? selectedRaw : [])
                    .map((s) => normalizeSectionName(s))
                    .filter(Boolean);
                if (!selected.length || !state.timeline.length) return;
                const labels = expandLyricLabelsToCount(selected, state.timeline.length);
                commitTimelineLabels(labels);
            };
            const openLyricsSectionsPicker = (sections, clipCount) => {
                const overlay = document.createElement("div");
                overlay.className = "ss2-lyrics-modal-overlay";
                const box = document.createElement("div");
                box.className = "ss2-lyrics-modal";

                const title = document.createElement("div");
                title.className = "ss2-lyrics-modal-title";
                title.textContent = `🎤 Lyrics input sections (${sections.length}) — assign % titles to ${clipCount} clip${clipCount === 1 ? "" : "s"}`;
                box.appendChild(title);

                const moreThanClips = sections.length > clipCount;
                const hint = document.createElement("div");
                hint.className = "ss2-lyrics-modal-hint";
                hint.textContent = moreThanClips
                    ? `More [ ] sections than clips: choose exactly ${clipCount} section${clipCount === 1 ? "" : "s"} to keep (assignments use lyrics order).`
                    : `Fewer [ ] sections than clips: choose the section sequence to cycle across all ${clipCount} clip${clipCount === 1 ? "" : "s"} (lyrics order).`;
                box.appendChild(hint);

                const list = document.createElement("div");
                list.className = "ss2-lyrics-modal-list";
                const rows = [];
                sections.forEach((sec, idx) => {
                    const row = document.createElement("label");
                    row.className = "ss2-lyrics-modal-row";
                    const chk = document.createElement("input");
                    chk.type = "checkbox";
                    chk.checked = moreThanClips ? idx < clipCount : true;
                    const txt = document.createElement("span");
                    txt.textContent = `[${sec}]`;
                    row.append(chk, txt);
                    list.appendChild(row);
                    rows.push({ chk, sec });
                });
                box.appendChild(list);

                const status = document.createElement("div");
                status.className = "ss2-lyrics-modal-status";
                box.appendChild(status);

                const footer = document.createElement("div");
                footer.className = "ss2-lyrics-modal-footer";
                const cancelBtn = document.createElement("button");
                cancelBtn.type = "button";
                cancelBtn.className = "ss2-btn";
                cancelBtn.textContent = "Cancel";
                const applyBtn = document.createElement("button");
                applyBtn.type = "button";
                applyBtn.className = "ss2-btn primary";
                applyBtn.textContent = "Apply Titles";
                footer.append(cancelBtn, applyBtn);
                box.appendChild(footer);
                overlay.appendChild(box);

                const selectedSections = () => rows.filter((r) => r.chk.checked).map((r) => r.sec);
                const updateStatus = () => {
                    const count = selectedSections().length;
                    const valid = moreThanClips ? count === clipCount : count > 0;
                    applyBtn.disabled = !valid;
                    if (moreThanClips) {
                        status.textContent = `Selected ${count} / ${clipCount} required`;
                        status.style.color = valid ? "#86efac" : "#fca5a5";
                    } else {
                        status.textContent = count > 0
                            ? `Selected ${count} section${count === 1 ? "" : "s"} — will cycle to fill ${clipCount} clips`
                            : "Select at least one section to cycle";
                        status.style.color = count > 0 ? "#86efac" : "#fca5a5";
                    }
                };
                for (const r of rows) r.chk.onchange = updateStatus;
                updateStatus();

                const close = () => {
                    document.removeEventListener("keydown", onKey);
                    overlay.remove();
                };
                const onKey = (e) => {
                    if (e.key === "Escape") { e.preventDefault(); close(); }
                };
                document.addEventListener("keydown", onKey);
                cancelBtn.onclick = close;
                overlay.onclick = (e) => { if (e.target === overlay) close(); };
                applyBtn.onclick = () => {
                    const selected = selectedSections();
                    const valid = moreThanClips ? selected.length === clipCount : selected.length > 0;
                    if (!valid) return;
                    close();
                    applyLyricsTitleSelection(selected);
                };
                document.body.appendChild(overlay);
            };
            const orderTitlesByLyricsInput = () => {
                const sections = getLyricsInputSections();
                const clipCount = state.timeline.length;
                if (!sections.length || clipCount < 1) return;
                if (sections.length === clipCount) {
                    applyLyricsTitleSelection(sections);
                    return;
                }
                openLyricsSectionsPicker(sections, clipCount);
            };

            const getNextFreeAppendSlot = () => {
                for (let k = 1; k <= 9; k++) {
                    const slot = `append_${k}`;
                    if (!String(cachedAbcInputs?.[slot] || "").trim() && !String(state.manual_abc_inputs?.[slot] || "").trim()) return slot;
                }
                return null;
            };

            const createModalShell = (titleText, hintText = "") => {
                const overlay = document.createElement("div");
                overlay.className = "ss2-lyrics-modal-overlay";
                const box = document.createElement("div");
                box.className = "ss2-lyrics-modal ss2-import-modal";
                const title = document.createElement("div");
                title.className = "ss2-lyrics-modal-title";
                title.textContent = titleText;
                const hint = document.createElement("div");
                hint.className = "ss2-lyrics-modal-hint";
                hint.textContent = hintText;
                box.append(title, hint);
                overlay.appendChild(box);
                const onKey = (e) => {
                    if (e.key === "Escape") { e.preventDefault(); close(); }
                };
                const close = () => {
                    document.removeEventListener("keydown", onKey);
                    overlay.remove();
                };
                document.addEventListener("keydown", onKey);
                overlay.onclick = (e) => { if (e.target === overlay) close(); };
                document.body.appendChild(overlay);
                return { overlay, box, hint, close };
            };

            const renderImportTargetPicker = () => {
                const sec = document.createElement("div");
                sec.className = "ss2-import-section";
                const ttl = document.createElement("div");
                ttl.className = "ss2-import-section-title";
                ttl.textContent = "Import into";
                sec.appendChild(ttl);
                const row = document.createElement("div");
                row.className = "ss2-import-radio-row";
                const groupName = `ss2-import-target-${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                const mainHasContent = Boolean(String(cachedAbcInputs?.main || "").trim() || String(state.manual_abc_inputs?.main || "").trim());
                const freeSlot = getNextFreeAppendSlot();
                const mkRadio = (labelText, checked, disabled, noteText) => {
                    const lbl = document.createElement("label");
                    const input = document.createElement("input");
                    input.type = "radio";
                    input.name = groupName;
                    input.checked = checked;
                    input.disabled = disabled;
                    const txt = document.createElement("span");
                    txt.textContent = labelText;
                    lbl.append(input, txt);
                    if (noteText) {
                        const note = document.createElement("span");
                        note.className = "ss2-import-radio-note";
                        note.textContent = noteText;
                        lbl.appendChild(note);
                    }
                    row.appendChild(lbl);
                    return input;
                };
                const defaultUseMain = !mainHasContent || !freeSlot;
                const mainRadio = mkRadio("Main ABC", defaultUseMain, false, mainHasContent ? "(replace existing Main + reset timeline)" : "(empty)");
                const poolRadio = mkRadio(
                    freeSlot ? `Source Sections Pool (audio_abc_${freeSlot})` : "Source Sections Pool (append_1..9 full)",
                    !defaultUseMain,
                    !freeSlot
                );
                sec.appendChild(row);
                return {
                    el: sec,
                    getValue: () => (poolRadio.checked && freeSlot ? freeSlot : "main"),
                };
            };

            const openAbcImportModal = ({ rawText, filename, validation }) => {
                const barsNum = Math.max(1, Number(validation.bars) || 1);
                const sectionsNum = Math.max(1, Number(validation.sections) || 1);
                const { box, close } = createModalShell(
                    `📂 Import ABC — ${filename}`,
                    `✓ Valid ABC · ${sectionsNum} section${sectionsNum === 1 ? "" : "s"} · ${barsNum} bar${barsNum === 1 ? "" : "s"} · Key ${validation.key || "?"} · ${validation.bpm || "?"} BPM`
                );
                const targetPicker = renderImportTargetPicker();
                box.appendChild(targetPicker.el);

                const statusEl = document.createElement("div");
                statusEl.className = "ss2-lyrics-modal-status";
                const setStatus = (kind, text) => {
                    statusEl.textContent = text || "";
                    statusEl.style.color = kind === "error" ? "#fca5a5" : kind === "ok" ? "#86efac" : "#93c5fd";
                };

                const footer = document.createElement("div");
                footer.className = "ss2-lyrics-modal-footer";
                const cancelBtn = document.createElement("button");
                cancelBtn.type = "button";
                cancelBtn.className = "ss2-btn";
                cancelBtn.textContent = "Cancel";
                const importBtn = document.createElement("button");
                importBtn.type = "button";
                importBtn.className = "ss2-btn primary";
                importBtn.textContent = "✓ Import ABC";
                footer.append(cancelBtn, importBtn);

                const canSplit = sectionsNum <= 1 && barsNum >= 2;
                let splitChk = null;
                let splitEditor = null;
                let seq = [];
                let renderSeq = () => {};
                let updateImportStatus = () => {};

                if (canSplit) {
                    const splitSec = document.createElement("div");
                    splitSec.className = "ss2-import-section";
                    const splitLbl = document.createElement("label");
                    splitLbl.className = "ss2-import-check";
                    splitChk = document.createElement("input");
                    splitChk.type = "checkbox";
                    const splitTxt = document.createElement("span");
                    splitTxt.textContent = "✂ Only 1 section detected — try auto-splitting into common sections";
                    splitLbl.append(splitChk, splitTxt);
                    splitSec.appendChild(splitLbl);

                    splitEditor = document.createElement("div");
                    splitEditor.className = "ss2-split-editor";
                    splitEditor.style.display = "none";
                    const palTitle = document.createElement("div");
                    palTitle.className = "ss2-import-section-title";
                    palTitle.textContent = "Common sections — click to add";
                    const palette = document.createElement("div");
                    palette.className = "ss2-split-palette";
                    for (const lbl of SECTION_LABELS) {
                        const b = document.createElement("button");
                        b.type = "button";
                        b.className = "ss2-split-pal-btn";
                        const dot = document.createElement("span");
                        dot.style.cssText = `width:6px;height:6px;border-radius:50%;background:${SECTION_COLORS[lbl] || "#94a3b8"};display:inline-block;margin-right:3px;`;
                        b.append(dot, document.createTextNode(lbl));
                        b.title = `Add % ${lbl} to the split sequence`;
                        b.onclick = () => {
                            if (seq.length < barsNum) {
                                seq.push(lbl);
                                renderSeq();
                                updateImportStatus();
                            }
                        };
                        palette.appendChild(b);
                    }
                    const seqTitle = document.createElement("div");
                    seqTitle.className = "ss2-import-section-title";
                    seqTitle.textContent = "Split sequence (applied top to bottom)";
                    const seqList = document.createElement("div");
                    seqList.className = "ss2-split-seq";

                    const defaultSeq = barsNum >= 12
                        ? ["intro", "verse", "pre-chorus", "chorus", "verse", "chorus", "bridge", "chorus", "outro"]
                        : barsNum >= 6
                            ? ["intro", "verse", "chorus", "verse", "chorus", "outro"]
                            : barsNum >= 4
                                ? ["intro", "verse", "chorus", "outro"]
                                : ["verse", "chorus"];
                    seq = defaultSeq.slice(0, Math.max(2, Math.min(defaultSeq.length, barsNum)));

                    renderSeq = () => {
                        seqList.innerHTML = "";
                        if (!seq.length) {
                            const empty = document.createElement("div");
                            empty.className = "ss2-import-radio-note";
                            empty.textContent = "No sections selected — add at least 2 from the palette above.";
                            seqList.appendChild(empty);
                            return;
                        }
                        seq.forEach((lbl, idx) => {
                            const row = document.createElement("div");
                            row.className = "ss2-split-seq-row";
                            const idxEl = document.createElement("span");
                            idxEl.className = "ss2-split-seq-idx";
                            idxEl.textContent = String(idx + 1);
                            const chip = document.createElement("span");
                            chip.className = "ss2-split-seq-chip";
                            const dot = document.createElement("span");
                            dot.className = "dot";
                            dot.style.background = SECTION_COLORS[lbl] || "#94a3b8";
                            chip.append(dot, document.createTextNode(lbl));
                            const up = document.createElement("button");
                            up.type = "button"; up.className = "ss2-split-mini-btn"; up.textContent = "↑"; up.title = "Move section up";
                            up.disabled = idx === 0;
                            up.onclick = () => {
                                if (idx > 0) {
                                    [seq[idx - 1], seq[idx]] = [seq[idx], seq[idx - 1]];
                                    renderSeq();
                                    updateImportStatus();
                                }
                            };
                            const down = document.createElement("button");
                            down.type = "button"; down.className = "ss2-split-mini-btn"; down.textContent = "↓"; down.title = "Move section down";
                            down.disabled = idx === seq.length - 1;
                            down.onclick = () => {
                                if (idx < seq.length - 1) {
                                    [seq[idx + 1], seq[idx]] = [seq[idx], seq[idx + 1]];
                                    renderSeq();
                                    updateImportStatus();
                                }
                            };
                            const rm = document.createElement("button");
                            rm.type = "button"; rm.className = "ss2-split-mini-btn"; rm.textContent = "✕"; rm.title = "Remove section";
                            rm.onclick = () => {
                                seq.splice(idx, 1);
                                renderSeq();
                                updateImportStatus();
                            };
                            row.append(idxEl, chip, up, down, rm);
                            seqList.appendChild(row);
                        });
                    };

                    splitEditor.append(palTitle, palette, seqTitle, seqList);
                    splitSec.appendChild(splitEditor);
                    box.appendChild(splitSec);
                    splitChk.onchange = () => {
                        splitEditor.style.display = splitChk.checked ? "flex" : "none";
                        updateImportStatus();
                    };
                    renderSeq();
                } else if (sectionsNum > 1) {
                    const noteSec = document.createElement("div");
                    noteSec.className = "ss2-import-section";
                    const note = document.createElement("div");
                    note.className = "ss2-import-radio-note";
                    note.textContent = `Multiple % sections detected (${sectionsNum}) — the ABC will be imported as-is.`;
                    noteSec.appendChild(note);
                    box.appendChild(noteSec);
                }

                updateImportStatus = () => {
                    if (canSplit && splitChk?.checked) {
                        if (seq.length < 2) {
                            setStatus("error", "Choose at least 2 sections to split into.");
                            importBtn.disabled = true;
                            return;
                        }
                        if (seq.length > barsNum) {
                            setStatus("error", `Too many sections (${seq.length}) for ${barsNum} bar${barsNum === 1 ? "" : "s"} — remove some sections.`);
                            importBtn.disabled = true;
                            return;
                        }
                        const base = Math.floor(barsNum / seq.length);
                        const extra = barsNum % seq.length;
                        const dist = seq.map((_, i) => base + (i < extra ? 1 : 0));
                        setStatus("ok", `Will split ${barsNum} bar${barsNum === 1 ? "" : "s"} into ${seq.length} sections (${dist.join(" / ")} bars).`);
                        importBtn.disabled = false;
                    } else {
                        setStatus("ok", canSplit ? "Will import as a single section." : "Ready to import.");
                        importBtn.disabled = false;
                    }
                };
                box.append(statusEl, footer);

                cancelBtn.onclick = close;
                importBtn.onclick = async () => {
                    const splitLabels = (canSplit && splitChk?.checked) ? seq.slice() : null;
                    if (splitLabels && (splitLabels.length < 2 || splitLabels.length > barsNum)) return;
                    const targetSlot = targetPicker.getValue();
                    const targetLabel = targetSlot === "main" ? "Main" : `audio_abc_${targetSlot}`;
                    let finalText = rawText;
                    let finalSections = sectionsNum;
                    let finalBars = barsNum;
                    if (splitLabels) {
                        importBtn.disabled = true;
                        importBtn.textContent = "⏳ Splitting...";
                        setStatus("info", "Splitting ABC into sections...");
                        try {
                            const resp = await api.fetchApi("/sheetsage2_abc_editor/split_abc_sections", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ abc_text: rawText, labels: splitLabels }),
                            });
                            let data = {};
                            try { data = await resp.json(); } catch (_) {}
                            if (!resp.ok || !data?.abc_text) {
                                setStatus("error", "✕ " + (data?.error || "Could not split ABC sections."));
                                importBtn.disabled = false;
                                importBtn.textContent = "✓ Import ABC";
                                return;
                            }
                            finalText = data.abc_text;
                            finalSections = Number(data.sections) || splitLabels.length;
                            finalBars = Number(data.bars) || barsNum;
                        } catch (err) {
                            setStatus("error", "✕ Split request failed: " + (err?.message || err));
                            importBtn.disabled = false;
                            importBtn.textContent = "✓ Import ABC";
                            return;
                        }
                    }
                    displayAbcStatus[targetSlot] = {
                        kind: "ok",
                        text: `✓ Imported ABC from ${filename} (${finalSections} section${finalSections === 1 ? "" : "s"}, ${finalBars} bar${finalBars === 1 ? "" : "s"}) — loaded into ${targetLabel}.`,
                    };
                    close();
                    loadPastedAbc(finalText, targetSlot);
                };
                updateImportStatus();
            };

            const checkAbcStrict = async (abcText, clipMode = false) => {
                try {
                    const resp = await api.fetchApi("/sheetsage2_abc_editor/parse_clip_abc", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ abc_text: String(abcText || ""), clip_mode: Boolean(clipMode) }),
                    });
                    let data = {};
                    try { data = await resp.json(); } catch (_) {}
                    if (!resp.ok || !data?.valid) {
                        return { valid: false, error: data?.error || "ABC strict check failed." };
                    }
                    return data;
                } catch (err) {
                    return { valid: false, error: String(err?.message || err) };
                }
            };

            const importAbcFile = () => {
                const inp = document.createElement("input");
                inp.type = "file";
                inp.accept = ".abc,.txt,text/plain";
                inp.onchange = async () => {
                    const file = inp.files?.[0];
                    if (!file) return;
                    let rawText = "";
                    try {
                        rawText = String(await file.text() || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
                    } catch (err) {
                        alert("Could not read ABC file: " + (err?.message || err));
                        return;
                    }
                    if (!rawText) {
                        alert("The selected ABC/text file is empty.");
                        return;
                    }
                    try {
                        const resp = await api.fetchApi("/sheetsage2_abc_editor/validate_abc", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ abc_text: rawText }),
                        });
                        let data = {};
                        try { data = await resp.json(); } catch (_) {}
                        if (!resp.ok || !data?.valid) {
                            alert("ABC validation failed:\n\n" + (data?.error || "Invalid ABC file."));
                            return;
                        }
                        let strictData = null;
                        try {
                            const sResp = await api.fetchApi("/sheetsage2_abc_editor/parse_clip_abc", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ abc_text: rawText, clip_mode: false }),
                            });
                            let sData = {};
                            try { sData = await sResp.json(); } catch (_) {}
                            if (!sResp.ok || !sData?.valid) {
                                alert("ABC strict check failed:\n\n" + (sData?.error || "Could not analyze ABC."));
                                return;
                            }
                            strictData = sData;
                        } catch (strictErr) {
                            alert("ABC strict check request failed: " + (strictErr?.message || strictErr));
                            return;
                        }
                        const mismatches = Array.isArray(strictData?.mismatches) ? strictData.mismatches : [];
                        let importText = rawText;
                        let importValidation = data;
                        if (mismatches.length) {
                            let normalizeResult = null;
                            try {
                                const nResp = await api.fetchApi("/sheetsage2_abc_editor/normalize_abc_import", {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ abc_text: rawText, clip_mode: false }),
                                });
                                let nData = {};
                                try { nData = await nResp.json(); } catch (_) {}
                                if (nResp.ok && nData?.valid !== false) normalizeResult = nData;
                            } catch (normErr) {
                                console.warn("ABC normalize preview failed:", normErr);
                            }
                            const action = await showAbcMismatchDialog({
                                title: `Import ABC — ${file.name}`,
                                summary: `${mismatches.length} non-conforming item(s) found outside the SheetSage2 / Yue2 / ACE Flash v1-safe ABC subset.`,
                                mismatches,
                                actionLabel: "Import anyway (best-effort)",
                                cancelLabel: "Cancel",
                                normalizeResult,
                            });
                            if (action === "cancel") return;
                            if (action === "normalize") {
                                if (!normalizeResult?.abc_text || normalizeResult.valid === false) {
                                    alert("Could not normalize ABC for import.");
                                    return;
                                }
                                importText = normalizeResult.abc_text;
                                importValidation = {
                                    valid: true,
                                    sections: normalizeResult.sections,
                                    bars: normalizeResult.bars,
                                    title: normalizeResult.title,
                                    bpm: normalizeResult.bpm,
                                    key: normalizeResult.key,
                                    warnings: normalizeResult.warnings || [],
                                };
                            }
                        }
                        openAbcImportModal({ rawText: importText, filename: file.name, validation: importValidation });
                    } catch (err) {
                        alert("Import ABC error: " + (err?.message || err));
                    }
                };
                inp.click();
            };

            const exportAbc = () => {
                const sources = listWholeAbcSources({
                    payload: cachedPayload || {},
                    mainSourceAbc: cachedAbcInputs?.main || state.manual_abc_inputs?.main || "",
                });
                const firstNonEmpty = sources.find((s) => s.text) || null;
                if (!firstNonEmpty) {
                    alert("No ABC content available yet — run Preview or queue the node once first.");
                    return;
                }
                const rawTitle = String(state.header?.title || cachedPayload?.title || "sheetsage2_arrangement").trim() || "sheetsage2_arrangement";
                const safeBase = rawTitle.replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_") || "sheetsage2_arrangement";
                const { box, close, hint } = createModalShell("💾 Export ABC", "");

                const srcSec = document.createElement("div");
                srcSec.className = "ss2-import-section";
                const srcTtl = document.createElement("div");
                srcTtl.className = "ss2-import-section-title";
                srcTtl.textContent = "ABC source";
                const srcRow = document.createElement("div");
                srcRow.className = "ss2-import-radio-row";
                const sourceSel = document.createElement("select");
                sourceSel.className = "ss2-select";
                sourceSel.style.cssText = "width:auto;max-width:100%;font-size:11px;";
                sourceSel.title = "Choose which ABC content to export: arranged DAW output, pure stems, or loaded Main source";
                for (const src of sources) {
                    const o = document.createElement("option");
                    o.value = src.key;
                    o.textContent = `${src.label}${src.text ? "" : " (empty)"}`;
                    o.disabled = !src.text;
                    if (src.key === firstNonEmpty.key) o.selected = true;
                    sourceSel.appendChild(o);
                }
                const strictStatus = document.createElement("div");
                strictStatus.className = "ss2-import-radio-note";
                strictStatus.style.whiteSpace = "normal";
                strictStatus.textContent = "Strict check: —";
                strictStatus.title = "Non-blocking check against the strict SheetSage2 / Yue2 / ACE Flash v1-safe ABC subset";
                sourceSel.value = firstNonEmpty.key;
                srcRow.appendChild(sourceSel);
                srcSec.append(srcTtl, srcRow, strictStatus);

                const extSec = document.createElement("div");
                extSec.className = "ss2-import-section";
                const extTtl = document.createElement("div");
                extTtl.className = "ss2-import-section-title";
                extTtl.textContent = "File extension";
                const row = document.createElement("div");
                row.className = "ss2-import-radio-row";
                const group = `ss2-export-ext-${Date.now()}`;
                const mkExt = (value, labelText, checked) => {
                    const lbl = document.createElement("label");
                    const input = document.createElement("input");
                    input.type = "radio"; input.name = group; input.value = value; input.checked = checked;
                    const span = document.createElement("span");
                    span.textContent = labelText;
                    lbl.append(input, span);
                    row.appendChild(lbl);
                    return input;
                };
                const abcRadio = mkExt("abc", ".abc (ABC notation file)", true);
                const txtRadio = mkExt("txt", ".txt (plain text file)", false);
                extSec.append(extTtl, row);

                const nameSec = document.createElement("div");
                nameSec.className = "ss2-import-section";
                const nameTtl = document.createElement("div");
                nameTtl.className = "ss2-import-section-title";
                nameTtl.textContent = "Filename preview";
                const nameEl = document.createElement("div");
                nameEl.className = "ss2-export-name";
                nameSec.append(nameTtl, nameEl);
                box.append(srcSec, extSec, nameSec);

                const footer = document.createElement("div");
                footer.className = "ss2-lyrics-modal-footer";
                const copyBtn = document.createElement("button");
                copyBtn.type = "button"; copyBtn.className = "ss2-btn"; copyBtn.textContent = "📋 Copy ABC";
                copyBtn.title = "Copy the selected ABC source to the clipboard";
                copyBtn.style.marginRight = "auto";
                const cancelBtn = document.createElement("button");
                cancelBtn.type = "button"; cancelBtn.className = "ss2-btn"; cancelBtn.textContent = "Cancel";
                const exportBtn = document.createElement("button");
                exportBtn.type = "button"; exportBtn.className = "ss2-btn primary"; exportBtn.textContent = "💾 Export ABC";
                footer.append(copyBtn, cancelBtn, exportBtn);
                box.appendChild(footer);

                const getSelectedSource = () => sources.find((s) => s.key === sourceSel.value) || firstNonEmpty;
                let strictCheckSeq = 0;
                const refreshStrictStatus = async () => {
                    const src = getSelectedSource();
                    const text = src?.text || "";
                    const seq = ++strictCheckSeq;
                    if (!text) {
                        strictStatus.textContent = "Strict check: —";
                        strictStatus.style.color = "#94a3b8";
                        strictStatus.title = "";
                        return;
                    }
                    strictStatus.textContent = "⏳ Checking strict compatibility...";
                    strictStatus.style.color = "#93c5fd";
                    strictStatus.title = "";
                    try {
                        const res = await checkAbcStrict(text, false);
                        if (seq !== strictCheckSeq) return;
                        if (!res || res.valid === false) throw new Error(res?.error || "ABC check failed.");
                        const mismatches = Array.isArray(res.mismatches) ? res.mismatches : [];
                        if (res.strict_ok) {
                            strictStatus.textContent = "✓ Strict-safe for SheetSage2 / Yue2 / ACE Flash v1";
                            strictStatus.style.color = "#86efac";
                            strictStatus.title = "No non-conforming notation detected.";
                        } else {
                            strictStatus.textContent = `⚠ ${mismatches.length} non-conforming strict item${mismatches.length === 1 ? "" : "s"} — export still allowed`;
                            strictStatus.style.color = "#fcd34d";
                            strictStatus.title = mismatches.slice(0, 10).map((m) => `• ${typeof m === "string" ? m : (m?.message || m?.code || "")}`).join("\n") +
                                (mismatches.length > 10 ? `\n… and ${mismatches.length - 10} more` : "");
                        }
                    } catch (err) {
                        if (seq !== strictCheckSeq) return;
                        strictStatus.textContent = "⚠ Strict check unavailable: " + String(err?.message || err);
                        strictStatus.style.color = "#fca5a5";
                        strictStatus.title = String(err?.message || err);
                    }
                };
                const updateDetails = () => {
                    const src = getSelectedSource();
                    const text = src?.text || "";
                    const suffix = src?.suffix || "";
                    const ext = abcRadio.checked ? "abc" : "txt";
                    hint.textContent = `${src?.label || "ABC"} · ${text ? `${text.split("\n").length} lines · ${text.length} characters` : "empty"}`;
                    nameEl.textContent = `${safeBase}${suffix}.${ext}`;
                    copyBtn.disabled = !text;
                    exportBtn.disabled = !text;
                };
                sourceSel.onchange = () => { updateDetails(); refreshStrictStatus(); };
                abcRadio.onchange = updateDetails;
                txtRadio.onchange = updateDetails;
                updateDetails();
                refreshStrictStatus();

                cancelBtn.onclick = close;
                copyBtn.onclick = async () => {
                    const src = getSelectedSource();
                    const text = src?.text || "";
                    if (!text) return;
                    let ok = false;
                    try {
                        if (navigator.clipboard?.writeText) {
                            await navigator.clipboard.writeText(text);
                            ok = true;
                        }
                    } catch (_) {}
                    if (!ok) {
                        try {
                            const ta = document.createElement("textarea");
                            ta.value = text;
                            ta.style.position = "fixed";
                            ta.style.left = "-9999px";
                            document.body.appendChild(ta);
                            ta.select();
                            ok = document.execCommand("copy");
                            ta.remove();
                        } catch (_) {}
                    }
                    if (ok) {
                        copyBtn.textContent = "✓ Copied";
                        setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = "📋 Copy ABC"; }, 1000);
                    } else {
                        alert("Could not copy ABC to the clipboard.");
                    }
                };
                exportBtn.onclick = () => {
                    const src = getSelectedSource();
                    const text = src?.text || "";
                    if (!text) return;
                    const ext = abcRadio.checked ? "abc" : "txt";
                    const blob = new Blob([text.endsWith("\n") ? text : text + "\n"], { type: "text/plain;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${safeBase}${src.suffix || ""}.${ext}`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                    close();
                };
            };

            const exportMidi = async () => {
                const hasAbc = Object.values(cachedAbcInputs || {}).some((v) => v && v.trim());
                if (!hasAbc && !timelineHasCustomBars()) return;
                try {
                    const resp = await api.fetchApi("/sheetsage2_abc_editor/export_midi", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(buildRequestBody()),
                    });
                    if (resp.ok) {
                        const url = URL.createObjectURL(await resp.blob());
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${(state.header?.title || "sheetsage2_arrangement").replace(/\s+/g, "_")}.mid`;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        URL.revokeObjectURL(url);
                    }
                } catch (err) {
                    console.warn("MIDI export failed:", err);
                }
            };

            const flashSettings = (which, text) => {
                settingsFlash = { which, text };
                render();
                setTimeout(() => {
                    settingsFlash = null;
                    render();
                }, 1200);
            };

            const buildSettingsPreset = () => {
                const defHeader = defaultState().header;
                const headerCopy = {};
                for (const k of Object.keys(defHeader)) {
                    if (state.header && Object.prototype.hasOwnProperty.call(state.header, k)) {
                        headerCopy[k] = state.header[k];
                    }
                }
                return {
                    format: "sheetsage2_abc_editor_settings",
                    version: 1,
                    saved_at: new Date().toISOString(),
                    settings: {
                        header: headerCopy,
                        layout: {
                            order: [...(state.layout?.order || [])],
                            open: { ...(state.layout?.open || {}) },
                            selected: { ...(state.layout?.selected || {}) },
                        },
                        seed_after_generate: state.seed_after_generate,
                        cache_mode: normalizeCacheMode(state.cache_mode),
                        daw_preset_pick: dawPresetPick,
                        daw_custom_chords: dawCustomChords,
                    },
                };
            };

            const saveSettings = () => {
                try {
                    const preset = buildSettingsPreset();
                    const blob = new Blob([JSON.stringify(preset, null, 2)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "sheetsage2_abc_editor_settings.json";
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                    flashSettings("save", "✓ Saved");
                } catch (err) {
                    alert("Could not save settings: " + (err?.message || err));
                }
            };

            const applySettingsObject = (settings) => {
                if (!settings || typeof settings !== "object" || (!settings.header && !settings.layout)) {
                    throw new Error("File does not contain SheetSage2 ABC Editor settings.");
                }
                const defHdr = defaultState().header;
                const incomingHdr = (settings.header && typeof settings.header === "object") ? settings.header : {};
                const nextHdr = { ...defHdr };
                for (const k of Object.keys(defHdr)) {
                    if (Object.prototype.hasOwnProperty.call(incomingHdr, k) && incomingHdr[k] !== undefined && incomingHdr[k] !== null) {
                        nextHdr[k] = incomingHdr[k];
                    }
                }
                state.header = nextHdr;
                migrateLegacyHeaderFields(state.header, incomingHdr);
                normalizeNoteMergeHeaderFields(state.header);
                const incomingLayout = (settings.layout && typeof settings.layout === "object") ? settings.layout : {};
                state.layout = normalizeLayout({
                    order: incomingLayout.order,
                    open: incomingLayout.open,
                    selected: incomingLayout.selected,
                });
                state.seed_after_generate = SEED_CONTROL_OPTIONS.includes(settings.seed_after_generate)
                    ? settings.seed_after_generate
                    : defaultState().seed_after_generate;
                state.cache_mode = normalizeCacheMode(settings.cache_mode);
                dawPresetPick = typeof settings.daw_preset_pick === "string" ? settings.daw_preset_pick : "none";
                dawCustomChords = typeof settings.daw_custom_chords === "string" ? settings.daw_custom_chords : "";

                // Settings-only load: keep timeline, manual ABC inputs, audio hashes/signature untouched.
                syncSeedControlWidget();
                synth.setInstrument(state.header.preview_instrument || "piano");
                syncWidget();
                render();
                fetchCacheStatus();
                runLivePreview();
            };

            const loadSettings = () => {
                const inp = document.createElement("input");
                inp.type = "file";
                inp.accept = ".json,application/json";
                inp.onchange = async () => {
                    const file = inp.files?.[0];
                    if (!file) return;
                    try {
                        const parsed = JSON.parse(await file.text());
                        const settings = (parsed && typeof parsed === "object" && parsed.settings && typeof parsed.settings === "object")
                            ? parsed.settings
                            : parsed;
                        applySettingsObject(settings);
                        flashSettings("load", "✓ Loaded");
                    } catch (err) {
                        alert("Could not load settings: " + (err?.message || err));
                    }
                };
                inp.click();
            };

            const openMidiImportModal = ({ filename, midiB64, inspect }) => {
                const info = inspect || {};
                const midiNoteName = (m) => {
                    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
                    const n = Number(m);
                    if (!Number.isFinite(n)) return "?";
                    return `${names[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
                };
                const displayTitle = info.title || info.fallback_title || filename.replace(/\.(mid|midi)$/i, "");
                const { box, close } = createModalShell(
                    `📂 Import MIDI — ${filename}`,
                    `${displayTitle} · ${info.bars || "?"} bars · ${info.meter || "4/4"} · Key ${info.key || "?"} · ${info.bpm || "?"} BPM · ${info.track_count || (info.tracks?.length || 0)} track(s)`
                );

                const statusEl = document.createElement("div");
                statusEl.className = "ss2-lyrics-modal-status";
                const setStatus = (kind, text) => {
                    statusEl.textContent = text || "";
                    statusEl.style.color = kind === "error" ? "#fca5a5" : kind === "ok" ? "#86efac" : "#93c5fd";
                };

                const tracksSec = document.createElement("div");
                tracksSec.className = "ss2-import-section";
                const tracksTtl = document.createElement("div");
                tracksTtl.className = "ss2-import-section-title";
                tracksTtl.textContent = "Tracks — choose tracks and assign lanes";
                const list = document.createElement("div");
                list.className = "ss2-midi-track-list";
                const rows = [];
                const usedRoles = new Set();
                for (const tr of (info.tracks || [])) {
                    const row = document.createElement("div");
                    row.className = "ss2-midi-track-row";
                    const chk = document.createElement("input");
                    chk.type = "checkbox";
                    const nameEl = document.createElement("div");
                    nameEl.className = "ss2-midi-track-name";
                    nameEl.textContent = tr.name || `Track ${Number(tr.idx) + 1}`;
                    nameEl.title = tr.role_reason || "";
                    const metaEl = document.createElement("div");
                    metaEl.className = "ss2-midi-track-meta";
                    const chStr = (tr.channels || []).length ? tr.channels.map((c) => Number(c) + 1).join(",") : "—";
                    const metaParts = [
                        `${tr.note_count || 0} notes`,
                        tr.percussion_note_count ? `🥁 ${tr.percussion_note_count} perc` : null,
                        `ch ${chStr}`,
                    ];
                    if (tr.note_count && tr.pitch_min != null && tr.pitch_max != null) {
                        metaParts.push(`range ${midiNoteName(tr.pitch_min)}–${midiNoteName(tr.pitch_max)}`);
                        metaParts.push(`poly ~${tr.avg_polyphony ?? "?"}`);
                    }
                    metaEl.textContent = metaParts.filter(Boolean).join(" · ");
                    const roleSel = document.createElement("select");
                    roleSel.className = "ss2-select";
                    for (const [val, lbl] of [["ignore", "Ignore"], ["ins", "Instrumental"], ["chords", "Chords"], ["vocal", "Vocal"]]) {
                        const o = document.createElement("option");
                        o.value = val;
                        o.textContent = lbl;
                        roleSel.appendChild(o);
                    }
                    const hasNotes = Number(tr.note_count) > 0;
                    let initRole = tr.suggested_role || (hasNotes ? "ins" : "ignore");
                    if (!hasNotes) initRole = "ignore";
                    const checked = hasNotes && initRole !== "ignore" && !usedRoles.has(initRole);
                    if (checked) usedRoles.add(initRole);
                    chk.checked = checked;
                    chk.disabled = !hasNotes;
                    roleSel.value = initRole;
                    roleSel.title = tr.role_reason || "";
                    row.title = tr.role_reason || "";
                    const rowObj = { idx: Number(tr.idx), track: tr, chk, roleSel, row };
                    chk.onchange = () => {
                        if (chk.checked && roleSel.value === "ignore" && hasNotes) {
                            const sug = tr.suggested_role && tr.suggested_role !== "ignore" ? tr.suggested_role : "ins";
                            roleSel.value = sug;
                        }
                        updateMidiStatus();
                    };
                    roleSel.onchange = () => updateMidiStatus();
                    row.append(chk, nameEl, metaEl, roleSel);
                    list.appendChild(row);
                    rows.push(rowObj);
                }
                tracksSec.append(tracksTtl, list);
                box.appendChild(tracksSec);

                const optsSec = document.createElement("div");
                optsSec.className = "ss2-import-section";
                const optsTtl = document.createElement("div");
                optsTtl.className = "ss2-import-section-title";
                optsTtl.textContent = "Import mode";
                const modeName = `ss2-midi-mode-${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
                const mkMode = (value, titleText, descText, checked) => {
                    const lbl = document.createElement("label");
                    lbl.className = "ss2-import-mode-opt";
                    const input = document.createElement("input");
                    input.type = "radio"; input.name = modeName; input.value = value; input.checked = checked;
                    const txt = document.createElement("span");
                    const strong = document.createElement("strong");
                    strong.textContent = titleText;
                    txt.append(strong, document.createTextNode(" — " + descText));
                    lbl.append(input, txt);
                    optsSec.appendChild(lbl);
                    return input;
                };
                const preserveRadio = mkMode(
                    "separate",
                    "Preserve separation (recommended)",
                    "keep selected tracks in separate Instrumental / Chords / Vocal lanes (max one track per lane).",
                    true
                );
                const mergeRadio = mkMode(
                    "merge",
                    "Merge selected tracks into Instrumental",
                    "combine all selected tracks into one Instrumental melody line (intentional blend, useful for multi-part instruments).",
                    false
                );
                const inferLbl = document.createElement("label");
                inferLbl.className = "ss2-import-check";
                const inferChk = document.createElement("input");
                inferChk.type = "checkbox";
                inferChk.checked = true;
                const inferTxt = document.createElement("span");
                inferTxt.textContent = "Infer chord symbols from selected notes when no Chords track is assigned";
                inferLbl.append(inferChk, inferTxt);
                optsSec.appendChild(inferLbl);
                box.appendChild(optsSec);

                const getMode = () => (mergeRadio.checked ? "merge" : "separate");
                const targetPicker = renderImportTargetPicker();
                box.appendChild(targetPicker.el);

                const footer = document.createElement("div");
                footer.className = "ss2-lyrics-modal-footer";
                const cancelBtn = document.createElement("button");
                cancelBtn.type = "button"; cancelBtn.className = "ss2-btn"; cancelBtn.textContent = "Cancel";
                const importBtn = document.createElement("button");
                importBtn.type = "button"; importBtn.className = "ss2-btn primary"; importBtn.textContent = "✓ Import MIDI";
                footer.append(cancelBtn, importBtn);
                box.append(statusEl, footer);

                const ROLE_LABELS = { ins: "Instrumental", chords: "Chords", vocal: "Vocal" };
                const updateMidiStatus = () => {
                    const mode = getMode();
                    for (const r of rows) {
                        const hasNotes = Number(r.track.note_count) > 0;
                        r.roleSel.disabled = !r.chk.checked || mode === "merge" || !hasNotes;
                    }
                    const selected = rows.filter((r) => r.chk.checked);
                    if (!selected.length) {
                        setStatus("error", "Select at least one track to import.");
                        importBtn.disabled = true;
                        return;
                    }
                    if (mode === "merge") {
                        setStatus("ok", `Will merge ${selected.length} selected track${selected.length === 1 ? "" : "s"} into Instrumental${inferChk.checked ? " and infer chord symbols." : " (no chord symbols)."}`);
                        importBtn.disabled = false;
                        return;
                    }
                    const assigned = selected.filter((r) => r.roleSel.value !== "ignore");
                    if (!assigned.length) {
                        setStatus("error", "Selected track(s) have role Ignore — choose Instrumental / Chords / Vocal or uncheck them.");
                        importBtn.disabled = true;
                        return;
                    }
                    const counts = {};
                    for (const r of assigned) counts[r.roleSel.value] = (counts[r.roleSel.value] || 0) + 1;
                    const dups = Object.entries(counts).filter(([, n]) => n > 1).map(([k]) => ROLE_LABELS[k] || k);
                    if (dups.length) {
                        setStatus("error", `Preserve separation allows one track per lane — duplicate lane${dups.length === 1 ? "" : "s"}: ${dups.join(", ")}. Change roles, uncheck duplicates, or switch to Merge mode.`);
                        importBtn.disabled = true;
                        return;
                    }
                    const laneDesc = assigned.map((r) => `${ROLE_LABELS[r.roleSel.value]} ← ${r.track.name || `Track ${r.idx + 1}`}`).join(" · ");
                    const chordNote = counts.chords
                        ? "Chord symbols will come from the Chords track."
                        : (inferChk.checked ? "Chord symbols will be inferred from selected notes." : "No chord symbols.");
                    setStatus("ok", `Will import: ${laneDesc}. ${chordNote}`);
                    importBtn.disabled = false;
                };
                for (const radio of [preserveRadio, mergeRadio]) radio.onchange = updateMidiStatus;
                inferChk.onchange = updateMidiStatus;

                cancelBtn.onclick = close;
                importBtn.onclick = async () => {
                    const mode = getMode();
                    const selected = rows.filter((r) => r.chk.checked);
                    const tracksPayload = mode === "merge"
                        ? selected.map((r) => ({ idx: r.idx, role: "ins" }))
                        : selected.filter((r) => r.roleSel.value !== "ignore").map((r) => ({ idx: r.idx, role: r.roleSel.value }));
                    if (!tracksPayload.length) return;
                    const targetSlot = targetPicker.getValue();
                    const targetLabel = targetSlot === "main" ? "Main" : `audio_abc_${targetSlot}`;
                    importBtn.disabled = true;
                    importBtn.textContent = "⏳ Importing...";
                    setStatus("info", "Importing MIDI...");
                    try {
                        const resp = await api.fetchApi("/sheetsage2_abc_editor/import_midi", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                midi_b64: midiB64,
                                filename,
                                options: {
                                    merge_mode: mode,
                                    infer_chords: Boolean(inferChk.checked),
                                    tracks: tracksPayload,
                                },
                            }),
                        });
                        let data = {};
                        try { data = await resp.json(); } catch (_) {}
                        if (!resp.ok || !data?.abc_text) {
                            setStatus("error", "✕ " + (data?.error || "Could not import MIDI file."));
                            importBtn.disabled = false;
                            importBtn.textContent = "✓ Import MIDI";
                            return;
                        }
                        displayAbcStatus[targetSlot] = {
                            kind: "ok",
                            text: `✓ Imported MIDI "${filename}" (${data.bars} bar${data.bars === 1 ? "" : "s"}, Key ${data.key}, ${data.bpm} BPM) — loaded into ${targetLabel}.`,
                        };
                        close();
                        loadPastedAbc(data.abc_text, targetSlot);
                    } catch (err) {
                        setStatus("error", "✕ Import request failed: " + (err?.message || err));
                        importBtn.disabled = false;
                        importBtn.textContent = "✓ Import MIDI";
                    }
                };
                updateMidiStatus();
            };

            const importMidiFile = () => {
                const inp = document.createElement("input");
                inp.type = "file";
                inp.accept = ".mid,.midi,audio/midi,audio/x-midi";
                inp.onchange = async () => {
                    const file = inp.files?.[0];
                    if (!file) return;
                    try {
                        const bytes = new Uint8Array(await file.arrayBuffer());
                        let bin = "";
                        const chunkSize = 0x8000;
                        for (let i = 0; i < bytes.length; i += chunkSize) {
                            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                        }
                        const midiB64 = btoa(bin);
                        const resp = await api.fetchApi("/sheetsage2_abc_editor/inspect_midi", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ midi_b64: midiB64, filename: file.name }),
                        });
                        let info = {};
                        try { info = await resp.json(); } catch (_) {}
                        if (!resp.ok || !Array.isArray(info?.tracks)) {
                            alert(info?.error || "Could not inspect MIDI file.");
                            return;
                        }
                        openMidiImportModal({ filename: file.name, midiB64, inspect: info });
                    } catch (err) {
                        alert("MIDI import error: " + (err?.message || err));
                    }
                };
                inp.click();
            };

            const getSelectedIndicesInSelectionOrder = () => {
                const pairs = [];
                state.timeline.forEach((c, i) => {
                    if (c.selected) pairs.push({ idx: i, order: Number(c.sel_order || i + 1) });
                });
                pairs.sort((a, b) => a.order - b.order);
                return pairs.map((p) => p.idx);
            };

            const getTargetClipsIndices = () => {
                const sel = getSelectedIndicesInSelectionOrder();
                return sel.length > 0 ? sel : state.timeline.map((_, i) => i);
            };

            const renderPanelControlsBar = () => {
                const bar = document.createElement("div");
                bar.className = "ss2-panel-ctrl-bar";

                const title = document.createElement("span");
                title.className = "ss2-panel-ctrl-title";
                title.textContent = "⊞ Panel Controls";
                bar.appendChild(title);

                const btns = document.createElement("div");
                btns.className = "ss2-panel-ctrl-btns";

                const mkCtrl = (txt, tip, fn, disabled = false) => {
                    const b = document.createElement("button");
                    b.className = "ss2-btn tiny";
                    b.textContent = txt;
                    b.title = tip;
                    b.disabled = disabled;
                    b.onclick = fn;
                    return b;
                };

                const defLayout = defaultLayout();
                const allSelected = DEFAULT_SECTION_ORDER.every((id) => Boolean(state.layout.selected?.[id]));
                const noneSelected = DEFAULT_SECTION_ORDER.every((id) => !state.layout.selected?.[id]);
                const selectedCollapsibleIds = COLLAPSIBLE_SECTION_IDS.filter((id) => Boolean(state.layout.selected?.[id]));
                const allSelectedExpanded = selectedCollapsibleIds.length > 0 && selectedCollapsibleIds.every((id) => Boolean(state.layout.open[id]));
                const allExpanded = COLLAPSIBLE_SECTION_IDS.every((id) => Boolean(state.layout.open[id]));
                const isDefaultOrder = state.layout.order.every((id, i) => id === DEFAULT_SECTION_ORDER[i]);
                const isDefaultOpen = COLLAPSIBLE_SECTION_IDS.every((id) => Boolean(state.layout.open[id]) === Boolean(defLayout.open[id]));
                const isDefaultSelected = DEFAULT_SECTION_ORDER.every((id) => Boolean(state.layout.selected?.[id]) === Boolean(defLayout.selected[id]));
                const isDefaultLayout = isDefaultOrder && isDefaultOpen && isDefaultSelected;

                btns.appendChild(mkCtrl(
                    "↺ Reset Panel Order",
                    "Restore default section order, expanded states, and selection",
                    () => {
                        state.layout.order = [...DEFAULT_SECTION_ORDER];
                        state.layout.open = { ...defLayout.open };
                        state.layout.selected = { ...defLayout.selected };
                        syncWidget(); render();
                    },
                    isDefaultLayout
                ));
                btns.appendChild(mkCtrl(
                    "☑ Select All",
                    "Select all sections",
                    () => {
                        for (const id of DEFAULT_SECTION_ORDER) state.layout.selected[id] = true;
                        syncWidget(); render();
                    },
                    allSelected
                ));
                btns.appendChild(mkCtrl(
                    "☐ Deselect All",
                    "Deselect all sections",
                    () => {
                        for (const id of DEFAULT_SECTION_ORDER) state.layout.selected[id] = false;
                        syncWidget(); render();
                    },
                    noneSelected
                ));
                btns.appendChild(mkCtrl(
                    allSelectedExpanded ? "▸ Collapse Selected" : "▾ Expand Selected",
                    allSelectedExpanded
                        ? "Collapse all selected collapsible sections"
                        : "Expand all selected collapsible sections",
                    () => {
                        const expand = !allSelectedExpanded;
                        for (const id of selectedCollapsibleIds) state.layout.open[id] = expand;
                        syncWidget(); render();
                    },
                    selectedCollapsibleIds.length === 0
                ));
                btns.appendChild(mkCtrl(
                    allExpanded ? "▸ Collapse All" : "▾ Expand All",
                    allExpanded ? "Collapse all collapsible sections" : "Expand all collapsible sections",
                    () => {
                        const expand = !allExpanded;
                        for (const id of COLLAPSIBLE_SECTION_IDS) state.layout.open[id] = expand;
                        syncWidget(); render();
                    }
                ));
                btns.appendChild(mkCtrl(
                    isExpandedFit ? "⇕ Contract View" : "⇕ Fit View",
                    isExpandedFit ? "Restore previous node height" : "Expand node view height to show all clips & drawers without scrolling",
                    () => toggleFitNode()
                ));

                bar.appendChild(btns);
                return bar;
            };

            const updateDawActiveClip = (secIdx) => {
                activePlayIdx = secIdx;
                root.querySelectorAll(".ss2-clip").forEach((c, idx) => c.classList.toggle("active-play", idx === secIdx));
            };
            const startDawPlayback = async () => {
                if (document.activeElement && root.contains(document.activeElement)) document.activeElement.blur();
                await runLivePreview();
                const pb = cachedPayload?.playback;
                const dur = Math.max(0, Number(pb?.duration_sec) || 0);
                let pos = Math.max(0, Number(dawSeekSec) || 0);
                if (pos >= dur - 1e-4) pos = 0;
                dawSeekSec = pos;
                const started = synth.play(
                    pb,
                    (secIdx) => updateDawActiveClip(secIdx),
                    () => {
                        dawSeekSec = 0;
                        updateDawActiveClip(-1);
                        render();
                    },
                    pos
                );
                if (started) render();
                return started;
            };
            const pauseDawPlayback = () => {
                if (!synth.isPlaying) return;
                synth.pause();
                dawSeekSec = synth.getCurrentTime();
            };
            const resumeDawPlayback = () => {
                if (!synth.isPaused) return;
                synth.resume();
            };
            const stopDawPlayback = () => {
                synth.stop();
                dawSeekSec = 0;
                updateDawActiveClip(-1);
            };
            const setDawSeekSec = (sec) => {
                dawSeekSec = Math.max(0, Number(sec) || 0);
            };
            const seekDawPlayback = (sec) => {
                const total = Math.max(0, Number(cachedPayload?.playback?.duration_sec ?? cachedPayload?.stats?.duration_sec ?? 0));
                const clamped = Math.max(0, Math.min(total, Number(sec) || 0));
                dawSeekSec = clamped;
                if (synth.isPlaying || synth.isPaused) synth.seek(clamped);
                return clamped;
            };

            const render = () => {
                const prevScroll = root.querySelector(":scope > .ss2-sections-scroll");
                if (prevScroll) lastSectionsScroll = prevScroll.scrollTop;
                const savedSectionsScroll = lastSectionsScroll;

                root.innerHTML = "";
                const stats = cachedPayload?.stats || {};
                const selOrderList = getSelectedIndicesInSelectionOrder();
                const selectedCount = selOrderList.length;
                let inputToRefocus = null;

                // Only append inputs that are actually connected appear in the "ABC from inputs" panel.
                const connectedAudioAppendSlots = [];
                if (Array.isArray(node.inputs)) {
                    for (let k = 1; k <= 9; k++) {
                        const inp = node.inputs.find((x) => x.name === `audio_abc_append_${k}`);
                        if (inp && inp.link != null) connectedAudioAppendSlots.push(`append_${k}`);
                    }
                }

                const ctx = {
                    state,
                    stats,
                    sources: cachedPayload?.sources || {},
                    outputAbc: cachedPayload?.output_abc || "",
                    instLyrics: cachedPayload?.inst_lyrics || "",
                    parseCombo: String(state.header?.parse_combo || "all"),
                    noteMergeActive: String(state.header?.note_merge_mode || "off") !== "off",
                    lyricsInputActive: Boolean(state.lyrics_input_active),
                    hasLyricsSections: getLyricsInputSections().length > 0,
                    hasMainSourceSections: Boolean(cachedPayload?.sources?.main?.sections?.length),
                    randomizeRules: state.randomize_rules === "wild" ? "wild" : "structured",
                    setRandomizeRules,
                    curMode: String(getWidgetVal("abc_input_transcription_mode", "melody")),
                    tCache: stats.transcription_cache || null,
                    cachedAudioHashes,
                    cacheEntryCount,
                    cacheMode: normalizeCacheMode(state.cache_mode),
                    userPresets,
                    dawPresetPick,
                    dawCustomChords,
                    showPasteDrawer,
                    showDawAbcDrawer,
                    showCacheDrawer,
                    showLyricsDrawer,
                    showInstAbcDrawer,
                    showChordsAbcDrawer,
                    showVocalAbcDrawer,
                    seedValue: getSeedValue(),
                    seedControlMode: getSeedControlMode(),
                    isExpandedFit,
                    activePlayIdx,
                    openSplitClipId,
                    lastFocusTarget,
                    selOrderList,
                    selectedCount,
                    scopeLabel: selectedCount > 0 ? `Selected (${selectedCount})` : "All",
                    undoCount: undoStack.length,
                    redoCount: redoStack.length,
                    synth,
                    enableAutoSelect,
                    getGlobalRemixPct,
                    getTargetClipsIndices,
                    getClipBarInfo,
                    setSeedValue, setSeedControlMode, randomizeSeed,
                    setCacheMode,
                    pushUndo, performUndo, performRedo, runLivePreview, syncWidget,
                    resetToOriginalMain,
                    resetTimelineOnly: () => { pushUndo(); state.timeline = []; state.timeline_cleared = false; state.sources_sig = ""; runLivePreview(); },
                    togglePasteDrawer: () => {
                        showPasteDrawer = !showPasteDrawer;
                        if (showPasteDrawer) {
                            manualAbcDrafts = {};
                            displayAbcStatus = {};
                        }
                        render();
                    },
                    toggleDawAbcDrawer: () => { showDawAbcDrawer = !showDawAbcDrawer; render(); },
                    toggleCacheDrawer: () => { showCacheDrawer = !showCacheDrawer; render(); },
                    toggleLyricsDrawer: () => { showLyricsDrawer = !showLyricsDrawer; render(); },
                    toggleInstAbcDrawer: () => { showInstAbcDrawer = !showInstAbcDrawer; render(); },
                    toggleChordsAbcDrawer: () => { showChordsAbcDrawer = !showChordsAbcDrawer; render(); },
                    toggleVocalAbcDrawer: () => { showVocalAbcDrawer = !showVocalAbcDrawer; render(); },
                    saveSettings, loadSettings, settingsFlash,
                    importAbcFile, exportAbc, importMidiFile, exportMidi, clearAbcCache, toggleFitNode,
                    setDawPresetPick: (v) => { dawPresetPick = v; render(); },
                    setDawCustomChords: (v) => { dawCustomChords = v; },
                    setUserPresets: (u) => { userPresets = u; render(); },
                    setOpenSplitClipId: (v) => { openSplitClipId = v; render(); },
                    setLastFocusTarget: (v) => { lastFocusTarget = v; },
                    mergeClipsByIndices, openClipPianoRoll, addGeneratedEndingClip, addBlankClip,
                    shuffleClipTitles, shuffleClipPositions, shuffleBothClipsAndTitles, shuffleVoiceEvents, shuffleEverything,
                    randomizeTitles, randomizeClipsSetup, randomizeBoth, randomizeAllChaos, randomizeClipContents,
                    orderTimelineByMain, orderTimelineIntroToOutro, orderTimelineByBars,
                    orderTitlesByMain, orderTitlesIntroToOutro, orderTitlesByLyricsInput,
                    playback: cachedPayload?.playback || null,
                    startDawPlayback, pauseDawPlayback, resumeDawPlayback, stopDawPlayback,
                    seekDawPlayback, setDawSeekSec, getDawSeekSec: () => dawSeekSec,
                    selectAllClips: () => { state.timeline.forEach((c) => { c.selected = true; c.sel_order = ++selOrderCounter; }); render(); },
                    clearClipSelection: () => { state.timeline.forEach((c) => { c.selected = false; c.sel_order = 0; }); render(); },
                    toggleClipSelect: (clip, checked) => { clip.selected = checked; clip.sel_order = checked ? ++selOrderCounter : 0; render(); },
                    duplicateClips: (mirror) => {
                        pushUndo();
                        const idxs = mirror ? getTargetClipsIndices().reverse() : getTargetClipsIndices();
                        const clones = idxs.map((i, k) => {
                            const c = JSON.parse(JSON.stringify(state.timeline[i]));
                            c.id = `clip_${Date.now()}_${mirror ? "m" : ""}${k}_${Math.random().toString(36).slice(2, 5)}`;
                            if (mirror) {
                                if (Array.isArray(c.custom_bars) && c.custom_bars.length) { c.custom_bars = c.custom_bars.slice().reverse(); c.mirror = false; }
                                else c.mirror = !c.mirror;
                            }
                            c.selected = false; c.sel_order = 0;
                            return c;
                        });
                        state.timeline.push(...clones);
                        runLivePreview();
                    },
                    flipClips: () => {
                        pushUndo();
                        const idxs = getTargetClipsIndices();
                        const reversed = idxs.map((i) => state.timeline[i]).reverse();
                        reversed.forEach((c) => {
                            if (Array.isArray(c.custom_bars) && c.custom_bars.length) c.custom_bars = c.custom_bars.slice().reverse();
                            else c.mirror = !c.mirror;
                        });
                        idxs.forEach((origPos, k) => { state.timeline[origPos] = reversed[k]; });
                        runLivePreview();
                    },
                    deleteSelectedClips: () => {
                        pushUndo();
                        state.timeline = state.timeline.filter((c) => !c.selected);
                        if (state.timeline.length === 0) state.timeline_cleared = true;
                        runLivePreview();
                    },
                    splitClipAtBar: (clip, idx, splitAt) => {
                        pushUndo();
                        const leftClip = JSON.parse(JSON.stringify(clip));
                        const rightClip = JSON.parse(JSON.stringify(clip));
                        leftClip.id = `clip_${Date.now()}_L`; rightClip.id = `clip_${Date.now()}_R`;
                        leftClip.selected = false; rightClip.selected = false; leftClip.sel_order = 0; rightClip.sel_order = 0;
                        if (Array.isArray(clip.custom_bars) && clip.custom_bars.length >= 2) {
                            leftClip.custom_bars = clip.custom_bars.slice(0, splitAt);
                            rightClip.custom_bars = clip.custom_bars.slice(splitAt);
                        } else {
                            let acc = 0;
                            const leftSegs = [], rightSegs = [];
                            for (const seg of (clip.segments || [])) {
                                const segLen = Math.max(0, seg.end_bar - seg.start_bar);
                                if (acc + segLen <= splitAt) leftSegs.push({ ...seg });
                                else if (acc >= splitAt) rightSegs.push({ ...seg });
                                else {
                                    const cutInside = splitAt - acc;
                                    leftSegs.push({ ...seg, end_bar: seg.start_bar + cutInside });
                                    rightSegs.push({ ...seg, start_bar: seg.start_bar + cutInside });
                                }
                                acc += segLen;
                            }
                            leftClip.segments = leftSegs;
                            rightClip.segments = rightSegs;
                        }
                        state.timeline.splice(idx, 1, leftClip, rightClip);
                        openSplitClipId = null;
                        runLivePreview();
                    },
                    moveSection: (secId, delta) => {
                        const ord = state.layout.order;
                        const idx = ord.indexOf(secId);
                        const tgt = idx + delta;
                        if (idx === -1 || tgt < 0 || tgt >= ord.length) return;
                        [ord[idx], ord[tgt]] = [ord[tgt], ord[idx]];
                        syncWidget(); render();
                    },
                    reorderSectionTo: (srcId, targetId) => {
                        if (!srcId || !targetId || srcId === targetId) return;
                        const ord = state.layout.order;
                        const fromIdx = ord.indexOf(srcId);
                        const toIdx = ord.indexOf(targetId);
                        if (fromIdx === -1 || toIdx === -1) return;
                        const [moved] = ord.splice(fromIdx, 1);
                        ord.splice(toIdx, 0, moved);
                        syncWidget(); render();
                    },
                    toggleSectionSelect: (secId, checked) => {
                        state.layout.selected[secId] = Boolean(checked);
                        syncWidget(); render();
                    },
                    toggleSectionOpen: (secId) => { state.layout.open[secId] = !state.layout.open[secId]; syncWidget(); render(); },
                    onInputRefocus: (el) => { inputToRefocus = el; },
                };

                root.classList.toggle("ss2-fit-view", isExpandedFit);

                const appendSection = (container, secId, idx) => {
                    const el = buildSection(secId, idx, ctx);
                    if (!el) return;
                    el.dataset.secId = secId;
                    container.appendChild(el);
                    if (secId === "abc_controls") {
                        if (showPasteDrawer) {
                            const visibleSlots = ["main", ...connectedAudioAppendSlots];
                            const sourceBlocks = visibleSlots.map((slot) => {
                                const isMain = slot === "main";
                                const inputName = isMain ? "audio_abc_main" : `audio_abc_${slot}`;
                                const idxNum = isMain ? "" : slot.replace("append_", "");
                                const keycapDigits = { "1": "1️⃣", "2": "2️⃣", "3": "3️⃣", "4": "4️⃣", "5": "5️⃣", "6": "6️⃣", "7": "7️⃣", "8": "8️⃣", "9": "9️⃣" };
                                const title = isMain
                                    ? "⭐ ABC from audio_abc_main"
                                    : `${keycapDigits[idxNum] || "#"} ABC from ${inputName}`;
                                return {
                                    slot,
                                    title,
                                    draftAbc: Object.prototype.hasOwnProperty.call(manualAbcDrafts, slot)
                                        ? manualAbcDrafts[slot]
                                        : (cachedAbcInputs?.[slot] || ""),
                                    status: displayAbcStatus?.[slot] || null,
                                };
                            });
                            container.appendChild(renderManualPasteDrawer({
                                sources: sourceBlocks,
                                onDraftChange: (slot, v) => { manualAbcDrafts[slot] = v; },
                                onValidateAbc: (slot, txt) => validateManualAbc(slot, txt),
                                onCheckStrict: (txt) => checkAbcStrict(txt, false),
                            }));
                        }
                        if (showDawAbcDrawer) {
                            container.appendChild(renderDawAbcDrawer({
                                outputAbc: cachedPayload?.output_abc || "",
                                unitLength: String(state.header?.unit_length || "auto"),
                                onCheckStrict: (txt) => checkAbcStrict(txt, false),
                                onChangeUnitLength: (v) => {
                                    pushUndo();
                                    state.header.unit_length = v;
                                    runLivePreview();
                                },
                            }));
                        }
                        if (showCacheDrawer) {
                            container.appendChild(renderCacheDrawer({
                                cacheMode: normalizeCacheMode(state.cache_mode),
                                cacheCount: cacheEntryCount,
                                radioName: `ss2-cache-mode-${node.id ?? "node"}`,
                                onSetCacheMode: (m) => setCacheMode(m),
                                onClearCache: () => clearAbcCache(),
                            }));
                        }
                    }
                    if (secId === "instrumental_lock") {
                        if (showLyricsDrawer) {
                            container.appendChild(renderInstLyricsDrawer({
                                instLyrics: cachedPayload?.inst_lyrics || "",
                            }));
                        }
                        if (showInstAbcDrawer) {
                            container.appendChild(renderStemAbcDrawer({
                                kind: "instrumental",
                                abcText: cachedPayload?.instrumental_abc || "",
                                onCheckStrict: (txt) => checkAbcStrict(txt, false),
                            }));
                        }
                        if (showChordsAbcDrawer) {
                            container.appendChild(renderStemAbcDrawer({
                                kind: "chords",
                                abcText: cachedPayload?.chords_abc || "",
                                onCheckStrict: (txt) => checkAbcStrict(txt, false),
                            }));
                        }
                        if (showVocalAbcDrawer) {
                            container.appendChild(renderStemAbcDrawer({
                                kind: "vocal",
                                abcText: cachedPayload?.vocal_abc || "",
                                onCheckStrict: (txt) => checkAbcStrict(txt, false),
                            }));
                        }
                    }
                };

                // Global Controls is permanently fixed at the very top
                // (non-draggable, non-selectable, non-collapsible)
                appendSection(root, "global_controls", -1);

                // Global Seed for Remix % is permanently fixed between Global Controls and Panel Controls
                appendSection(root, "seed_controls", -1);

                // Panel Controls stays permanently fixed directly below Global Controls / Seed
                root.appendChild(renderPanelControlsBar());

                // One single scrollable list containing all remaining sections in state.layout.order
                const order = state.layout.order;
                const scrollArea = document.createElement("div");
                scrollArea.className = "ss2-sections-scroll";
                scrollArea.onscroll = () => { lastSectionsScroll = scrollArea.scrollTop; };
                order.forEach((secId, idx) => appendSection(scrollArea, secId, idx));
                root.appendChild(scrollArea);

                const restoreScroll = () => {
                    const scrollNow = root.querySelector(":scope > .ss2-sections-scroll");
                    if (scrollNow) scrollNow.scrollTop = savedSectionsScroll;
                };

                restoreScroll();
                requestAnimationFrame(() => {
                    restoreScroll();
                    if (inputToRefocus) { try { inputToRefocus.focus({ preventScroll: true }); } catch (_) {} }
                });
            };

            const origConnectionsChange = node.onConnectionsChange;
            node.onConnectionsChange = function () {
                if (origConnectionsChange) origConnectionsChange.apply(this, arguments);
                syncDynamicAppendInputs(node);
                syncConnectedOutputsKey();
                setTimeout(syncConnectedOutputsKey, 0);
                const lyricsSlot = Array.isArray(node.inputs) ? node.inputs.find((x) => x.name === "lyrics") : null;
                let lyricsDisconnected = false;
                if (lyricsSlot && lyricsSlot.link == null && state.lyrics_input_active) {
                    state.lyrics_input_active = false;
                    state.lyrics_input_sections = [];
                    syncWidget();
                    lyricsDisconnected = true;
                }
                render();
                if (lyricsDisconnected) setTimeout(() => runLivePreview(), 0);
            };

            const origConfigure = node.onConfigure;
            node.onConfigure = function () {
                if (origConfigure) origConfigure.apply(this, arguments);
                syncDynamicAppendInputs(node);
                syncConnectedOutputsKey();
                setTimeout(syncConnectedOutputsKey, 0);
                loadStateFromWidget();
                const configuredSeed = Number(seedW?.value);
                if (Number.isFinite(configuredSeed)) committedSeedValue = configuredSeed;
                syncSeedControlWidget();
                synth.setInstrument(state.header?.preview_instrument || "piano");
                cachedAbcInputs = state.manual_abc_inputs || {};
                cachedAudioHashes = state.audio_hashes || {};
                manualAbcDrafts = {};
                displayAbcStatus = {};
                selOrderCounter = state.timeline.reduce((mx, c) => Math.max(mx, Number(c.sel_order || 0)), 0);
                fetchCacheStatus();
                setTimeout(() => runLivePreview(), 150);
            };

            const origExecuted = node.onExecuted;
            node.onExecuted = function (output) {
                if (origExecuted) origExecuted.apply(this, arguments);
                const payload = output?.editor_payload?.[0];
                if (payload) applyPayload(payload);
            };

            api.addEventListener("sheetsage2_abc_editor.sync", (ev) => {
                const detail = ev?.detail;
                if (detail && String(detail.node_id) === String(node.id)) applyPayload(detail.payload);
            });

            if (seedW) {
                const origCb = seedW.callback;
                seedW.callback = function (value) {
                    const incoming = Number(value ?? seedW.value);
                    // ComfyUI's hidden control_after_generate widget may still try to
                    // randomize/advance the seed (especially when a whole workflow is
                    // queued). In Fixed mode restore the user's committed seed value
                    // and do not re-run the live preview / remix with a new seed.
                    if (state.seed_after_generate === "fixed"
                        && Number.isFinite(incoming)
                        && incoming !== committedSeedValue) {
                        seedW.value = committedSeedValue;
                        syncSeedControlWidget();
                        if (typeof origCb === "function") {
                            try { origCb.call(seedW, committedSeedValue); } catch (_) {}
                        }
                        const inp = root?.querySelector?.(".ss2-seed-input");
                        if (inp && document.activeElement !== inp) inp.value = String(committedSeedValue);
                        return undefined;
                    }
                    const resCb = origCb ? origCb.apply(this, arguments) : undefined;
                    if (Number.isFinite(incoming)) committedSeedValue = incoming;
                    const inp = root?.querySelector?.(".ss2-seed-input");
                    if (inp && document.activeElement !== inp) inp.value = String(committedSeedValue);
                    runLivePreview();
                    return resCb;
                };
            }

            const modeW = node.widgets?.find((x) => x.name === "abc_input_transcription_mode");
            if (modeW) {
                const origModeCb = modeW.callback;
                modeW.callback = function () {
                    if (origModeCb) origModeCb.apply(this, arguments);
                    render();
                };
            }

            node.setSize([Math.max(node.size?.[0] || 900, 900), Math.max(node.size?.[1] || 1040, 1040)]);
            setTimeout(() => {
                syncDynamicAppendInputs(node);
                syncConnectedOutputsKey();
            }, 0);
            render();
            return res;
        };
    },
});