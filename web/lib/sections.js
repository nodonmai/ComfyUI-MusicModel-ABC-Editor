import { openUserPresetsModal } from "./chord_picker.js";
import { renderDawClipCard } from "./daw_clip.js";
import {
    MULTIPLIER_OPTIONS,
    renderInstrumentalLockPanel,
    renderNoteMergingPanel,
    renderParamsPanel,
} from "./params_panel.js";
import {
    EXTRA_KEY_LABELS,
    KEY_SIGNATURE_GROUPS,
    ENDING_OPTIONS,
    PREVIEW_INSTRUMENTS,
    buildPresetOptions,
    fmtTime,
    getSectionColor,
    hexToRgba,
} from "./synth.js";

// Selectable, draggable, collapsible sections in the scrollable list.
// (Global Controls is permanently fixed above Panel Controls; DAW Clip actions
// is embedded inline inside DAW Timeline between the Source Sections Pool and clip cards.)
export const DEFAULT_SECTION_ORDER = [
    "abc_controls",
    "instrumental_lock",
    "note_merging",
    "remix_controls",
    "info_and_length",
    "params",
    "daw_controls",
    "daw_timeline",
];

export const COLLAPSIBLE_SECTION_IDS = [...DEFAULT_SECTION_ORDER];

export function defaultLayout() {
    return {
        order: [...DEFAULT_SECTION_ORDER],
        open: {
            abc_controls: true,
            instrumental_lock: false,
            note_merging: false,
            params: false,
            remix_controls: true,
            info_and_length: true,
            daw_controls: false,
            daw_timeline: false,
        },
        selected: Object.fromEntries(DEFAULT_SECTION_ORDER.map((id) => [id, true])),
    };
}

const LEGACY_DEFAULT_SECTION_ORDER = [
    "abc_controls",
    "instrumental_lock",
    "params",
    "remix_controls",
    "info_and_length",
    "daw_controls",
    "daw_timeline",
];

export function normalizeLayout(raw) {
    const def = defaultLayout();
    const out = {
        order: [],
        open: { ...def.open },
        selected: { ...def.selected },
    };
    let rawOrder = null;
    if (raw && typeof raw === "object") {
        if (Array.isArray(raw.order)) {
            rawOrder = raw.order.filter((id) => DEFAULT_SECTION_ORDER.includes(id));
            // Migrate the previous default order to the new default (with Note Merging & moved Append Rules).
            if (rawOrder.length === LEGACY_DEFAULT_SECTION_ORDER.length
                && rawOrder.every((id, i) => id === LEGACY_DEFAULT_SECTION_ORDER[i])) {
                out.order = [...DEFAULT_SECTION_ORDER];
            } else {
                for (const id of rawOrder) {
                    if (!out.order.includes(id)) out.order.push(id);
                }
            }
        }
        if (raw.open && typeof raw.open === "object") {
            for (const id of DEFAULT_SECTION_ORDER) {
                if (typeof raw.open[id] === "boolean") out.open[id] = raw.open[id];
            }
        }
        if (raw.selected && typeof raw.selected === "object") {
            for (const id of DEFAULT_SECTION_ORDER) {
                if (typeof raw.selected[id] === "boolean") out.selected[id] = raw.selected[id];
            }
        }
    }
    if (!out.order.includes("note_merging")) {
        const remixIdx = out.order.indexOf("remix_controls");
        if (remixIdx >= 0) out.order.splice(remixIdx, 0, "note_merging");
    }
    for (const id of DEFAULT_SECTION_ORDER) {
        if (!out.order.includes(id)) out.order.push(id);
    }
    return out;
}

const REMIX_MODE_BUTTONS = [
    { value: "Balanced (Theory + Bucket)", label: "Balanced", color: "#a855f7", tip: "Theory + bucket remixing (harmony & melody)" },
    { value: "Bucket Shuffle Only", label: "Bucket Shuffle", color: "#3b82f6", tip: "Shuffle phrases/chords from the song's own bucket" },
    { value: "Harmony Only (Keep Melody)", label: "Harmony Only", color: "#f59e0b", tip: "Remix chord progressions while preserving melodies" },
    { value: "Melody Only (Keep Chords)", label: "Melody Only", color: "#ec4899", tip: "Remix melodies while preserving chords" },
];

const LENGTH_MODE_OPTIONS = [
    { value: "Natural DAW Timeline (Off)", label: "Natural DAW Timeline (Off)", color: "#94a3b8", isHeader: false },
    { value: "──── Original abc_main Duration ────", label: "──── Original audio_abc_main Duration ────", color: "#e2e8f0", isHeader: true },
    { value: "[Original] Auto-Extend Bars to abc_main", label: "[Original] Auto-Extend Bars to audio_abc_main", color: "#fbbf24", isHeader: false },
    { value: "[Original] Auto-Scale BPM to abc_main", label: "[Original] Auto-Scale BPM to audio_abc_main", color: "#fbbf24", isHeader: false },
    { value: "──── Extended / DAW / Target Duration ────", label: "──── Extended / DAW / Target Duration ────", color: "#e2e8f0", isHeader: true },
    { value: "[Extended] Auto-Extend Bars to Target / DAW", label: "[Extended] Auto-Extend Bars to Target / DAW", color: "#38bdf8", isHeader: false },
    { value: "[Extended] Auto-Scale BPM to Target / DAW", label: "[Extended] Auto-Scale BPM to Target / DAW", color: "#38bdf8", isHeader: false },
    { value: "──── Extend + Fine-Tune BPM (Exact Match) ────", label: "──── Extend + Fine-Tune BPM (Exact Match) ────", color: "#e2e8f0", isHeader: true },
    { value: "[Exact] Extend + Fine-Tune BPM → Original abc_main", label: "[Exact] Extend + Fine-Tune BPM → Original audio_abc_main", color: "#c084fc", isHeader: false },
    { value: "[Exact] Extend + Fine-Tune BPM → Extended DAW / Target", label: "[Exact] Extend + Fine-Tune BPM → Extended DAW / Target", color: "#c084fc", isHeader: false },
];

const EXTENDED_LENGTH_MODES = new Set([
    "[Extended] Auto-Extend Bars to Target / DAW",
    "[Extended] Auto-Scale BPM to Target / DAW",
    "[Exact] Extend + Fine-Tune BPM → Extended DAW / Target",
]);

function getLengthModeColor(val) {
    const found = LENGTH_MODE_OPTIONS.find((o) => o.value === val);
    return found ? found.color : "#94a3b8";
}

function mkBtn(txt, title, fn, disabled = false, extraCls = "") {
    const b = document.createElement("button");
    b.className = `ss2-btn tiny ${extraCls}`;
    b.textContent = txt;
    b.title = title;
    b.disabled = disabled;
    b.onclick = fn;
    return b;
}

function mkPill(parts, cls = "", borderCol = null, title = "") {
    const p = document.createElement("span");
    p.className = `ss2-info-pill ${cls}`;
    if (borderCol) p.style.borderColor = hexToRgba(borderCol, 0.55);
    if (title) p.title = title;
    if (typeof parts === "string") p.textContent = parts;
    else {
        for (const [txt, col, bold] of parts) {
            const s = document.createElement("span");
            s.textContent = txt;
            if (col) s.style.color = col;
            if (bold) s.style.fontWeight = "700";
            p.appendChild(s);
        }
    }
    return p;
}

function makeSectionExtras(secId, idxInOrder, ctx) {
    const gripEl = document.createElement("span");
    gripEl.className = "ss2-drag-grip";
    gripEl.textContent = "⠿";
    gripEl.title = "Drag header to reorder section";

    const toolsEl = document.createElement("span");
    toolsEl.className = "ss2-sec-tools";
    toolsEl.onclick = (e) => e.stopPropagation();

    const selectBox = document.createElement("input");
    selectBox.type = "checkbox";
    selectBox.className = "ss2-sec-select";
    selectBox.checked = Boolean(ctx.state.layout.selected?.[secId]);
    selectBox.title = "Select section for Expand/Collapse Selected";
    selectBox.setAttribute("aria-label", "Select section");
    selectBox.onclick = (e) => e.stopPropagation();
    selectBox.onchange = (e) => ctx.toggleSectionSelect(secId, e.target.checked);

    const upBtn = document.createElement("button");
    upBtn.className = "ss2-tool-btn";
    upBtn.textContent = "▲";
    upBtn.title = "Move section up";
    upBtn.disabled = idxInOrder <= 0;
    upBtn.onclick = (e) => { e.stopPropagation(); ctx.moveSection(secId, -1); };

    const dnBtn = document.createElement("button");
    dnBtn.className = "ss2-tool-btn";
    dnBtn.textContent = "▼";
    dnBtn.title = "Move section down";
    dnBtn.disabled = idxInOrder >= ctx.state.layout.order.length - 1;
    dnBtn.onclick = (e) => { e.stopPropagation(); ctx.moveSection(secId, 1); };

    toolsEl.append(selectBox, upBtn, dnBtn);
    return { gripEl, toolsEl };
}

function setupSectionDrag(panelEl, hdrEl, secId, ctx) {
    hdrEl.draggable = true;
    hdrEl.addEventListener("dragstart", (e) => {
        if (e.target && ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(e.target.tagName)) {
            e.preventDefault();
            return;
        }
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("application/x-ss2-section", secId);
    });
    hdrEl.addEventListener("dragend", () => {
        panelEl.classList.remove("sec-drag-over");
    });
    panelEl.addEventListener("dragover", (e) => {
        if (!Array.from(e.dataTransfer.types || []).includes("application/x-ss2-section")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        panelEl.classList.add("sec-drag-over");
    });
    panelEl.addEventListener("dragleave", () => panelEl.classList.remove("sec-drag-over"));
    panelEl.addEventListener("drop", (e) => {
        const srcId = e.dataTransfer.getData("application/x-ss2-section");
        if (!srcId) return;
        e.preventDefault();
        panelEl.classList.remove("sec-drag-over");
        ctx.reorderSectionTo(srcId, secId);
    });
}

function makeStandardHeader({ secId, idxInOrder, titleText, hdrClass, rightExtras = [], collapsible = true, panelEl, staticHeader = false }, ctx) {
    const isOpen = Boolean(ctx.state.layout.open[secId]);
    const hdr = document.createElement("div");
    hdr.className = `ss2-panel-header ${hdrClass}${(collapsible && isOpen) ? "" : " collapsed"}`;

    const extras = staticHeader ? null : makeSectionExtras(secId, idxInOrder, ctx);
    const left = document.createElement("div");
    left.className = "ss2-hdr-left";
    if (extras) left.appendChild(extras.gripEl);
    const titleSpan = document.createElement("span");
    titleSpan.textContent = titleText;
    left.appendChild(titleSpan);

    const right = document.createElement("div");
    right.className = "ss2-hdr-right";
    for (const el of rightExtras) right.appendChild(el);
    if (staticHeader) {
        hdr.style.cursor = "default";
        hdr.append(left, right);
        return hdr;
    }

    right.appendChild(extras.toolsEl);
    if (collapsible) {
        const caret = document.createElement("span");
        caret.textContent = isOpen ? "▾" : "▸";
        right.appendChild(caret);
        hdr.onclick = () => ctx.toggleSectionOpen(secId);
    } else {
        hdr.style.cursor = "grab";
    }

    hdr.append(left, right);
    setupSectionDrag(panelEl, hdr, secId, ctx);
    return hdr;
}

export function buildSection(secId, idxInOrder, ctx) {
    const { state, stats, sources } = ctx;
    const isOpen = Boolean(state.layout.open[secId]);

    // 1) Global Controls (single compact header bar)
    if (secId === "global_controls") {
        const panel = document.createElement("div");
        panel.className = "ss2-panel ss2-panel-global";
        panel.appendChild(makeStandardHeader({
            secId, idxInOrder,
            titleText: "⚙ Global Controls",
            hdrClass: "ss2-panel-hdr-global",
            collapsible: false,
            staticHeader: true,
            panelEl: panel,
            rightExtras: [
                mkBtn(ctx.settingsFlash?.which === "load" ? ctx.settingsFlash.text : "📂 Load Settings", "Load editor settings (panel order/open/selection, parameters, seed/cache modes, preview instrument, Output L) from a JSON settings preset — keeps current DAW timeline, manual ABC, and audio hashes", (e) => { e.stopPropagation(); ctx.loadSettings(); }),
                mkBtn(ctx.settingsFlash?.which === "save" ? ctx.settingsFlash.text : "💾 Save Settings", "Download current editor settings (panel order/open/selection, parameters, seed/cache modes, preview instrument, Output L) as a JSON settings preset — DAW timeline, manual ABC, and audio hashes are not included", (e) => { e.stopPropagation(); ctx.saveSettings(); }),
                mkBtn(`↩ Undo${ctx.undoCount ? ` (${ctx.undoCount})` : ""}`, "Undo last action (Ctrl+Z)", (e) => { e.stopPropagation(); ctx.performUndo(); }, ctx.undoCount === 0),
                mkBtn(`↪ Redo${ctx.redoCount ? ` (${ctx.redoCount})` : ""}`, "Redo undone action (Ctrl+Y / Ctrl+Shift+Z)", (e) => { e.stopPropagation(); ctx.performRedo(); }, ctx.redoCount === 0),
                mkBtn("↺ Reset to Main", "Full reset: restores original transcribed audio_abc_main, resets DAW Timeline clips, and resets all parameters (keeps section layout)", (e) => { e.stopPropagation(); ctx.resetToOriginalMain(); }),
            ],
        }, ctx));
        return panel;
    }

    // 2) ABC Controls
    if (secId === "abc_controls") {
        const panel = document.createElement("div");
        panel.className = "ss2-panel ss2-panel-abcctrl";
        const cacheBtn = document.createElement("button");
        cacheBtn.className = `ss2-btn tiny${ctx.showCacheDrawer ? " primary" : ""}`;
        cacheBtn.textContent = `🗄 Cache (${ctx.cacheEntryCount})`;
        cacheBtn.title = "Open/close cache settings for audio_abc_main & lyrics input (RAM + Disk / RAM only / Disk only) and clear cache";
        cacheBtn.onclick = (e) => { e.stopPropagation(); ctx.toggleCacheDrawer(); };
        panel.appendChild(makeStandardHeader({
            secId, idxInOrder,
            titleText: "🎶 ABC Controls",
            hdrClass: "ss2-panel-hdr-abcctrl",
            panelEl: panel,
            rightExtras: [cacheBtn],
        }, ctx));
        if (!isOpen) return panel;

        const row = document.createElement("div");
        row.className = "ss2-toolbar-row";

        const manualBtn = document.createElement("button");
        manualBtn.className = `ss2-btn ${ctx.showPasteDrawer ? "primary" : ""}`;
        manualBtn.textContent = "📥 Display ABC from inputs";
        manualBtn.title = "Show/hide the ABC received from connected audio_abc inputs (audio_abc_main and connected audio_abc_append_N). Manually edit or paste your own ABC to use without audio inputs.";
        manualBtn.onclick = () => ctx.togglePasteDrawer();

        const dawAbcBtn = document.createElement("button");
        dawAbcBtn.className = `ss2-btn ${ctx.showDawAbcDrawer ? "primary" : ""}`;
        dawAbcBtn.textContent = "🎶 Display DAW ABC";
        dawAbcBtn.title = "Show/hide the ABC after current changes in DAW and other settings";
        dawAbcBtn.onclick = () => ctx.toggleDawAbcDrawer();

        const importAbcBtn = document.createElement("button");
        importAbcBtn.className = "ss2-btn";
        importAbcBtn.textContent = "📂 Import ABC";
        importAbcBtn.title = "Import a .abc or .txt ABC file, validate it, optionally auto-split a single-section ABC into common sections, and load it into Main or the Source Sections Pool";
        importAbcBtn.onclick = () => ctx.importAbcFile();

        const exportAbcBtn = document.createElement("button");
        exportAbcBtn.className = "ss2-btn";
        exportAbcBtn.textContent = "💾 Export ABC";
        exportAbcBtn.title = "Export the current DAW ABC output as a .abc or .txt file";
        exportAbcBtn.onclick = () => ctx.exportAbc();

        const midiImpBtn = document.createElement("button");
        midiImpBtn.className = "ss2-btn";
        midiImpBtn.textContent = "📂 Import MIDI";
        midiImpBtn.title = "Import a .mid file into Main or Source Sections Pool";
        midiImpBtn.onclick = () => ctx.importMidiFile();

        const midiExpBtn = document.createElement("button");
        midiExpBtn.className = "ss2-btn";
        midiExpBtn.textContent = "💾 Export MIDI";
        midiExpBtn.title = "Download arranged Instrumental, Chords & Vocal as a multi-track .mid file";
        midiExpBtn.disabled = !(stats.total_bars > 0);
        midiExpBtn.onclick = () => ctx.exportMidi();

        row.append(manualBtn, dawAbcBtn, importAbcBtn, exportAbcBtn, midiImpBtn, midiExpBtn);
        panel.appendChild(row);
        return panel;
    }

    // 2a) ABC Inst./Chords/Vocal Lock (parse combo + pure-only quick presets)
    if (secId === "instrumental_lock") {
        return renderInstrumentalLockPanel({
            state,
            showPanel: isOpen,
            parseCombo: String(state.header?.parse_combo || "all"),
            noteMergeActive: Boolean(ctx.noteMergeActive),
            showLyricsDrawer: Boolean(ctx.showLyricsDrawer),
            showInstAbcDrawer: Boolean(ctx.showInstAbcDrawer),
            showChordsAbcDrawer: Boolean(ctx.showChordsAbcDrawer),
            showVocalAbcDrawer: Boolean(ctx.showVocalAbcDrawer),
            onToggleLyricsDrawer: () => ctx.toggleLyricsDrawer?.(),
            onToggleInstAbcDrawer: () => ctx.toggleInstAbcDrawer?.(),
            onToggleChordsAbcDrawer: () => ctx.toggleChordsAbcDrawer?.(),
            onToggleVocalAbcDrawer: () => ctx.toggleVocalAbcDrawer?.(),
            enableAutoSelect: ctx.enableAutoSelect,
            headerExtras: makeSectionExtras(secId, idxInOrder, ctx),
            setupDrag: (pEl, hEl) => setupSectionDrag(pEl, hEl, secId, ctx),
            onToggleShow: () => ctx.toggleSectionOpen(secId),
            onSetParseCombo: (value) => {
                const next = String(value || "all");
                if (String(state.header?.parse_combo || "all") === next) return;
                ctx.pushUndo();
                state.header.parse_combo = next;
                ctx.runLivePreview();
            },
            onParamChange: (applyFn) => { ctx.pushUndo(); applyFn(); ctx.runLivePreview(); },
        });
    }

    // 2b) Note Merging (main abc only, exclusive override over Parse Mode/Voice Mode)
    if (secId === "note_merging") {
        return renderNoteMergingPanel({
            state,
            showPanel: isOpen,
            onToggleShow: () => ctx.toggleSectionOpen(secId),
            onParamChange: (applyFn) => { ctx.pushUndo(); applyFn(); ctx.runLivePreview(); },
            enableAutoSelect: ctx.enableAutoSelect,
            headerExtras: makeSectionExtras(secId, idxInOrder, ctx),
            setupDrag: (pEl, hEl) => setupSectionDrag(pEl, hEl, secId, ctx),
        });
    }

    // 2c) Global Seed for Remix % (permanently fixed panel, between Global and Panel Controls)
    if (secId === "seed_controls") {
        const seedTooltip = "Global seed for remixing — affects the Global Remix % slider and the individual Remix % sliders in the DAW cards. Same seed + same settings = same remix; changing the seed changes which remixed bars/chords/notes are selected.";
        const panel = document.createElement("div");
        panel.className = "ss2-panel ss2-panel-seed";
        panel.title = seedTooltip;
        const hdr = makeStandardHeader({
            secId, idxInOrder,
            titleText: "🎲 Global Seed for Remix %",
            hdrClass: "ss2-panel-hdr-seed",
            collapsible: false,
            staticHeader: true,
            panelEl: panel,
        }, ctx);
        hdr.title = seedTooltip;
        panel.appendChild(hdr);

        const row = document.createElement("div");
        row.className = "ss2-subrow ss2-seed-row";

        const seedLbl = document.createElement("span");
        seedLbl.className = "ss2-seed-lbl";
        seedLbl.textContent = "Seed:";
        seedLbl.title = seedTooltip;

        const seedInput = document.createElement("input");
        seedInput.type = "text";
        seedInput.inputMode = "numeric";
        seedInput.className = "ss2-input ss2-seed-input";
        seedInput.value = String(ctx.seedValue);
        seedInput.title = "Current remix seed — edit and press Enter or click away to apply";
        ctx.enableAutoSelect(seedInput);
        seedInput.onkeydown = (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                seedInput.blur();
            }
        };
        seedInput.onchange = () => {
            const ok = ctx.setSeedValue(seedInput.value);
            if (!ok) seedInput.value = String(ctx.seedValue);
        };

        const modeSel = document.createElement("select");
        modeSel.className = "ss2-select ss2-seed-mode-select";
        modeSel.title = "Control after generate: what happens to the seed after each queued generation (fixed, increment, decrement, randomize)";
        for (const [val, lbl] of [
            ["fixed", "fixed"],
            ["increment", "increment"],
            ["decrement", "decrement"],
            ["randomize", "randomize"],
        ]) {
            const opt = document.createElement("option");
            opt.value = val;
            opt.textContent = lbl;
            if (val === ctx.seedControlMode) opt.selected = true;
            modeSel.appendChild(opt);
        }
        modeSel.value = ctx.seedControlMode;
        modeSel.onchange = () => ctx.setSeedControlMode(modeSel.value);

        const diceBtn = document.createElement("button");
        diceBtn.className = "ss2-btn tiny ss2-seed-dice";
        diceBtn.textContent = "🎲";
        diceBtn.title = "Randomize the seed now";
        diceBtn.onclick = () => ctx.randomizeSeed();

        row.append(seedLbl, seedInput, modeSel, diceBtn);
        panel.appendChild(row);
        return panel;
    }

    // 3) Remix Controls (1st: Remix Mode, 2nd: Global Remix %, 3rd: Global Chords)
    if (secId === "remix_controls") {
        const panel = document.createElement("div");
        panel.className = "ss2-panel ss2-panel-remix";
        panel.appendChild(makeStandardHeader({
            secId, idxInOrder,
            titleText: "✨ Remix Controls",
            hdrClass: "ss2-panel-hdr-remix",
            panelEl: panel,
        }, ctx));
        if (!isOpen) return panel;

        const curRemixMode = String(state.header?.remix_mode || "Balanced (Theory + Bucket)");
        const remixModeBar = document.createElement("div");
        remixModeBar.className = "ss2-subrow";
        const rmLbl = document.createElement("span");
        rmLbl.style.cssText = "color:#e2e8f0;font-weight:600;margin-right:2px;";
        rmLbl.textContent = "🔀 Remix Mode:";
        remixModeBar.appendChild(rmLbl);
        for (const rm of REMIX_MODE_BUTTONS) {
            const isOn = curRemixMode === rm.value;
            const mb = document.createElement("button");
            mb.className = "ss2-mode-btn";
            mb.title = `${rm.tip} (${isOn ? "ON" : "OFF"})`;
            mb.textContent = `${isOn ? "●" : "○"} ${rm.label}`;
            if (isOn) {
                mb.style.background = hexToRgba(rm.color, 0.28);
                mb.style.borderColor = rm.color;
                mb.style.color = "#ffffff";
                mb.style.boxShadow = `0 0 0 1px ${hexToRgba(rm.color, 0.55)}`;
            } else {
                mb.style.borderColor = hexToRgba(rm.color, 0.35);
                mb.style.color = hexToRgba(rm.color, 0.85);
            }
            mb.onclick = () => {
                if (curRemixMode === rm.value) return;
                ctx.pushUndo();
                state.header.remix_mode = rm.value;
                ctx.runLivePreview();
            };
            remixModeBar.appendChild(mb);
        }
        const remixHelpBtn = document.createElement("button");
        remixHelpBtn.type = "button";
        remixHelpBtn.className = "ss2-help-btn";
        remixHelpBtn.textContent = "?";
        remixHelpBtn.setAttribute("aria-label", "Remix mode help");
        remixHelpBtn.title = "Remix % / Seed behavior by mode:\n• Balanced (Theory + Bucket): remixes both chords and melodies.\n• Bucket Shuffle Only: remixes both chords and melodies using bars from the song's own section pool.\n• Harmony Only (Keep Melody): only chords/harmony change — Vocal & Inst melody notes are locked, so Remix % and Seed will NOT change the notes.\n• Melody Only (Keep Chords): only Vocal & Inst melodies change — chords/harmony are locked.\nIf changing Remix % or Seed seems to do nothing, check whether Harmony Only is selected.";
        remixHelpBtn.onclick = (e) => e.stopPropagation();
        remixModeBar.appendChild(remixHelpBtn);
        panel.appendChild(remixModeBar);

        const curGlobalRemix = ctx.getGlobalRemixPct();
        const remixBar = document.createElement("div");
        remixBar.className = "ss2-subrow";
        const remixLbl = document.createElement("span");
        remixLbl.style.cssText = "color:#e879f9;font-weight:600;white-space:nowrap;";
        remixLbl.textContent = "🎚 Global Remix %:";
        remixLbl.title = "Applies to clips with Remix % = -1 (Global)";

        const remixRange = document.createElement("input");
        remixRange.className = "ss2-remix-range";
        remixRange.type = "range";
        remixRange.min = 0; remixRange.max = 100; remixRange.step = 1;
        remixRange.value = curGlobalRemix;
        remixRange.title = "Global remix intensity (0–100%) applied to all clips whose Remix % is set to -1 (Global)";

        const remixNum = document.createElement("input");
        remixNum.className = "ss2-input";
        remixNum.type = "number";
        remixNum.min = 0; remixNum.max = 100; remixNum.step = 1;
        remixNum.value = curGlobalRemix;
        remixNum.style.cssText = "width:52px;font-size:10px;text-align:center;";
        ctx.enableAutoSelect(remixNum);

        const remixPctUnit = document.createElement("span");
        remixPctUnit.style.cssText = "color:#94a3b8;margin-left:-3px;";
        remixPctUnit.textContent = "%";

        const remixZeroBtn = mkBtn("↺ 0%", "Reset Global Remix % to 0", () => {
            ctx.pushUndo(); state.header.global_remix_pct = 0; ctx.runLivePreview();
        }, curGlobalRemix === 0);

        remixRange.oninput = () => {
            const v = Math.max(0, Math.min(100, Math.round(Number(remixRange.value) || 0)));
            remixNum.value = v;
            remixZeroBtn.disabled = v === 0;
        };
        remixRange.onchange = () => {
            ctx.pushUndo();
            state.header.global_remix_pct = Math.max(0, Math.min(100, Math.round(Number(remixRange.value) || 0)));
            ctx.runLivePreview();
        };
        remixNum.onchange = () => {
            const raw = Math.round(Number(remixNum.value));
            const v = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
            remixRange.value = v; remixNum.value = v; remixZeroBtn.disabled = v === 0;
            ctx.pushUndo(); state.header.global_remix_pct = v; ctx.runLivePreview();
        };

        const remixHint = document.createElement("span");
        remixHint.style.cssText = "color:#64748b;font-size:10px;white-space:nowrap;";
        remixHint.textContent = "(-1 = Global)";
        remixHint.title = "Applies to clips with Remix % = -1 (Global)";
        remixBar.append(remixLbl, remixRange, remixNum, remixPctUnit, remixZeroBtn, remixHint);
        panel.appendChild(remixBar);

        const chordBar = document.createElement("div");
        chordBar.className = "ss2-subrow";
        const cbLbl = document.createElement("span");
        cbLbl.style.cssText = "color:#94a3b8;font-weight:600;white-space:nowrap;";
        cbLbl.textContent = "🎸 Global Chords:";
        chordBar.appendChild(cbLbl);

        const dawPresetSel = document.createElement("select");
        dawPresetSel.className = "ss2-select";
        dawPresetSel.style.cssText = "width:auto;max-width:195px;font-size:10px;";
        for (const [pv, plbl] of buildPresetOptions(ctx.userPresets, "Chords: Original (Restore)")) {
            const o = document.createElement("option");
            o.value = pv; o.textContent = plbl;
            if (pv === ctx.dawPresetPick) o.selected = true;
            dawPresetSel.appendChild(o);
        }
        dawPresetSel.onchange = () => ctx.setDawPresetPick(dawPresetSel.value);
        chordBar.appendChild(dawPresetSel);

        if (ctx.dawPresetPick === "custom") {
            const dawCustInp = document.createElement("input");
            dawCustInp.className = "ss2-input";
            dawCustInp.style.cssText = "width:155px;font-size:10px;";
            dawCustInp.placeholder = "e.g. Am7, Fmaj7, C, G";
            dawCustInp.value = ctx.dawCustomChords;
            ctx.enableAutoSelect(dawCustInp);
            dawCustInp.onchange = () => ctx.setDawCustomChords(dawCustInp.value);
            chordBar.appendChild(dawCustInp);
        }

        chordBar.appendChild(mkBtn(
            `Apply to ${ctx.scopeLabel}`,
            "Apply this chord preset to all selected clips (or every clip in the DAW if none selected)",
            () => {
                ctx.pushUndo();
                for (const i of ctx.getTargetClipsIndices()) {
                    state.timeline[i].chord_preset = ctx.dawPresetPick;
                    if (ctx.dawPresetPick === "custom") state.timeline[i].custom_chords = ctx.dawCustomChords;
                }
                ctx.runLivePreview();
            },
            state.timeline.length === 0,
            "accent"
        ));
        chordBar.appendChild(mkBtn(
            "💾 Presets / Backup",
            "Save custom chord progressions or export/import a .json backup file",
            () => openUserPresetsModal({
                currentChords: ctx.dawCustomChords ? ctx.dawCustomChords.split(/[\s,|]+/) : [],
                userPresets: ctx.userPresets,
                onPresetsChanged: (updated) => ctx.setUserPresets(updated || {}),
            })
        ));
        panel.appendChild(chordBar);
        return panel;
    }

    // 4) BPM, Time Sig., Key, Pitch, Duration and Info
    if (secId === "info_and_length") {
        const panel = document.createElement("div");
        panel.className = "ss2-panel ss2-panel-infolen";
        panel.appendChild(makeStandardHeader({
            secId, idxInOrder,
            titleText: "⏱ BPM, Time Sig., Key, Pitch, Duration and Info",
            hdrClass: "ss2-panel-hdr-infolen",
            panelEl: panel,
        }, ctx));
        if (!isOpen) return panel;

        const h = state.header;
        const curLenMode = String(h?.length_mode || "Natural DAW Timeline (Off)");
        const curLenColor = getLengthModeColor(curLenMode);
        const isExtendedMode = EXTENDED_LENGTH_MODES.has(curLenMode);
        const cdMode = String(h?.custom_duration_mode || "keep");
        const pushParam = (applyFn) => { ctx.pushUndo(); applyFn(); ctx.runLivePreview(); };

        const mkFieldLabel = (text, color = "#cbd5e1", title = "") => {
            const lbl = document.createElement("span");
            lbl.style.cssText = `color:${color};font-weight:600;white-space:nowrap;`;
            lbl.textContent = text;
            if (title) lbl.title = title;
            return lbl;
        };
        const mkRowSelect = (opts, curVal, onChange, title = "", styleCss = "width:auto;font-size:10px;", numericMatch = false) => {
            const sel = document.createElement("select");
            sel.className = "ss2-select";
            sel.style.cssText = styleCss;
            if (title) sel.title = title;
            let matchedVal = null;
            for (const [v, lbl] of opts) {
                const o = document.createElement("option");
                o.value = String(v);
                o.textContent = lbl;
                const isMatch = numericMatch
                    ? Math.abs(Number(v) - Number(curVal)) < 1e-6
                    : String(v) === String(curVal);
                if (matchedVal === null && isMatch) {
                    o.selected = true;
                    matchedVal = String(v);
                }
                sel.appendChild(o);
            }
            if (matchedVal !== null) sel.value = matchedVal;
            sel.onchange = () => onChange(sel.value);
            return sel;
        };

        // Row 1: BPM Mode (Q) + corresponding BPM / multiplier when applicable
        const bpmRow = document.createElement("div");
        bpmRow.className = "ss2-length-row";
        const bpmModeGrp = document.createElement("div");
        bpmModeGrp.className = "ss2-length-group";
        const bpmModeTitle = "Controls BPM (Q:1/4=...). Keep original, override exact BPM, or multiply speed.";
        const bpmModeSel = mkRowSelect(
            [["keep", "Keep Original"], ["override", "Set Exact BPM"], ["multiply", "Multiply BPM"]],
            h.bpm_mode || "keep",
            (v) => pushParam(() => { h.bpm_mode = v; }),
            bpmModeTitle
        );
        bpmModeGrp.append(mkFieldLabel("🥁 BPM Mode (Q):", "#f9a8d4", bpmModeTitle), bpmModeSel);
        bpmRow.appendChild(bpmModeGrp);

        if (h.bpm_mode === "override") {
            const grp = document.createElement("div");
            grp.className = "ss2-length-group";
            const bpmInp = document.createElement("input");
            bpmInp.className = "ss2-input";
            bpmInp.type = "number";
            bpmInp.min = 20;
            bpmInp.max = 320;
            bpmInp.value = h.bpm;
            bpmInp.style.cssText = "width:84px;font-size:10px;";
            bpmInp.title = "Quarter-note beats per minute (20–320).";
            ctx.enableAutoSelect(bpmInp);
            bpmInp.onchange = () => pushParam(() => { h.bpm = Number(bpmInp.value || 120); });
            grp.append(mkFieldLabel("BPM (1/4=):", "#f9a8d4", "Quarter-note beats per minute (20–320)."), bpmInp);
            bpmRow.appendChild(grp);
        } else if (h.bpm_mode === "multiply") {
            const grp = document.createElement("div");
            grp.className = "ss2-length-group";
            const bpmMultTitle = "Scale original tempo (0.25x to 4.0x in 0.25 increments).";
            const bpmMultSel = mkRowSelect(
                MULTIPLIER_OPTIONS,
                h.bpm_mult ?? 1.0,
                (v) => pushParam(() => { h.bpm_mult = Number(v) || 1.0; }),
                bpmMultTitle,
                "width:auto;font-size:10px;",
                true
            );
            grp.append(mkFieldLabel("BPM Multiplier:", "#f9a8d4", bpmMultTitle), bpmMultSel);
            bpmRow.appendChild(grp);
        }
        panel.appendChild(bpmRow);

        // Row 2: Time Signature (M), Key Signature (K), Global Pitch Transpose
        const pitchRow = document.createElement("div");
        pitchRow.className = "ss2-length-row";

        const meterGrp = document.createElement("div");
        meterGrp.className = "ss2-length-group";
        const meterTitle = "Time signature (M:4/4, 3/4, 2/4, 6/8). Changing this automatically re-bars the melody!";
        const meterSel = mkRowSelect(
            [["keep", "Keep Original"], ["4/4", "4/4 (Common)"], ["3/4", "3/4 (Waltz)"], ["2/4", "2/4 (March)"], ["6/8", "6/8 (Compound)"]],
            h.meter || "keep",
            (v) => pushParam(() => { h.meter = v; }),
            meterTitle
        );
        meterGrp.append(mkFieldLabel("📏 Time Signature (M):", "#e2e8f0", meterTitle), meterSel);
        pitchRow.appendChild(meterGrp);

        const keyGrp = document.createElement("div");
        keyGrp.className = "ss2-length-group";
        const keyTitle = "Target musical key (K:) — grouped by Major/Minor and Sharp/Flat; changing this transposes chords & melodies.";
        const curKey = String(h.key || "keep");
        const keySel = document.createElement("select");
        keySel.className = "ss2-select";
        keySel.style.cssText = "width:auto;min-width:155px;max-width:215px;font-size:10px;";
        keySel.title = keyTitle;
        const seenKeyValues = new Set();
        const addKeyOption = (value, label, { header = false, color = null, selected = false, disabled = false } = {}) => {
            const o = document.createElement("option");
            o.value = value;
            o.textContent = label;
            if (header) {
                o.disabled = true;
                o.style.color = color || "#fde047";
                o.style.backgroundColor = "#1f2536";
                o.style.fontWeight = "700";
            } else {
                o.style.backgroundColor = "#111318";
                if (color) o.style.color = color;
                if (selected) o.selected = true;
            }
            if (disabled) o.disabled = true;
            keySel.appendChild(o);
            return o;
        };
        addKeyOption("keep", "Keep Original", { selected: curKey === "keep" });
        for (const grp of KEY_SIGNATURE_GROUPS) {
            addKeyOption(`__hdr_${grp.label}`, `──── ${grp.label} ────`, { header: true, color: grp.color });
            for (const [val, lbl] of grp.items) {
                addKeyOption(val, lbl, { selected: val === curKey });
                seenKeyValues.add(val);
            }
        }
        if (curKey !== "keep" && !seenKeyValues.has(curKey)) {
            addKeyOption("__hdr_legacy", "──── Saved / Legacy Key ────", { header: true, color: "#fca5a5" });
            const legacyLabel = EXTRA_KEY_LABELS[curKey] || `${curKey} (saved)`;
            addKeyOption(curKey, legacyLabel, { selected: true, color: "#fca5a5" });
        }
        keySel.value = curKey;
        keySel.onchange = () => pushParam(() => { h.key = keySel.value; });
        keyGrp.append(mkFieldLabel("🔑 Key Signature (K):", "#fde047", keyTitle), keySel);
        pitchRow.appendChild(keyGrp);

        const transGrp = document.createElement("div");
        transGrp.className = "ss2-length-group";
        const transTitle = "Shift entire song pitch up or down by semitones (-12 to +12).";
        const transInp = document.createElement("input");
        transInp.className = "ss2-input";
        transInp.type = "number";
        transInp.min = -12;
        transInp.max = 12;
        transInp.value = h.transpose_semitones ?? 0;
        transInp.style.cssText = "width:70px;font-size:10px;";
        transInp.title = transTitle;
        ctx.enableAutoSelect(transInp);
        transInp.onchange = () => pushParam(() => { h.transpose_semitones = Number(transInp.value || 0); });
        transGrp.append(mkFieldLabel("↕️ Global Pitch Transpose:", "#cbd5e1", transTitle), transInp);
        pitchRow.appendChild(transGrp);
        panel.appendChild(pitchRow);

        // Row 3: Duration Mode
        const lenRow = document.createElement("div");
        lenRow.className = "ss2-length-row";
        const lenLeft = document.createElement("div");
        lenLeft.className = "ss2-length-group";
        const lenLbl = mkFieldLabel("⏳ Duration Mode:", curLenColor, "Duration mode for the output arrangement");

        const lenSel = document.createElement("select");
        lenSel.className = "ss2-select";
        lenSel.style.cssText = `width:auto;min-width:190px;max-width:290px;font-size:10px;border-color:${hexToRgba(curLenColor, 0.7)};color:${curLenColor};font-weight:600;`;
        for (const opt of LENGTH_MODE_OPTIONS) {
            const o = document.createElement("option");
            o.value = opt.value; o.textContent = opt.label;
            o.style.color = opt.color;
            o.style.backgroundColor = opt.isHeader ? "#1f2536" : "#111318";
            if (opt.isHeader) { o.disabled = true; o.style.fontWeight = "700"; }
            else if (opt.value === curLenMode) o.selected = true;
            lenSel.appendChild(o);
        }
        lenSel.value = curLenMode;
        lenSel.onchange = () => pushParam(() => { h.length_mode = lenSel.value; });
        lenLeft.append(lenLbl, lenSel);
        lenRow.appendChild(lenLeft);
        panel.appendChild(lenRow);

        // Row 4: Custom Duration (same behavior as before)
        const cdRow = document.createElement("div");
        cdRow.className = "ss2-length-row";
        const cdRight = document.createElement("div");
        cdRight.className = "ss2-length-group";
        if (!isExtendedMode) {
            cdRight.style.opacity = "0.52";
            cdRight.title = "Custom Duration applies when Duration Mode uses [Extended] or [Exact → Extended]";
        }
        const cdLbl = mkFieldLabel("⏱ Custom Duration:", "#38bdf8");

        const cdModeSel = document.createElement("select");
        cdModeSel.className = "ss2-select";
        cdModeSel.style.cssText = "width:auto;min-width:178px;font-size:10px;";
        for (const [mv, mlbl] of [["keep", "Same as Duration Mode"], ["set", "Set Duration"], ["multiply", "Multiply Duration"]]) {
            const o = document.createElement("option");
            o.value = mv; o.textContent = mlbl;
            if (mv === cdMode) o.selected = true;
            cdModeSel.appendChild(o);
        }
        cdModeSel.onchange = () => {
            pushParam(() => {
                h.custom_duration_mode = cdModeSel.value;
                if (cdModeSel.value === "set" && (!h.custom_duration_value || h.custom_duration_value === "auto")) {
                    h.custom_duration_value = String(Math.max(10, Math.round(stats.daw_base_duration_sec || stats.duration_sec || 60)));
                }
            });
        };
        cdRight.append(cdLbl, cdModeSel);

        if (cdMode === "set") {
            const fallbackSec = Math.max(10, Math.round(stats.daw_base_duration_sec || stats.duration_sec || 60));
            let totalSec = fallbackSec;
            const rawDur = h.custom_duration_value;
            const rawDurStr = (rawDur === undefined || rawDur === null) ? "" : String(rawDur).trim();
            if (rawDurStr && rawDurStr.toLowerCase() !== "auto") {
                if (rawDurStr.includes(":")) {
                    const parts = rawDurStr.split(":");
                    const mm = Math.max(0, Math.floor(Number(parts[0]) || 0));
                    const ss = Math.max(0, Math.floor(Number(parts[1]) || 0));
                    totalSec = Math.max(1, mm * 60 + ss);
                } else {
                    const n = Number(rawDurStr);
                    if (Number.isFinite(n) && n > 0) totalSec = Math.max(1, Math.round(n));
                }
            }
            const initMin = Math.floor(totalSec / 60);
            const initSec = totalSec % 60;

            const cdMinInp = document.createElement("input");
            cdMinInp.className = "ss2-input";
            cdMinInp.type = "number";
            cdMinInp.min = 0;
            cdMinInp.max = 999;
            cdMinInp.step = 1;
            cdMinInp.value = initMin;
            cdMinInp.style.cssText = "width:50px;font-size:10px;text-align:center;";
            cdMinInp.title = "Target duration — minutes";
            ctx.enableAutoSelect(cdMinInp);

            const cdMinLbl = document.createElement("span");
            cdMinLbl.style.cssText = "color:#94a3b8;font-size:10px;";
            cdMinLbl.textContent = "min";

            const cdSecInp = document.createElement("input");
            cdSecInp.className = "ss2-input";
            cdSecInp.type = "number";
            cdSecInp.min = 0;
            cdSecInp.max = 59;
            cdSecInp.step = 1;
            cdSecInp.value = initSec;
            cdSecInp.style.cssText = "width:50px;font-size:10px;text-align:center;";
            cdSecInp.title = "Target duration — seconds (0–59)";
            ctx.enableAutoSelect(cdSecInp);

            const cdSecLbl = document.createElement("span");
            cdSecLbl.style.cssText = "color:#94a3b8;font-size:10px;";
            cdSecLbl.textContent = "sec";

            const applyMinSec = () => {
                let mm = Math.max(0, Math.floor(Number(cdMinInp.value) || 0));
                if (mm > 999) mm = 999;
                let ss = Math.max(0, Math.min(59, Math.floor(Number(cdSecInp.value) || 0)));
                const total = Math.max(1, mm * 60 + ss);
                cdMinInp.value = String(mm);
                cdSecInp.value = String(ss);
                pushParam(() => { h.custom_duration_value = String(total); });
            };
            const onEnterBlur = (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    e.target.blur();
                }
            };
            cdMinInp.onchange = applyMinSec;
            cdSecInp.onchange = applyMinSec;
            cdMinInp.onkeydown = onEnterBlur;
            cdSecInp.onkeydown = onEnterBlur;

            cdRight.append(cdMinInp, cdMinLbl, cdSecInp, cdSecLbl);
        } else if (cdMode === "multiply") {
            const cdMultSel = document.createElement("select");
            cdMultSel.className = "ss2-select";
            cdMultSel.style.cssText = "width:auto;font-size:10px;";
            cdMultSel.title = "Scale DAW duration from 0.25x to 4.0x in 0.25 increments";
            const curMult = Number(h.custom_duration_mult ?? 1.0);
            for (const [mv, mlbl] of MULTIPLIER_OPTIONS) {
                const o = document.createElement("option");
                o.value = mv; o.textContent = mlbl;
                if (Math.abs(Number(mv) - curMult) < 1e-6) o.selected = true;
                cdMultSel.appendChild(o);
            }
            cdMultSel.onchange = () => pushParam(() => { h.custom_duration_mult = Number(cdMultSel.value) || 1.0; });
            cdRight.appendChild(cdMultSel);
        }
        cdRow.appendChild(cdRight);
        panel.appendChild(cdRow);

        if (stats.total_bars > 0) {
            const durBar = document.createElement("div");
            durBar.className = "ss2-info-bar ss2-durations-bar";
            const durSub = document.createElement("span");
            durSub.className = "ss2-info-subtitle";
            durSub.textContent = "DURATIONS INFO";
            durBar.appendChild(durSub);
            durBar.appendChild(mkPill(
                [["ABC Main ", "#94a3b8", false], [fmtTime(stats.orig_duration_sec), "#fbbf24", true], [` (${stats.orig_duration_sec}s)`, "#fcd34d", false]],
                "", "#f59e0b", "ABC Main (audio_abc_main) Duration"
            ));
            durBar.appendChild(mkPill(
                [["DAW ", "#94a3b8", false], [fmtTime(stats.duration_sec), "#38bdf8", true], [` (${stats.duration_sec}s)`, "#7dd3fc", false]],
                "", "#38bdf8",
                stats.daw_base_duration_sec != null
                    ? `Current DAW Output Duration (base timeline at current BPM: ${fmtTime(stats.daw_base_duration_sec)} / ${stats.daw_base_duration_sec}s)`
                    : "Current DAW Output Duration"
            ));
            durBar.appendChild(mkPill(
                stats.length_mode_active
                    ? [["Target ", "#94a3b8", false], [fmtTime(stats.target_duration_sec), "#c084fc", true], [` (${stats.target_duration_sec}s)`, "#d8b4fe", false]]
                    : [["Target ", "#64748b", false], ["Off", "#64748b", true]],
                "", stats.length_mode_active ? "#a855f7" : null, "Active Duration Mode Target Duration"
            ));
            panel.appendChild(durBar);
        }

        const infoBar = document.createElement("div");
        infoBar.className = "ss2-info-bar";
        const infoSub = document.createElement("span");
        infoSub.className = "ss2-info-subtitle";
        infoSub.textContent = "Current ABC info";
        infoBar.appendChild(infoSub);

        if (stats.total_bars > 0) {
            infoBar.appendChild(mkPill([["Bars ", "#94a3b8", false], [String(stats.total_bars), "#93c5fd", true]], "", "#3b82f6"));
            infoBar.appendChild(mkPill([
                ["♩=", "#94a3b8", false], [String(stats.effective_bpm), "#f9a8d4", true],
                [" · ", "#475569", false], [String(stats.effective_meter), "#e2e8f0", true],
                [" · ", "#475569", false], [String(stats.effective_key), "#fde047", true],
                [" · ", "#475569", false], [`L:1/${stats.effective_unit_denom}`, "#cbd5e1", false],
            ]));

            const tCache = ctx.tCache;
            const hasAudioHashes = Object.keys(ctx.cachedAudioHashes || {}).length > 0;
            if (hasAudioHashes && tCache && tCache.mode && tCache.mode !== ctx.curMode) {
                infoBar.appendChild(mkPill(`↻ Re-queue for ${ctx.curMode}`, "warn", "#f59e0b", `Current ABC was transcribed in '${tCache.mode}' mode. Queue to transcribe/load '${ctx.curMode}' mode.`));
            } else if (tCache && (tCache.hits > 0 || tCache.transcribed > 0)) {
                if (tCache.transcribed === 0 && tCache.hits > 0) {
                    infoBar.appendChild(mkPill([["⚡ Cached ", "#4ade80", true], [`(${tCache.hits})`, "#86efac", false], [" · ", "#475569", false], [tCache.mode, "#cbd5e1", true]], "", "#10b981", "All connected audio inputs loaded from cache"));
                } else if (tCache.hits > 0 && tCache.transcribed > 0) {
                    infoBar.appendChild(mkPill([["🔄 ", "#38bdf8", true], [`${tCache.transcribed} new`, "#7dd3fc", true], [" / ", "#475569", false], [`${tCache.hits} cached`, "#86efac", false], [" · ", "#475569", false], [tCache.mode, "#cbd5e1", true]], "", "#38bdf8", "Only changed audio inputs were transcribed"));
                } else {
                    infoBar.appendChild(mkPill([["🔄 Transcribed ", "#c084fc", true], [`(${tCache.transcribed})`, "#d8b4fe", false], [" · ", "#475569", false], [tCache.mode, "#cbd5e1", true]], "", "#a855f7", "Freshly transcribed with SheetSage2AudioToABC"));
                }
            }
            const insCount = Math.max(0, Number(stats.ins_note_count) || 0);
            const chordCount = Math.max(0, Number(stats.chord_count) || 0);
            const vocalCount = Math.max(0, Number(stats.vocal_note_count) || 0);
            const noteCounts = [
                ["🎸 ", "#38bdf8", false], [`${insCount}i`, "#38bdf8", true],
                [" · 🎼 ", "#fbbf24", false], [`${chordCount}c`, "#fbbf24", true],
            ];
            if (vocalCount === 0) {
                infoBar.appendChild(mkPill([...noteCounts, [" · 🛡 ", "#4ade80", false], ["0 vocal", "#4ade80", true]], "", "#10b981"));
            } else {
                infoBar.appendChild(mkPill([...noteCounts, [" · 🎤 ", "#f472b6", false], [`${vocalCount}v`, "#f472b6", true]]));
            }
            infoBar.appendChild(mkPill(stats.validation_ok ? "✓ SheetSage2 Valid" : `⚠ ${stats.validation_warnings?.[0] || "Check"}`, stats.validation_ok ? "ok" : "warn"));
        } else {
            const emptyHint = (Array.isArray(stats.validation_warnings) && stats.validation_warnings[0])
                || "Wire audio_encoder + audio_abc_main (AUDIO), Import MIDI, or use Display ABC from inputs";
            infoBar.appendChild(mkPill(emptyHint, "warn"));
        }
        panel.appendChild(infoBar);
        return panel;
    }

    // 5) Append Rules
    if (secId === "params") {
        return renderParamsPanel({
            state,
            showParams: isOpen,
            enableAutoSelect: ctx.enableAutoSelect,
            headerExtras: makeSectionExtras(secId, idxInOrder, ctx),
            setupDrag: (pEl, hEl) => setupSectionDrag(pEl, hEl, secId, ctx),
            onToggleShow: () => ctx.toggleSectionOpen(secId),
            onParamChange: (applyFn) => { ctx.pushUndo(); applyFn(); ctx.runLivePreview(); },
        });
    }

    // 6) DAW Controls (Simple DAW Preview)
    if (secId === "daw_controls") {
        const panel = document.createElement("div");
        panel.className = "ss2-panel ss2-panel-dawctrl";
        panel.appendChild(makeStandardHeader({
            secId, idxInOrder,
            titleText: "🎛 DAW Controls",
            hdrClass: "ss2-panel-hdr-dawctrl",
            panelEl: panel,
        }, ctx));
        if (!isOpen) return panel;

        const fmtDawTime = (sec) => {
            const tenthsTotal = Math.max(0, Math.round((Number(sec) || 0) * 10));
            const m = Math.floor(tenthsTotal / 600);
            const s = Math.floor((tenthsTotal % 600) / 10);
            const tenth = tenthsTotal % 10;
            return `${m}:${String(s).padStart(2, "0")}.${tenth}`;
        };

        const dawTransport = document.createElement("div");
        dawTransport.className = "ss2-subrow";
        const previewTitle = document.createElement("div");
        previewTitle.className = "ss2-subrow-title";
        previewTitle.innerHTML = `<strong>Simple DAW Preview:</strong> plays the current DAW with a selectable simple instrument sound (no downloads — built-in WebAudio synthesis)`;
        dawTransport.appendChild(previewTitle);

        const transportRow = document.createElement("div");
        transportRow.className = "ss2-daw-preview-row";

        const playBtn = document.createElement("button");
        playBtn.type = "button";
        playBtn.className = "ss2-btn primary";
        playBtn.textContent = "▶ Play";
        playBtn.title = "Syncs current DAW arrangement & plays audio preview";
        transportRow.appendChild(playBtn);

        const stopBtn = document.createElement("button");
        stopBtn.type = "button";
        stopBtn.className = "ss2-btn";
        stopBtn.textContent = "⏹ Stop";
        stopBtn.title = "Stop playback and return to the start";
        transportRow.appendChild(stopBtn);

        const seekWrap = document.createElement("div");
        seekWrap.className = "ss2-daw-seek-wrap";
        const curTimeLbl = document.createElement("span");
        curTimeLbl.className = "ss2-daw-time";
        curTimeLbl.title = "Current position";
        curTimeLbl.textContent = "0:00.0";
        const seekInp = document.createElement("input");
        seekInp.type = "range";
        seekInp.className = "ss2-daw-seek";
        seekInp.min = "0";
        seekInp.max = "0";
        seekInp.step = "0.01";
        seekInp.value = "0";
        seekInp.title = "Seek / scrub through the DAW preview";
        const totalTimeLbl = document.createElement("span");
        totalTimeLbl.className = "ss2-daw-time";
        totalTimeLbl.title = "Total DAW preview duration";
        totalTimeLbl.textContent = "/ 0:00.0";
        seekWrap.append(curTimeLbl, seekInp, totalTimeLbl);
        transportRow.appendChild(seekWrap);

        const previewBtn = document.createElement("button");
        previewBtn.className = "ss2-btn";
        previewBtn.textContent = "↻ Preview";
        previewBtn.title = "Re-sync ABC output, song info, and DAW playback preview from current arrangement";
        previewBtn.onclick = () => ctx.runLivePreview();
        transportRow.appendChild(previewBtn);

        const instWrap = document.createElement("div");
        instWrap.className = "ss2-mix-ch ss2-preview-instrument";
        const instLbl = document.createElement("span");
        instLbl.textContent = "🎹 Instrument:";
        const instSel = document.createElement("select");
        instSel.className = "ss2-select";
        instSel.style.cssText = "width:auto;font-size:10px;padding:1px 4px;";
        instSel.title = "Simple DAW Preview instrument sound (built-in WebAudio synthesis)";
        for (const [val, lbl] of PREVIEW_INSTRUMENTS) {
            const opt = document.createElement("option");
            opt.value = val;
            opt.textContent = lbl;
            if (val === ctx.synth.instrument) opt.selected = true;
            instSel.appendChild(opt);
        }
        instSel.value = ctx.synth.instrument;
        instSel.onchange = () => {
            ctx.synth.setInstrument(instSel.value);
            if (state.header) state.header.preview_instrument = instSel.value;
            ctx.syncWidget?.();
        };
        instWrap.append(instLbl, instSel);
        transportRow.appendChild(instWrap);

        dawTransport.appendChild(transportRow);

        // Volume controls in a dedicated row below: Master first, then Instrumental → Chords → Vocal.
        const mixerRow = document.createElement("div");
        mixerRow.className = "ss2-daw-mixer-row";
        for (const [key, label, dotColor, tip] of [
            ["master", "Master", "#a78bfa", "Master preview volume (scales all channels below)"],
            ["ins", "Instrumental", "#38bdf8", "Instrumental melody preview volume"],
            ["chords", "Chords", "#fbbf24", "Chords preview volume"],
            ["vocal", "Vocal", "#f472b6", "Vocal melody preview volume"],
        ]) {
            const ch = ctx.synth.mixer[key];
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
            mBtn.className = `ss2-mute-btn ${ch.muted ? "muted" : ""}`;
            mBtn.textContent = "M";
            mBtn.title = `Mute / Unmute ${label} in preview synth`;
            mBtn.onclick = () => {
                ch.muted = !ch.muted;
                mBtn.className = `ss2-mute-btn ${ch.muted ? "muted" : ""}`;
                ctx.synth.applyMixerGains();
            };
            const rng = document.createElement("input");
            rng.type = "range"; rng.min = 0; rng.max = 100;
            rng.value = Math.round(ch.vol * 100);
            rng.title = tip;
            rng.style.accentColor = dotColor;
            rng.oninput = () => { ch.vol = Number(rng.value) / 100; ctx.synth.applyMixerGains(); };
            wrap.append(dot, lbl, mBtn, rng);
            mixerRow.appendChild(wrap);
        }
        dawTransport.appendChild(mixerRow);
        panel.appendChild(dawTransport);

        const getTotalSec = () => Math.max(0, Number(ctx.playback?.duration_sec ?? ctx.stats?.duration_sec ?? 0));
        let isScrubbingSeek = false;
        let seekWasPlaying = false;
        let rafId = 0;

        const updateDawTransportUI = () => {
            const total = getTotalSec();
            const curRaw = (ctx.synth.isPlaying || ctx.synth.isPaused)
                ? ctx.synth.getCurrentTime()
                : Number(ctx.getDawSeekSec?.() || 0);
            const cur = Math.max(0, Math.min(total, Number(curRaw) || 0));
            seekInp.max = String(total > 0 ? total : 0);
            seekInp.disabled = total <= 0;
            if (!isScrubbingSeek) seekInp.value = String(cur);
            const shown = Math.max(0, Math.min(total, Number(seekInp.value) || 0));
            const pct = total > 0 ? (shown / total) * 100 : 0;
            seekInp.style.background = `linear-gradient(to right, #4ade80 0%, #4ade80 ${pct}%, #2a3346 ${pct}%, #2a3346 100%)`;
            curTimeLbl.textContent = fmtDawTime(isScrubbingSeek ? shown : cur);
            totalTimeLbl.textContent = total > 0 ? `/ ${fmtDawTime(total)}` : "/ 0:00.0";
            if (ctx.synth.isPlaying) {
                playBtn.textContent = "⏸ Pause";
                playBtn.title = "Pause playback";
            } else if (ctx.synth.isPaused) {
                playBtn.textContent = "▶ Resume";
                playBtn.title = "Resume playback from paused position";
            } else {
                playBtn.textContent = "▶ Play";
                playBtn.title = "Syncs current DAW arrangement & plays audio preview";
            }
            playBtn.disabled = false;
            stopBtn.disabled = !(ctx.synth.isPlaying || ctx.synth.isPaused);
        };
        const tick = () => {
            rafId = 0;
            if (!seekInp.isConnected) return;
            updateDawTransportUI();
            if (ctx.synth.isPlaying) rafId = requestAnimationFrame(tick);
        };
        const ensureTick = () => {
            if (!rafId && ctx.synth.isPlaying) rafId = requestAnimationFrame(tick);
        };

        playBtn.onclick = async () => {
            if (ctx.synth.isPlaying) {
                ctx.pauseDawPlayback?.();
                updateDawTransportUI();
                return;
            }
            if (ctx.synth.isPaused) {
                ctx.resumeDawPlayback?.();
                updateDawTransportUI();
                ensureTick();
                return;
            }
            playBtn.disabled = true;
            playBtn.textContent = "⏳ Syncing...";
            await ctx.startDawPlayback?.();
            if (playBtn.isConnected) {
                updateDawTransportUI();
                ensureTick();
            }
        };
        stopBtn.onclick = () => {
            ctx.stopDawPlayback?.();
            updateDawTransportUI();
        };

        seekInp.oninput = () => {
            isScrubbingSeek = true;
            const v = Number(seekInp.value) || 0;
            if (ctx.synth.isPlaying) {
                ctx.pauseDawPlayback?.();
                seekWasPlaying = true;
            }
            ctx.seekDawPlayback?.(v);
            ctx.setDawSeekSec?.(v);
            updateDawTransportUI();
        };
        const finishSeek = () => {
            if (!isScrubbingSeek) return;
            isScrubbingSeek = false;
            const v = Number(seekInp.value) || 0;
            ctx.seekDawPlayback?.(v);
            ctx.setDawSeekSec?.(v);
            if (seekWasPlaying && ctx.synth.isPaused) ctx.resumeDawPlayback?.();
            seekWasPlaying = false;
            updateDawTransportUI();
            ensureTick();
        };
        seekInp.onchange = finishSeek;
        seekInp.onpointerup = finishSeek;

        updateDawTransportUI();
        ensureTick();
        return panel;
    }

    // 7) DAW Timeline (includes inline Clip actions between pool and clip cards)
    if (secId === "daw_timeline") {
        const panel = document.createElement("div");
        panel.className = "ss2-panel ss2-panel-timeline";
        panel.appendChild(makeStandardHeader({
            secId, idxInOrder,
            titleText: `📋 DAW Timeline (${state.timeline.length} clips)`,
            hdrClass: "ss2-panel-hdr-timeline",
            panelEl: panel,
            rightExtras: [
                mkBtn("↺ Reset Timeline", "Reset only the DAW Timeline clips back to the loaded source sections", (e) => {
                    e.stopPropagation();
                    ctx.resetTimelineOnly();
                }),
            ],
        }, ctx));
        if (!isOpen) return panel;

        const inner = document.createElement("div");

        const poolBox = document.createElement("div");
        poolBox.className = "ss2-daw-poolbox";
        const poolHdr = document.createElement("div");
        poolHdr.className = "ss2-panel-header";
        poolHdr.style.cursor = "default";
        poolHdr.innerHTML = `<span>📚 Source Sections Pool (Click + to add to DAW Timeline)</span>`;
        poolBox.appendChild(poolHdr);

        const poolWrap = document.createElement("div");
        poolWrap.className = "ss2-pool";
        const srcEntries = Object.entries(sources);
        if (srcEntries.length === 0) {
            const emptyMsg = document.createElement("span");
            emptyMsg.style.cssText = "color:#64748b;font-size:10px;";
            emptyMsg.textContent = "No ABC sections loaded yet. Wire audio_encoder + audio_abc_main (AUDIO from Load Audio), click 📂 Import MIDI, use 📥 Display ABC from inputs, or click + Add Blank to start from scratch.";
            poolWrap.appendChild(emptyMsg);
        }
        for (const [srcId, srcData] of srcEntries) {
            for (const sec of (srcData.sections || [])) {
                const secCol = getSectionColor(sec.label);
                const chip = document.createElement("div");
                chip.className = "ss2-pool-chip";
                chip.style.borderColor = hexToRgba(secCol, 0.6);
                chip.style.borderLeftColor = secCol;
                chip.style.background = hexToRgba(secCol, 0.14);

                const tag = document.createElement("span");
                tag.className = "ss2-src-tag";
                tag.textContent = srcId === "main" ? "MAIN" : srcId.replace("append_", "APP");
                const info = document.createElement("span");
                info.textContent = `% ${sec.label} (${sec.bar_count}b · ${sec.key})`;
                const addBtn = mkBtn("+ Add", `Append % ${sec.label} to timeline`, () => {
                    ctx.pushUndo();
                    state.timeline.push({
                        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                        label: sec.label, selected: false, sel_order: 0,
                        remix_pct: -1, mirror: false, transpose: 0,
                        chord_preset: "none", custom_chords: "",
                        segments: [{ source: srcId, section_idx: sec.section_idx, start_bar: 0, end_bar: sec.bar_count }],
                    });
                    state.timeline_cleared = false;
                    ctx.runLivePreview();
                }, false, "primary");
                chip.append(tag, info, addBtn);
                poolWrap.appendChild(chip);
            }
        }

        // Ending clip generator — always available (even on a fresh node / blank DAW).
        {
            const endCol = getSectionColor("outro");
            const endChip = document.createElement("div");
            endChip.className = "ss2-pool-chip";
            endChip.style.borderColor = hexToRgba(endCol, 0.7);
            endChip.style.borderLeftColor = endCol;
            endChip.style.background = hexToRgba(endCol, 0.22);

            const endTag = document.createElement("span");
            endTag.className = "ss2-src-tag";
            endTag.textContent = "GEN";
            const endSel = document.createElement("select");
            endSel.className = "ss2-select";
            endSel.style.cssText = "width:auto;font-size:10px;padding:1px 4px;";
            endSel.title = "Ending (Outro) style used by + Add Ending (Outro). Outputs with no Ending (Outro) last clip (% outro) automatically get an ABC Fade Out ending (2-bar tied tonic hold + 2 silent tail bars). Works even on a fresh node / blank timeline using current header meter/key/BPM.";
            const curPick = state.header?.ending_picker || "flourish";
            for (const [ev, elbl] of ENDING_OPTIONS) {
                const o = document.createElement("option");
                o.value = ev; o.textContent = elbl;
                if (ev === curPick) o.selected = true;
                endSel.appendChild(o);
            }
            endSel.onchange = () => { state.header.ending_picker = endSel.value; ctx.syncWidget(); };
            const addEndBtn = mkBtn("+ Add Ending (Outro)", "Generate an editable Ending (Outro) clip (% outro) and append it (works on fresh/blank timelines; all styles end on a full held tonic bar + 2 silent tail bars)", () => ctx.addGeneratedEndingClip(), false, "accent");
            endChip.append(endTag, endSel, addEndBtn);
            poolWrap.appendChild(endChip);
        }

        // BLANK clip generator — always available (even on a fresh node with no ABC inputs)
        const blankCol = "#818cf8";
        const blankChip = document.createElement("div");
        blankChip.className = "ss2-pool-chip";
        blankChip.style.borderColor = hexToRgba(blankCol, 0.65);
        blankChip.style.borderLeftColor = blankCol;
        blankChip.style.background = hexToRgba(blankCol, 0.16);
        const blankTag = document.createElement("span");
        blankTag.className = "ss2-src-tag";
        blankTag.textContent = "BLANK";
        const blankInfo = document.createElement("span");
        blankInfo.textContent = "Empty editable clip (8 bars · draw notes in Piano Roll)";
        const addBlankBtn = mkBtn("+ Add Blank", "Append an empty editable BLANK clip to the DAW Timeline — open its Piano Roll to start drawing notes and chords", () => ctx.addBlankClip(), false, "primary");
        blankChip.append(blankTag, blankInfo, addBlankBtn);
        poolWrap.appendChild(blankChip);
        poolBox.appendChild(poolWrap);
        inner.appendChild(poolBox);

        // Inline DAW Clip actions — between Source Sections Pool and the clip cards
        const clipActionsBar = document.createElement("div");
        clipActionsBar.className = "ss2-subrow ss2-daw-inline-actions";
        const clipActionsTopLine = document.createElement("div");
        clipActionsTopLine.className = "ss2-daw-actions-line";
        const clipActionsLbl = document.createElement("span");
        clipActionsLbl.className = "ss2-daw-inline-lbl";
        clipActionsLbl.textContent = "✂ Clip actions:";
        clipActionsTopLine.appendChild(clipActionsLbl);
        const clipActionsRandomizeLine = document.createElement("div");
        clipActionsRandomizeLine.className = "ss2-daw-actions-line";
        const clipActionsOrderLine = document.createElement("div");
        clipActionsOrderLine.className = "ss2-daw-actions-line ss2-daw-order-row";

        const addActionGroup = (parent, title, titleColor, buttons) => {
            const group = document.createElement("div");
            group.className = "ss2-daw-action-group";
            const catLbl = document.createElement("span");
            catLbl.className = "ss2-daw-cat-lbl";
            catLbl.textContent = title;
            if (titleColor) catLbl.style.color = titleColor;
            group.appendChild(catLbl);
            for (const b of buttons) group.appendChild(b);
            parent.appendChild(group);
        };

        const hasClips = state.timeline.length > 0;
        const hasMultiClips = state.timeline.length > 1;
        const shuffleScopeCount = ctx.selectedCount > 0 ? ctx.selectedCount : state.timeline.length;
        const hasShuffleTargets = shuffleScopeCount > 1;
        const shuffleScopeLabel = ctx.selectedCount > 0
            ? `selected clips (${ctx.selectedCount})`
            : "all clips";

        // Selections: preserves the existing buttons, order, and functions.
        const selectionButtons = [
            mkBtn("☑ All", "Select all clips in timeline order", () => ctx.selectAllClips(), !hasClips, "daw-blue"),
            mkBtn("☐ None", "Clear selection", () => ctx.clearClipSelection(), ctx.selectedCount === 0, "daw-slate"),
            mkBtn(`⊕ Merge Sel (${ctx.selectedCount})`, "Merge selected clips in selection order (#1 → #2 → #3...)", () => ctx.mergeClipsByIndices(ctx.selOrderList), ctx.selectedCount < 2, "accent"),
            mkBtn(`⧉ Duplicate ${ctx.scopeLabel}`, "Duplicate selected clips (or all existing clips) and append", () => ctx.duplicateClips(false), !hasClips, "daw-cyan"),
            mkBtn(`⧉⇄ Mirror Dup ${ctx.scopeLabel}`, "Duplicate selected (or all) clips in reversed order with bar-mirroring", () => ctx.duplicateClips(true), !hasClips, "daw-indigo"),
            mkBtn(`⇄ Flip ${ctx.scopeLabel}`, "Reverse order & mirror bars of selected (or all) clips in place", () => ctx.flipClips(), !hasClips, "daw-amber"),
        ];
        if (ctx.selectedCount > 0) {
            selectionButtons.push(mkBtn(`✕ Del (${ctx.selectedCount})`, "Delete selected clips", () => ctx.deleteSelectedClips(), false, "danger"));
        }
        addActionGroup(clipActionsTopLine, "Selections:", "#c4b5fd", selectionButtons);

        // Shuffle: labels/positions/both plus per-component note & chord shuffles.
        // Scope automatically follows selection when any clips are selected (else all clips).
        addActionGroup(clipActionsTopLine, "Shuffle:", "#5eead4", [
            mkBtn("% titles", `Randomly shuffle the % titles (labels) among ${shuffleScopeLabel} — clip positions stay fixed; includes BLANK / custom clips`, () => ctx.shuffleClipTitles(), !hasShuffleTargets, "daw-pink"),
            mkBtn("Clips", `Randomly shuffle clip positions among ${shuffleScopeLabel} — each clip keeps its own % title`, () => ctx.shuffleClipPositions(), !hasShuffleTargets, "daw-teal"),
            mkBtn("Both", `Randomly shuffle both % titles and clip positions independently among ${shuffleScopeLabel}`, () => ctx.shuffleBothClipsAndTitles(), !hasShuffleTargets, "daw-violet"),
            mkBtn("🎸 Instrumental Notes", `Randomly shuffle instrumental note pitches across all instrumental note slots in ${shuffleScopeLabel} (rhythm slots/durations preserved; affected clips bake to custom bars)`, () => ctx.shuffleVoiceEvents?.("ins"), !hasClips, "daw-ins"),
            mkBtn("🎼 Chords", `Randomly shuffle chord symbols across all chord slots in ${shuffleScopeLabel} (chord timing preserved; affected clips bake to custom bars)`, () => ctx.shuffleVoiceEvents?.("chords"), !hasClips, "daw-chords"),
            mkBtn("🎤 Vocal Notes", `Randomly shuffle vocal note pitches across all vocal note slots in ${shuffleScopeLabel} (rhythm slots/durations preserved; affected clips bake to custom bars)`, () => ctx.shuffleVoiceEvents?.("vocal"), !hasClips, "daw-vocal"),
            mkBtn("🧩 All Contents", `Randomly shuffle instrumental notes, chords, and vocal notes all at once across ${shuffleScopeLabel} (rhythm/chord slots preserved; affected clips bake to custom bars)`, () => ctx.shuffleVoiceEvents?.(["ins", "chords", "vocal"]), !hasClips, "daw-green"),
            mkBtn("💥 All", `Complete chaos: shuffle % titles, clip positions, and all instrumental/chord/vocal contents together across ${shuffleScopeLabel}`, () => ctx.shuffleEverything?.(), !hasClips, "danger"),
        ]);

        // Randomize: replaces targeted contents/titles (or rebuilds the timeline) with wild random data.
        const randomizeRules = ctx.randomizeRules === "wild" ? "wild" : "structured";
        const randomizeRuleTip = "Structured: keeps each bar's key/meter/BPM, generates random 16th-grid notes and one random chord per bar. Wild: also randomizes key/meter/BPM per bar and allows multiple random chords per bar at random offsets.";
        const rulesWrap = document.createElement("span");
        rulesWrap.className = "ss2-daw-rules-wrap";
        rulesWrap.title = randomizeRuleTip;
        const rulesLbl = document.createElement("span");
        rulesLbl.textContent = "Rules:";
        rulesLbl.title = randomizeRuleTip;
        const rulesSel = document.createElement("select");
        rulesSel.className = "ss2-select";
        rulesSel.title = randomizeRuleTip;
        for (const [val, lbl] of [["structured", "Structured"], ["wild", "🌪 Wild"]]) {
            const o = document.createElement("option");
            o.value = val;
            o.textContent = lbl;
            if (val === randomizeRules) o.selected = true;
            rulesSel.appendChild(o);
        }
        rulesSel.onchange = () => ctx.setRandomizeRules?.(rulesSel.value);
        rulesWrap.append(rulesLbl, rulesSel);
        const randomizeRuleNote = randomizeRules === "wild"
            ? "🌪 Wild: random key/meter/BPM + multi-chords"
            : "Structured: keeps bar key/meter/BPM";
        addActionGroup(clipActionsRandomizeLine, "Randomize:", "#f87171", [
            rulesWrap,
            mkBtn("% titles", `Assign completely random % section titles to ${shuffleScopeLabel} (positions fixed; ${randomizeRuleNote})`, () => ctx.randomizeTitles?.(), !hasClips, "daw-pink"),
            mkBtn("Clips", `Replace the timeline with 3–7 brand-new random BLANK clips (2–12 bars each, random % titles)${randomizeRules === "wild" ? " and random key/meter/BPM per bar" : ""} — ignores selection`, () => ctx.randomizeClipsSetup?.(), false, "daw-teal"),
            mkBtn("Both", "Reverse-randomize both: rebuild the timeline with random blank clips and re-roll random % titles", () => ctx.randomizeBoth?.(), false, "daw-violet"),
            mkBtn("🎸 Instrumental Notes", `Replace instrumental notes in ${shuffleScopeLabel} with random generated notes (${randomizeRuleNote})`, () => ctx.randomizeClipContents?.(["ins"]), !hasClips, "daw-ins"),
            mkBtn("🎼 Chords", `Replace chords in ${shuffleScopeLabel} with random generated chords (${randomizeRuleNote})`, () => ctx.randomizeClipContents?.(["chords"]), !hasClips, "daw-chords"),
            mkBtn("🎤 Vocal Notes", `Replace vocal notes in ${shuffleScopeLabel} with random generated notes (${randomizeRuleNote})`, () => ctx.randomizeClipContents?.(["vocal"]), !hasClips, "daw-vocal"),
            mkBtn("🧩 All Contents", `Replace instrumental notes, chords, and vocal notes in ${shuffleScopeLabel} with random generated data (${randomizeRuleNote})`, () => ctx.randomizeClipContents?.(["ins", "chords", "vocal"]), !hasClips, "daw-green"),
            mkBtn("💥 All", `Complete chaos: replace the timeline with random blank clips, random % titles, and random instrumental notes + chords + vocal notes (${randomizeRuleNote}) — ignores selection`, () => ctx.randomizeAllChaos?.(), false, "danger"),
        ]);

        // Order Timeline + Order % titles stay together in one single row.
        // Order Timeline: reorders the clips together with their labels.
        addActionGroup(clipActionsOrderLine, "Order Timeline:", "#fb923c", [
            mkBtn("Main", ctx.hasMainSourceSections ? "Reorder existing clips by abc_main section order (content/labels travel with each clip; unmatched clips stay last)" : "No abc_main source sections loaded to order by", () => ctx.orderTimelineByMain(), !hasMultiClips || !ctx.hasMainSourceSections, "daw-blue"),
            mkBtn("Intro to Outro", "Order clips in a model-agnostic song flow: Intro first, Outro last, middle arranged into typical Verse / Pre-Chorus / Chorus / Bridge alternation", () => ctx.orderTimelineIntroToOutro(), !hasMultiClips, "daw-green"),
            mkBtn("Most bars", "Order clips by most bars first, least bars last", () => ctx.orderTimelineByBars(true), !hasMultiClips, "daw-orange"),
            mkBtn("Least bars", "Order clips by least bars first, most bars last", () => ctx.orderTimelineByBars(false), !hasMultiClips, "daw-sky"),
        ]);

        // Order % titles: changes only the labels, clip positions stay fixed.
        addActionGroup(clipActionsOrderLine, "Order % titles:", "#f472b6", [
            mkBtn("Main", ctx.hasMainSourceSections ? "Sort existing % titles by abc_main section order — clip positions stay fixed" : "No abc_main source sections loaded to order titles by", () => ctx.orderTitlesByMain(), !hasMultiClips || !ctx.hasMainSourceSections, "daw-blue"),
            mkBtn("Intro to Outro", "Assign % Intro to the first clip, % Outro to the last, and arrange middle % titles in a model-agnostic song order — clip positions stay fixed", () => ctx.orderTitlesIntroToOutro(), !hasMultiClips, "daw-green"),
            mkBtn("Lyrics input", ctx.hasLyricsSections ? "Assign % titles from the [ ] sections of the connected lyrics input (popup if section count differs; cycles when fewer; clip positions stay fixed)" : "Connect a ComfyUI Text (Multiline) node to the lyrics input with [ ] sections and queue once first", () => ctx.orderTitlesByLyricsInput(), !ctx.hasLyricsSections || !hasClips, "daw-pink"),
        ]);

        clipActionsBar.append(clipActionsTopLine, clipActionsRandomizeLine, clipActionsOrderLine);
        inner.appendChild(clipActionsBar);

        const rankByClipId = {};
        ctx.selOrderList.forEach((clipIdx, rankIdx) => {
            const c = state.timeline[clipIdx];
            if (c) rankByClipId[c.id] = rankIdx + 1;
        });

        const tlWrap = document.createElement("div");
        tlWrap.className = "ss2-timeline";
        state.timeline.forEach((clip, idx) => {
            const { bars, srcTags, clipPrev } = ctx.getClipBarInfo(clip, idx);
            const { card, inputToRefocus: refEl } = renderDawClipCard({
                clip, idx,
                totalClips: state.timeline.length,
                bars, srcTags, clipPrev, rankByClipId,
                activePlayIdx: ctx.activePlayIdx,
                openSplitClipId: ctx.openSplitClipId,
                userPresets: ctx.userPresets,
                lastFocusTarget: ctx.lastFocusTarget,
                enableAutoSelect: ctx.enableAutoSelect,
                onToggleSelect: (checked) => ctx.toggleClipSelect(clip, checked),
                onChangeLabel: (val) => { ctx.pushUndo(); clip.label = val; ctx.runLivePreview(); },
                onDelete: () => {
                    ctx.pushUndo();
                    state.timeline.splice(idx, 1);
                    if (state.timeline.length === 0) state.timeline_cleared = true;
                    ctx.runLivePreview();
                },
                onOpenPianoRoll: () => ctx.openClipPianoRoll(clip, idx),
                onChangePreset: (val) => { ctx.pushUndo(); clip.chord_preset = val; ctx.runLivePreview(); },
                onChangeCustomChords: (val) => { ctx.pushUndo(); ctx.setLastFocusTarget({ clipId: clip.id, field: "custom_chords" }); clip.custom_chords = val; ctx.runLivePreview(); },
                onMove: (dir) => {
                    const tgt = idx + dir;
                    if (tgt >= 0 && tgt < state.timeline.length) {
                        ctx.pushUndo();
                        [state.timeline[idx], state.timeline[tgt]] = [state.timeline[tgt], state.timeline[idx]];
                        ctx.runLivePreview();
                    }
                },
                onDuplicate: () => {
                    ctx.pushUndo();
                    const copy = JSON.parse(JSON.stringify(clip));
                    copy.id = `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                    copy.selected = false; copy.sel_order = 0;
                    state.timeline.splice(idx + 1, 0, copy);
                    ctx.runLivePreview();
                },
                onToggleSplit: () => ctx.setOpenSplitClipId(ctx.openSplitClipId === clip.id ? null : clip.id),
                onSplitAtBar: (splitAt) => ctx.splitClipAtBar(clip, idx, splitAt),
                onMergeNext: () => { if (idx < state.timeline.length - 1) ctx.mergeClipsByIndices([idx, idx + 1]); },
                onMirror: () => {
                    ctx.pushUndo();
                    if (Array.isArray(clip.custom_bars) && clip.custom_bars.length) clip.custom_bars = clip.custom_bars.slice().reverse();
                    else clip.mirror = !clip.mirror;
                    ctx.runLivePreview();
                },
                onChangeRemix: (val) => { ctx.pushUndo(); ctx.setLastFocusTarget({ clipId: clip.id, field: "remix" }); clip.remix_pct = val; ctx.runLivePreview(); },
                onChangeTranspose: (val) => { ctx.pushUndo(); ctx.setLastFocusTarget({ clipId: clip.id, field: "transpose" }); clip.transpose = val; ctx.runLivePreview(); },
                onClearFocusTarget: (field) => {
                    if (ctx.lastFocusTarget?.clipId === clip.id && ctx.lastFocusTarget?.field === field) ctx.setLastFocusTarget(null);
                },
                onDragDropReorder: (fromIdx, toIdx) => {
                    ctx.pushUndo();
                    const [moved] = state.timeline.splice(fromIdx, 1);
                    state.timeline.splice(toIdx, 0, moved);
                    ctx.runLivePreview();
                },
            });
            if (refEl) ctx.onInputRefocus(refEl);
            tlWrap.appendChild(card);
        });
        inner.appendChild(tlWrap);
        panel.appendChild(inner);
        return panel;
    }

    return null;
}