import { hexToRgba } from "./synth.js";

export const MULTIPLIER_OPTIONS = [
    ["0.25", "0.25x"],
    ["0.5", "0.5x"],
    ["0.75", "0.75x"],
    ["1", "1.0x"],
    ["1.25", "1.25x"],
    ["1.5", "1.5x"],
    ["1.75", "1.75x"],
    ["2", "2.0x"],
    ["2.25", "2.25x"],
    ["2.5", "2.5x"],
    ["2.75", "2.75x"],
    ["3", "3.0x"],
    ["3.25", "3.25x"],
    ["3.5", "3.5x"],
    ["3.75", "3.75x"],
    ["4", "4.0x"],
];

const VOICE_MODE_OPTIONS = [
    ["both", "Inst. + Chords + Vocal (Standard)"],
    ["inst_takeover", "Inst. Takeover (Vocal → Inst. + Mute Vocal)"],
    ["inst_fill_rests", "Inst. Fill Rests (Keep Inst. + Fill from Vocal)"],
    ["inst_takeover_no_chords", "Inst. Takeover — No Chords (YuE2 melody)"],
    ["ins_only", "Inst. Only + Chords (Mute Vocal)"],
    ["ins_only_no_chords", "Inst. Only, No Chords (Mute Vocal & Chords)"],
    ["melody_only", "Melody Only (Both Voices, No Chords)"],
    ["vocal_only", "Vocal Only + Chords (Mute Inst.)"],
    ["vocal_only_no_chords", "Vocal Only, No Chords (Mute Inst. & Chords)"],
    ["spoken_word", "Chords Only (Spoken Word)"],
];

const PARSE_COMBO_BUTTONS = [
    { value: "all", label: "🎸🎼🎤 All", color: "#a855f7", tip: "Standard: Instrumental + Chords + Vocal (Voice Mode applies)" },
    { value: "ins+chords", label: "🎸🎼 Inst. + Chords", color: "#22d3ee", tip: "Instrumental notes + chord symbols (all vocals removed)" },
    { value: "ins+vocal", label: "🎸🎤 Inst. + Vocal", color: "#818cf8", tip: "Instrumental + Vocal melody notes (all chords removed)" },
    { value: "chords+vocal", label: "🎼🎤 Chords + Vocal", color: "#f59e0b", tip: "Chord symbols + Vocal melody notes (all instrumental notes removed)" },
];

const PARSE_ONLY_LABELS = {
    ins: "🎸 Inst. Only",
    chords: "🎼 Chords Only",
    vocal: "🎤 Vocal Only",
};

const PARSE_TO_VOICE_MODE = {
    "ins+chords": "ins_only",
    "ins+vocal": "melody_only",
    "chords+vocal": "vocal_only",
    "ins": "ins_only_no_chords",
    "chords": "spoken_word",
    "vocal": "vocal_only_no_chords",
};

const PARSE_ONLY_TOOLTIP = {
    ins: "Instrumental Only: completely removes all chords and all vocal notes (non-destructive — DAW notes stay intact). Lights cyan when active.",
    chords: "Chords Only: completely removes all instrumental and vocal notes, keeping only chord symbols. Lights amber when active.",
    vocal: "Vocal Only: completely removes all instrumental notes and chords, keeping only vocal melody notes. Lights pink when active.",
};

function parseComboHas(combo, part) {
    if (combo === "all") return true;
    if (combo === part) return true;
    return String(combo || "").split("+").includes(part);
}

export function renderInstrumentalLockPanel({
    state,
    showPanel,
    parseCombo = "all",
    noteMergeActive = false,
    showLyricsDrawer = false,
    showInstAbcDrawer = false,
    showChordsAbcDrawer = false,
    showVocalAbcDrawer = false,
    onToggleLyricsDrawer = null,
    onToggleInstAbcDrawer = null,
    onToggleChordsAbcDrawer = null,
    onToggleVocalAbcDrawer = null,
    onToggleShow,
    onSetParseCombo = null,
    onParamChange,
    enableAutoSelect,
    headerExtras = null,
    setupDrag = null,
}) {
    const combo = String(parseCombo || "all");
    const isCustomCombo = combo !== "all";
    const hasVocal = parseComboHas(combo, "vocal");
    const hasChords = parseComboHas(combo, "chords");

    const panel = document.createElement("div");
    panel.className = "ss2-panel ss2-panel-instrlock";
    const hdr = document.createElement("div");
    hdr.className = `ss2-panel-header ss2-panel-hdr-instrlock${showPanel ? "" : " collapsed"}`;

    const hdrLeft = document.createElement("div");
    hdrLeft.className = "ss2-hdr-left";
    if (headerExtras?.gripEl) hdrLeft.appendChild(headerExtras.gripEl);
    const titleSpan = document.createElement("span");
    titleSpan.textContent = "🛡 ABC Inst./Chords/Vocal Lock";
    hdrLeft.appendChild(titleSpan);
    hdr.appendChild(hdrLeft);

    const hdrRight = document.createElement("div");
    hdrRight.className = "ss2-hdr-right";

    const mkLockBtn = (label, value, active, activeCls) => {
        const b = document.createElement("button");
        b.className = `ss2-btn tiny${active ? ` ${activeCls}` : ""}`;
        b.textContent = label;
        b.title = noteMergeActive
            ? "Note Merging is active — turn Note Merging Off to use this quick preset."
            : `${PARSE_ONLY_TOOLTIP[value]}${active ? " Click to turn OFF (restore All)." : " Click to activate this pure-only preset."}`;
        b.disabled = Boolean(noteMergeActive);
        b.onclick = (e) => {
            e.stopPropagation();
            onSetParseCombo?.(active ? "all" : value);
        };
        return b;
    };

    const insOnlyBtn = mkLockBtn("🎸 Instrumental Only", "ins", combo === "ins", "inst-only-on");
    const chordsOnlyBtn = mkLockBtn("🎼 Chords Only", "chords", combo === "chords", "chords-only-on");
    const vocalOnlyBtn = mkLockBtn("🎤 Vocal Only", "vocal", combo === "vocal", "vocal-only-on");
    hdrRight.append(insOnlyBtn, chordsOnlyBtn, vocalOnlyBtn);

    if (headerExtras?.toolsEl) hdrRight.appendChild(headerExtras.toolsEl);

    const caret = document.createElement("span");
    caret.textContent = showPanel ? "▾" : "▸";
    hdrRight.appendChild(caret);

    hdr.appendChild(hdrRight);
    hdr.onclick = onToggleShow;
    if (typeof setupDrag === "function") setupDrag(panel, hdr);
    panel.appendChild(hdr);

    if (!showPanel) return panel;

    // Parse Mode combo buttons (Remix-Mode style) — all possible component combinations
    // for the main abc output; overrides the title-bar pure-only quick presets.
    const parseRow = document.createElement("div");
    parseRow.className = "ss2-subrow ss2-instrlock-parse-row";
    const parseTip = "Parse Mode: choose which of Instrumental notes, Chords, and Vocal notes are included in the main abc output (non-destructive). Selecting a combo overrides the title-bar Instrumental/Chords/Vocal Only quick presets; the separate stem outputs always stay pure (instrumental_abc, chords_abc, vocal_abc).";
    parseRow.title = parseTip;
    const parseLbl = document.createElement("span");
    parseLbl.style.cssText = "color:#e2e8f0;font-weight:600;margin-right:2px;white-space:nowrap;";
    parseLbl.textContent = "🎚 Parse Mode:";
    parseLbl.title = parseTip;
    parseRow.appendChild(parseLbl);
    for (const pc of PARSE_COMBO_BUTTONS) {
        const isActive = combo === pc.value;
        const pb = document.createElement("button");
        pb.type = "button";
        pb.className = "ss2-mode-btn";
        pb.textContent = `${isActive ? "●" : "○"} ${pc.label}`;
        pb.title = noteMergeActive
            ? "Note Merging is active — turn Note Merging Off to use Parse Mode."
            : `${pc.tip}${isActive ? " (ACTIVE)" : ""}`;
        pb.disabled = Boolean(noteMergeActive);
        if (isActive) {
            pb.style.background = hexToRgba(pc.color, 0.28);
            pb.style.borderColor = pc.color;
            pb.style.color = "#ffffff";
            pb.style.boxShadow = `0 0 0 1px ${hexToRgba(pc.color, 0.55)}`;
        } else {
            pb.style.borderColor = hexToRgba(pc.color, 0.35);
            pb.style.color = hexToRgba(pc.color, 0.85);
        }
        pb.onclick = (e) => {
            e.stopPropagation();
            if (!isActive) onSetParseCombo?.(pc.value);
        };
        parseRow.appendChild(pb);
    }
    panel.appendChild(parseRow);

    const groupsWrap = document.createElement("div");
    groupsWrap.className = "ss2-param-groups";

    const grp = document.createElement("div");
    grp.className = "ss2-param-group";
    grp.style.borderLeftColor = "#10b981";
    grp.style.background = hexToRgba("#10b981", 0.06);
    const ttl = document.createElement("div");
    ttl.className = "ss2-param-group-title";
    ttl.style.color = "#10b981";
    ttl.textContent = "Voices & Isolation Guard";
    grp.appendChild(ttl);
    const groupBody = document.createElement("div");
    groupBody.className = "ss2-instrlock-group-body";
    const sub = document.createElement("div");
    sub.className = "ss2-param-subgrid";
    groupBody.appendChild(sub);
    grp.appendChild(groupBody);
    groupsWrap.appendChild(grp);

    const addField = (label, helpText, el) => {
        const f = document.createElement("div");
        f.className = "ss2-field";
        const lbl = document.createElement("label");
        lbl.innerHTML = `<span>${label}</span><span class="ss2-help" title="${helpText}">?</span>`;
        f.appendChild(lbl);
        f.appendChild(el);
        sub.appendChild(f);
    };

    const mkSelect = (opts, val, onChange, extra = {}) => {
        const sel = document.createElement("select");
        sel.className = "ss2-select";
        let matchedValue = null;
        for (const [v, lbl] of opts) {
            const o = document.createElement("option");
            o.value = v;
            o.textContent = lbl;
            if (matchedValue === null && String(v) === String(val)) {
                o.selected = true;
                matchedValue = String(v);
            }
            sel.appendChild(o);
        }
        if (matchedValue !== null) sel.value = matchedValue;
        sel.onchange = () => {
            onParamChange(() => onChange(sel.value));
        };
        if (extra.disabled) {
            sel.disabled = true;
            sel.style.opacity = "0.65";
        }
        if (extra.title) sel.title = extra.title;
        return sel;
    };

    const h = state.header;
    const rawVm = String(h.voice_mode || "both");
    const mappedVm = isCustomCombo ? (PARSE_TO_VOICE_MODE[combo] || rawVm) : rawVm;

    // Voice Mode is locked to the dropdown option equivalent of the selected Parse Mode
    // for any non-All combo; in All (Standard) mode the raw user choice is used/editable.
    let voiceExtra = {};
    let voiceHelp = "Choose how V: Vocal & V: Ins are emitted. 'Inst. Takeover' moves Vocal melody into the Instrumental track and mutes V: Vocal.";
    if (noteMergeActive) {
        voiceExtra = { disabled: true, title: "Note Merging is active — Voice Mode is overridden for main abc." };
        voiceHelp = "Note Merging is active and overrides Voice Mode / Parse Mode for main abc. Turn Note Merging Off in the Note Merging panel to use these controls.";
    } else if (isCustomCombo) {
        voiceExtra = { disabled: true, title: "Locked to the Voice Mode equivalent of the selected Parse Mode (Raw override only applies in All/Standard parse mode)." };
        voiceHelp = "Parse Mode is active: Voice Mode is locked to the matching dropdown option for this combo (its raw selection is preserved for All/Standard mode).";
    }
    addField(
        "V: Voice Mode",
        voiceHelp,
        mkSelect(VOICE_MODE_OPTIONS, mappedVm, (v) => (h.voice_mode = v), voiceExtra)
    );

    const noVocalCombo = isCustomCombo && !hasVocal;
    const keepLabelsForcedOff = combo === "vocal";
    const effNeutralize = noVocalCombo ? true : (keepLabelsForcedOff ? false : Boolean(h.neutralize_vocal_labels));
    let neutralizeExtra = {};
    if (noVocalCombo) neutralizeExtra = { disabled: true, title: "Forced ON — Parse Mode has no vocal component (instrumental/chords guard)" };
    else if (keepLabelsForcedOff) neutralizeExtra = { disabled: true, title: "Forced OFF for Vocal Only (keeps vocal section labels)" };
    addField(
        "Neutralize Labels",
        "Rewrite % verse/% chorus/% bridge to % instrumental/% solo/% interlude in output ABC so YuE2 doesn't expect a singer.",
        mkSelect(
            [["false", "No (Keep Labels)"], ["true", "Yes (Instrumental Tags)"]],
            String(effNeutralize),
            (v) => (h.neutralize_vocal_labels = v === "true"),
            neutralizeExtra
        )
    );

    const effExplicitZ = noVocalCombo ? true : Boolean(h.explicit_z_rests_in_vocal);
    addField(
        "Explicit 'z' in Vocal",
        "Emit explicit per-bar z32 rests instead of compressed Z4 rests on un-chorded empty bars.",
        mkSelect(
            [["false", "No (Compact Z)"], ["true", "Yes (Explicit z Rests)"]],
            String(effExplicitZ),
            (v) => (h.explicit_z_rests_in_vocal = v === "true"),
            noVocalCombo ? { disabled: true, title: "Forced ON while Parse Mode has no vocal component" } : {}
        )
    );

    // Inst. Lyrics button sits immediately to the right of Explicit 'z' in Vocal;
    // its ? aligns on the same label row as the other field ?s (top-right of cell).
    const lyricsHelpText = "Reference empty section lyrics that might or might not help with getting vocal only tracks";
    const lyricsField = document.createElement("div");
    lyricsField.className = "ss2-field ss2-instrlock-lyrics-field";
    const lyricsLbl = document.createElement("label");
    lyricsLbl.innerHTML = `<span></span><span class="ss2-help" title="${lyricsHelpText}">?</span>`;
    const lyricsBtn = document.createElement("button");
    lyricsBtn.className = `ss2-btn ss2-instrlock-lyrics-btn${showLyricsDrawer ? " primary" : ""}`;
    lyricsBtn.textContent = "📝 Inst. Lyrics";
    lyricsBtn.title = lyricsHelpText;
    lyricsBtn.onclick = (e) => {
        e.stopPropagation();
        onToggleLyricsDrawer?.();
    };
    lyricsField.append(lyricsLbl, lyricsBtn);
    sub.appendChild(lyricsField);

    const actionsWrap = document.createElement("div");
    actionsWrap.className = "ss2-instrlock-buttons";

    const instAbcBtn = document.createElement("button");
    instAbcBtn.className = `ss2-btn${showInstAbcDrawer ? " primary" : ""}`;
    instAbcBtn.textContent = "🎸 Display Instrumental Only ABC";
    instAbcBtn.title = "Show/hide the Instrumental Only ABC panel below ABC Inst./Chords/Vocal Lock (pure instrumental notes — same as the instrumental_abc output)";
    instAbcBtn.onclick = (e) => {
        e.stopPropagation();
        onToggleInstAbcDrawer?.();
    };

    const chordsAbcBtn = document.createElement("button");
    chordsAbcBtn.className = `ss2-btn${showChordsAbcDrawer ? " primary" : ""}`;
    chordsAbcBtn.textContent = "🎼 Display Chords Only ABC";
    chordsAbcBtn.title = "Show/hide the Chords Only ABC panel below ABC Inst./Chords/Vocal Lock (chords only — same as the chords_abc output)";
    chordsAbcBtn.onclick = (e) => {
        e.stopPropagation();
        onToggleChordsAbcDrawer?.();
    };

    const vocalAbcBtn = document.createElement("button");
    vocalAbcBtn.className = `ss2-btn${showVocalAbcDrawer ? " primary" : ""}`;
    vocalAbcBtn.textContent = "🎤 Display Vocal Only ABC";
    vocalAbcBtn.title = "Show/hide the Vocal Only ABC panel below ABC Inst./Chords/Vocal Lock (pure vocal notes — same as the vocal_abc output)";
    vocalAbcBtn.onclick = (e) => {
        e.stopPropagation();
        onToggleVocalAbcDrawer?.();
    };

    actionsWrap.append(instAbcBtn, chordsAbcBtn, vocalAbcBtn);
    grp.appendChild(actionsWrap);

    panel.appendChild(groupsWrap);

    if (noteMergeActive) {
        const note = document.createElement("div");
        note.className = "ss2-instrlock-note merge-on";
        note.textContent = "Note Merging is active and overrides Parse Mode, the title-bar quick presets, and Voice Mode for main abc only. Turn Note Merging Off in the Note Merging panel to use these controls again. Stem outputs stay pure.";
        panel.appendChild(note);
    } else if (isCustomCombo) {
        const activeLabel = PARSE_COMBO_BUTTONS.find((p) => p.value === combo)?.label
            || PARSE_ONLY_LABELS[combo]
            || combo;
        const note = document.createElement("div");
        const noteCls = (hasChords && !hasVocal) ? " chords-on" : (hasVocal ? " vocal-on" : "");
        note.className = `ss2-instrlock-note${noteCls}`;
        note.textContent = `Parse Mode ${activeLabel} is active on main abc — excluded components are skipped non-destructively (DAW notes stay intact; Voice Mode is locked to the matching dropdown option while a custom combo is active). The separate stem outputs always stay pure (instrumental_abc = Instrumental only, chords_abc = Chords only, vocal_abc = Vocal only).`;
        panel.appendChild(note);
    }

    return panel;
}

const NOTE_MERGE_MODE_OPTIONS = [
    { value: "off", label: "Off", color: "#94a3b8", tip: "Off — main abc uses Parse Mode / Voice Mode as above" },
    { value: "vocal_to_ins_takeover", label: "🎤→🎸 Takeover", color: "#38bdf8", tip: "Vocal → Instrumental Takeover (Vocal priority — Instrumental fills gaps)" },
    { value: "vocal_to_ins_fill", label: "🎤→🎸 Fill Rests", color: "#22d3ee", tip: "Vocal → Instrumental Fill Rests (Instrumental priority — Vocal fills Instrumental rests)" },
    { value: "ins_to_vocal_takeover", label: "🎸→🎤 Takeover", color: "#f472b6", tip: "Instrumental → Vocal Takeover (Instrumental priority — Vocal fills gaps; model may sing Instrumental notes)" },
    { value: "ins_to_vocal_fill", label: "🎸→🎤 Fill Rests", color: "#c084fc", tip: "Instrumental → Vocal Fill Rests (Vocal priority — Instrumental fills Vocal rests; model may sing Instrumental notes)" },
];

const NOTE_MERGE_CHORDS_OPTIONS = [
    { value: "keep", label: "Keep Chords", color: "#34d399", tip: "Keep chord symbols in main abc while Note Merging is active" },
    { value: "remove", label: "Remove Chords", color: "#f87171", tip: "Remove chord symbols from main abc while Note Merging is active" },
];

const NOTE_MERGE_DETAILS = {
    off: "Note Merging is Off: main abc follows Parse Mode / title-bar quick presets / Voice Mode as usual.",
    vocal_to_ins_takeover: "Vocal melody becomes the lead in the Instrumental track; original Instrumental notes only fill gaps where Vocal is silent; V: Vocal is emptied (may be treated as instrumental).",
    vocal_to_ins_fill: "The Instrumental track stays the lead; Vocal notes are inserted only into Instrumental rests/gaps; V: Vocal is emptied (may be treated as instrumental).",
    ins_to_vocal_takeover: "Instrumental melody moves into V: Vocal as lead — the model may sing the instrumental notes; original Vocal notes only fill gaps where Instrumental is silent; the Instrumental track is emptied.",
    ins_to_vocal_fill: "V: Vocal stays the lead; Instrumental notes are inserted only into Vocal rests/gaps — the model may sing those instrumental notes; the Instrumental track is emptied.",
};

export function renderNoteMergingPanel({
    state,
    showPanel,
    onToggleShow,
    onParamChange,
    enableAutoSelect,
    headerExtras = null,
    setupDrag = null,
}) {
    const h = state.header;
    const mode = String(h.note_merge_mode || "off");
    const chords = String(h.note_merge_chords || "keep");
    const active = mode !== "off";

    const panel = document.createElement("div");
    panel.className = "ss2-panel ss2-panel-notemerge";
    const hdr = document.createElement("div");
    hdr.className = `ss2-panel-header ss2-panel-hdr-notemerge${showPanel ? "" : " collapsed"}`;

    const hdrLeft = document.createElement("div");
    hdrLeft.className = "ss2-hdr-left";
    if (headerExtras?.gripEl) hdrLeft.appendChild(headerExtras.gripEl);
    const titleSpan = document.createElement("span");
    titleSpan.textContent = "🔀 Note Merging";
    hdrLeft.appendChild(titleSpan);
    hdr.appendChild(hdrLeft);

    const hdrRight = document.createElement("div");
    hdrRight.className = "ss2-hdr-right";
    if (headerExtras?.toolsEl) hdrRight.appendChild(headerExtras.toolsEl);
    const caret = document.createElement("span");
    caret.textContent = showPanel ? "▾" : "▸";
    hdrRight.appendChild(caret);
    hdr.appendChild(hdrRight);
    hdr.onclick = onToggleShow;
    if (typeof setupDrag === "function") setupDrag(panel, hdr);
    panel.appendChild(hdr);

    if (!showPanel) return panel;

    const groupsWrap = document.createElement("div");
    groupsWrap.className = "ss2-param-groups";
    const grp = document.createElement("div");
    grp.className = "ss2-param-group";
    grp.style.borderLeftColor = "#f97316";
    grp.style.background = hexToRgba("#f97316", 0.06);
    const ttl = document.createElement("div");
    ttl.className = "ss2-param-group-title";
    ttl.style.color = "#fb923c";
    ttl.textContent = "Note Merging (Main abc only)";
    grp.appendChild(ttl);

    const mkOptionRow = (rowLabel, options, currentValue, onSelect) => {
        const row = document.createElement("div");
        row.className = "ss2-notemerge-row";
        const lbl = document.createElement("span");
        lbl.className = "ss2-notemerge-row-lbl";
        lbl.textContent = rowLabel;
        row.appendChild(lbl);
        for (const opt of options) {
            const isActive = String(currentValue) === String(opt.value);
            const b = document.createElement("button");
            b.type = "button";
            b.className = "ss2-mode-btn";
            b.textContent = `${isActive ? "●" : "○"} ${opt.label}`;
            b.title = `${opt.tip}${isActive ? " (ACTIVE)" : ""}`;
            if (isActive) {
                b.style.background = hexToRgba(opt.color, 0.30);
                b.style.borderColor = opt.color;
                b.style.color = "#ffffff";
                b.style.boxShadow = `0 0 0 1px ${hexToRgba(opt.color, 0.55)}`;
            } else {
                b.style.borderColor = hexToRgba(opt.color, 0.38);
                b.style.color = hexToRgba(opt.color, 0.9);
            }
            b.onclick = (e) => {
                e.stopPropagation();
                if (isActive) return;
                onParamChange?.(() => onSelect(opt.value));
            };
            row.appendChild(b);
        }
        return row;
    };

    grp.appendChild(mkOptionRow(
        "Merge Mode:",
        NOTE_MERGE_MODE_OPTIONS,
        mode,
        (v) => { h.note_merge_mode = v; }
    ));
    grp.appendChild(mkOptionRow(
        "Chords:",
        NOTE_MERGE_CHORDS_OPTIONS,
        chords,
        (v) => { h.note_merge_chords = v; }
    ));

    groupsWrap.appendChild(grp);
    panel.appendChild(groupsWrap);

    const modeOpt = NOTE_MERGE_MODE_OPTIONS.find((o) => o.value === mode);
    const modeLabel = modeOpt ? modeOpt.label : mode;
    const note = document.createElement("div");
    note.className = `ss2-instrlock-note${active ? " merge-on" : ""}`;
    note.textContent = active
        ? `Note Merging is active (${modeLabel}; ${chords === "remove" ? "chords removed" : "chords kept"}) — overrides Parse Mode / title-bar presets / Voice Mode for main abc only. ${NOTE_MERGE_DETAILS[mode] || ""} Stem outputs (instrumental_abc / chords_abc / vocal_abc) stay pure.`
        : NOTE_MERGE_DETAILS.off;
    panel.appendChild(note);

    return panel;
}

export function renderParamsPanel({
    state,
    showParams,
    onToggleShow,
    onParamChange,
    enableAutoSelect,
    headerExtras = null,
    setupDrag = null,
}) {
    const paramPanel = document.createElement("div");
    paramPanel.className = "ss2-panel ss2-panel-params";
    const paramHdr = document.createElement("div");
    paramHdr.className = `ss2-panel-header ss2-panel-hdr-params${showParams ? "" : " collapsed"}`;

    const hdrLeft = document.createElement("div");
    hdrLeft.className = "ss2-hdr-left";
    if (headerExtras?.gripEl) hdrLeft.appendChild(headerExtras.gripEl);
    const paramTitle = document.createElement("span");
    paramTitle.textContent = "🔗 Append Rules";
    hdrLeft.appendChild(paramTitle);
    paramHdr.appendChild(hdrLeft);

    const paramRight = document.createElement("div");
    paramRight.className = "ss2-hdr-right";

    if (headerExtras?.toolsEl) paramRight.appendChild(headerExtras.toolsEl);

    const paramCaret = document.createElement("span");
    paramCaret.textContent = showParams ? "▾" : "▸";
    paramRight.appendChild(paramCaret);

    paramHdr.appendChild(paramRight);
    paramHdr.onclick = onToggleShow;
    if (typeof setupDrag === "function") setupDrag(paramPanel, paramHdr);
    paramPanel.appendChild(paramHdr);

    if (!showParams) return paramPanel;

    const groupsWrap = document.createElement("div");
    groupsWrap.className = "ss2-param-groups";

    const mkGroup = (title, accentHex) => {
        const grp = document.createElement("div");
        grp.className = "ss2-param-group";
        grp.style.borderLeftColor = accentHex;
        grp.style.background = hexToRgba(accentHex, 0.06);
        const ttl = document.createElement("div");
        ttl.className = "ss2-param-group-title";
        ttl.style.color = accentHex;
        ttl.textContent = title;
        grp.appendChild(ttl);
        const sub = document.createElement("div");
        sub.className = "ss2-param-subgrid";
        grp.appendChild(sub);
        groupsWrap.appendChild(grp);
        return sub;
    };

    const addField = (targetGrid, label, helpText, el) => {
        const f = document.createElement("div");
        f.className = "ss2-field";
        const lbl = document.createElement("label");
        lbl.innerHTML = `<span>${label}</span><span class="ss2-help" title="${helpText}">?</span>`;
        f.appendChild(lbl);
        f.appendChild(el);
        targetGrid.appendChild(f);
    };

    const mkInput = (type, val, onChange, extra = {}) => {
        const inp = document.createElement("input");
        inp.className = "ss2-input";
        inp.type = type;
        inp.value = val;
        Object.assign(inp, extra);
        enableAutoSelect(inp);
        inp.onchange = () => {
            onParamChange(() => onChange(inp.value));
        };
        return inp;
    };

    const matchesOption = (optVal, curVal) => {
        const sv = String(optVal);
        const sc = String(curVal);
        if (sv === sc) return true;
        if (sv.trim() === "" || sc.trim() === "") return false;
        const nv = Number(sv);
        const nc = Number(sc);
        return Number.isFinite(nv) && Number.isFinite(nc) && nv === nc;
    };

    const mkSelect = (opts, val, onChange) => {
        const sel = document.createElement("select");
        sel.className = "ss2-select";
        let matchedValue = null;
        for (const [v, lbl] of opts) {
            const o = document.createElement("option");
            o.value = v;
            o.textContent = lbl;
            if (matchedValue === null && matchesOption(v, val)) {
                o.selected = true;
                matchedValue = String(v);
            }
            sel.appendChild(o);
        }
        if (matchedValue !== null) sel.value = matchedValue;
        sel.onchange = () => {
            onParamChange(() => onChange(sel.value));
        };
        return sel;
    };

    const h = state.header;

    const gApp = mkGroup("Append & Timeline Rules", "#f59e0b");
    addField(
        gApp,
        "Conform Append Keys",
        "Automatically transpose appended ABCs (append_1..9) into Main's key so transitions sound seamless.",
        mkSelect([["true", "Yes (Auto-Match Key)"], ["false", "No (Keep Each Key)"]], String(h.conform_append_keys), (v) => (h.conform_append_keys = v === "true"))
    );
    addField(
        gApp,
        "Auto-Append Inputs",
        "Automatically include connected audio_abc_append_1..9 sections on initial load.",
        mkSelect([["true", "Yes"], ["false", "No (Manual Add)"]], String(h.auto_append_connected), (v) => (h.auto_append_connected = v === "true"))
    );
    addField(
        gApp,
        "Auto-Reset New Song",
        "Automatically rebuild the timeline when audio_abc_main changes to a different song.",
        mkSelect([["true", "Yes (Recommended)"], ["false", "No (Keep Manual Clips)"]], String(h.auto_reset_on_new_input ?? true), (v) => (h.auto_reset_on_new_input = v === "true"))
    );
    addField(
        gApp,
        "Auto-Extend Remix %",
        "Remix % applied to extra bars added when Duration Mode auto-extends bars.",
        mkInput("number", h.auto_extend_remix_pct ?? 20, (v) => (h.auto_extend_remix_pct = Math.max(0, Math.min(100, Number(v || 0)))), { min: 0, max: 100 })
    );

    paramPanel.appendChild(groupsWrap);
    return paramPanel;
}

function makeStrictCheckControl({ getText, onCheckStrict, onResult = null }) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ss2-btn tiny";
    const baseTitle = "Lint ABC against strict SheetSage2 / Yue2 / ACE Flash v1-safe subset (non-blocking)";
    const reset = () => {
        btn.disabled = !getText() || typeof onCheckStrict !== "function";
        btn.textContent = "🔍 Check Strict";
        btn.style.color = "";
        btn.style.borderColor = "";
        btn.title = baseTitle;
    };
    btn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const text = getText();
        if (!text || typeof onCheckStrict !== "function") return;
        btn.disabled = true;
        btn.textContent = "⏳ Checking...";
        btn.title = baseTitle;
        try {
            const res = await onCheckStrict(text);
            if (!res || res.valid === false) throw new Error(res?.error || "ABC is not valid.");
            const mismatches = Array.isArray(res.mismatches) ? res.mismatches : [];
            if (res.strict_ok) {
                btn.textContent = "✓ Strict-safe";
                btn.style.color = "#86efac";
                btn.style.borderColor = "#16a34a";
                btn.title = "Strict SheetSage2 / Yue2 / ACE Flash v1-safe subset — no mismatches.";
                onResult?.({ ok: true, data: res, message: "✓ Strict-safe for SheetSage2 / Yue2 / ACE Flash v1." });
            } else {
                btn.textContent = `⚠ ${mismatches.length} mismatch${mismatches.length === 1 ? "" : "es"}`;
                btn.style.color = "#fcd34d";
                btn.style.borderColor = "#d97706";
                btn.title = `${mismatches.length} non-conforming item(s):\n` +
                    mismatches.slice(0, 10).map((m) => `• ${typeof m === "string" ? m : (m?.message || m?.code || "")}`).join("\n") +
                    (mismatches.length > 10 ? `\n… and ${mismatches.length - 10} more` : "");
                onResult?.({ ok: false, data: res, message: `⚠ Strict check: ${mismatches.length} non-conforming item(s) — hover the Check Strict button for details.` });
            }
        } catch (err) {
            btn.textContent = "⚠ Check failed";
            btn.style.color = "#fca5a5";
            btn.style.borderColor = "#dc2626";
            btn.title = String(err?.message || err);
            onResult?.({ ok: false, error: String(err?.message || err), message: "⚠ Strict check failed: " + String(err?.message || err) });
        } finally {
            btn.disabled = !getText() || typeof onCheckStrict !== "function";
        }
    };
    reset();
    return { btn, reset };
}

export function renderManualPasteDrawer({
    sources = [],
    onDraftChange = null,
    onValidateAbc = null,
    onCheckStrict = null,
}) {
    const pPanel = document.createElement("div");
    pPanel.className = "ss2-panel ss2-panel-manual";
    const hdr = document.createElement("div");
    hdr.className = "ss2-panel-header ss2-panel-hdr-manual";
    hdr.style.cursor = "default";
    hdr.textContent = "ABC from audio input connectors (manually edit or paste your own to use without audio inputs)";
    pPanel.appendChild(hdr);

    const blocks = (Array.isArray(sources) && sources.length > 0)
        ? sources
        : [{ slot: "main", title: "⭐ ABC from audio_abc_main", draftAbc: "", status: null }];

    for (const src of blocks) {
        const slot = src.slot || "main";
        const isMain = slot === "main";
        const inputName = isMain ? "audio_abc_main" : `audio_abc_${slot}`;

        const block = document.createElement("div");
        block.className = "ss2-abc-source-block";
        block.dataset.slot = slot;

        const titleEl = document.createElement("div");
        titleEl.className = "ss2-abc-source-title";
        titleEl.textContent = src.title || (isMain ? "⭐ ABC from audio_abc_main" : `ABC from ${inputName}`);
        if (!isMain) titleEl.style.color = "#a5b4fc";
        block.appendChild(titleEl);

        const ta = document.createElement("textarea");
        ta.className = `ss2-textarea ${isMain ? "ss2-main-abc-textarea" : "ss2-append-abc-textarea"}`;
        ta.placeholder = isMain
            ? "Paste or edit SheetSage2 ABC notation here..."
            : `Paste or edit SheetSage2 ABC for ${inputName}...`;
        ta.value = src.draftAbc || "";
        ta.spellcheck = false;
        let strictCtrl = null;
        ta.oninput = () => {
            onDraftChange?.(slot, ta.value);
            strictCtrl?.reset();
        };
        block.appendChild(ta);

        const actions = document.createElement("div");
        actions.className = "ss2-abc-main-actions";

        const statusEl = document.createElement("span");
        statusEl.className = "ss2-abc-main-status";
        const setLocalStatus = (kind, text) => {
            statusEl.textContent = text || "";
            statusEl.style.color = kind === "ok" ? "#86efac" : kind === "error" ? "#fca5a5" : kind === "info" ? "#93c5fd" : "#94a3b8";
        };
        if (src.status && src.status.text) setLocalStatus(src.status.kind, src.status.text);
        if (typeof onCheckStrict === "function") {
            strictCtrl = makeStrictCheckControl({
                getText: () => ta.value,
                onCheckStrict,
                onResult: (r) => {
                    if (!r?.message) return;
                    setLocalStatus(r.ok ? "ok" : "info", r.message);
                },
            });
        }

        const pasteBtn = document.createElement("button");
        pasteBtn.className = "ss2-btn";
        pasteBtn.textContent = "📋 Paste ABC";
        pasteBtn.title = `Paste ABC from clipboard into the ${inputName} textbox (click Validate ABC and parse to use it)`;
        pasteBtn.onclick = async () => {
            let txt = "";
            try {
                if (navigator.clipboard?.readText) txt = await navigator.clipboard.readText();
            } catch (_) {}
            if (!txt || !txt.trim()) {
                const manual = window.prompt(`Paste SheetSage2 ABC notation for ${inputName} here:`);
                if (manual === null) return;
                txt = manual;
            }
            if (!txt || !txt.trim()) {
                setLocalStatus("error", "⚠ Clipboard is empty.");
                return;
            }
            ta.value = txt;
            onDraftChange?.(slot, txt);
            strictCtrl?.reset();
            setLocalStatus("info", "Pasted from clipboard — click Validate ABC and parse to confirm and load it.");
            try { ta.focus(); } catch (_) {}
        };

        const copyBtn = document.createElement("button");
        copyBtn.className = "ss2-btn";
        copyBtn.textContent = "📋 Copy ABC";
        copyBtn.title = `Copy the ABC from ${inputName} (current textbox content) to clipboard`;
        copyBtn.onclick = () => {
            const txt = ta.value || "";
            if (txt) navigator.clipboard?.writeText(txt);
            copyBtn.textContent = "✓ Copied";
            setTimeout(() => {
                if (copyBtn.isConnected) copyBtn.textContent = "📋 Copy ABC";
            }, 1000);
        };

        const validateBtn = document.createElement("button");
        validateBtn.className = "ss2-btn primary";
        validateBtn.textContent = "✓ Validate ABC and parse";
        validateBtn.title = isMain
            ? "Validate the ABC in this textbox; if valid, use it as Main ABC for the regular node functions"
            : `Validate the ABC in this textbox; if valid, use it as manual ABC for ${inputName}`;
        let validating = false;
        validateBtn.onclick = async () => {
            if (validating || typeof onValidateAbc !== "function") return;
            validating = true;
            const txt = ta.value;
            onDraftChange?.(slot, txt);
            validateBtn.disabled = true;
            validateBtn.textContent = "⏳ Validating...";
            setLocalStatus("info", "");
            let res = null;
            try {
                res = await onValidateAbc(slot, txt);
            } catch (err) {
                res = { valid: false, error: String(err?.message || err) };
            }
            validating = false;
            if (!validateBtn.isConnected) return;
            validateBtn.disabled = false;
            validateBtn.textContent = "✓ Validate ABC and parse";
            if (res && res.valid === false) {
                setLocalStatus("error", "✕ " + (res.error || "ABC is not valid."));
            }
        };

        actions.append(pasteBtn, copyBtn, validateBtn);
        if (strictCtrl) actions.append(strictCtrl.btn);
        actions.append(statusEl);
        block.appendChild(actions);
        pPanel.appendChild(block);
    }
    return pPanel;
}

export function renderCacheDrawer({
    cacheMode = "ram_only",
    cacheCount = 0,
    radioName = "ss2-cache-mode",
    onSetCacheMode = null,
    onClearCache = null,
}) {
    const pPanel = document.createElement("div");
    pPanel.className = "ss2-panel ss2-panel-cache";
    const hdr = document.createElement("div");
    hdr.className = "ss2-panel-header ss2-panel-hdr-cache";
    hdr.style.cursor = "default";
    hdr.textContent = "Cache for audio_abc_main & lyrics input";
    pPanel.appendChild(hdr);

    const optionsWrap = document.createElement("div");
    optionsWrap.className = "ss2-cache-options";
    const options = [
        ["ram_and_disk", "Cache to RAM and Disk"],
        ["ram_only", "Cache to RAM only"],
        ["disk_only", "Cache to Disk only"],
    ];
    for (const [val, labelText] of options) {
        const optLabel = document.createElement("label");
        optLabel.className = "ss2-cache-opt";
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = radioName;
        radio.value = val;
        radio.checked = cacheMode === val;
        radio.onchange = () => { if (radio.checked) onSetCacheMode?.(val); };
        const span = document.createElement("span");
        span.textContent = labelText;
        optLabel.append(radio, span);
        optionsWrap.appendChild(optLabel);
    }
    pPanel.appendChild(optionsWrap);

    const hint = document.createElement("div");
    hint.className = "ss2-cache-hint";
    hint.textContent = "Stores audio→ABC transcriptions and parsed lyrics [ ] section lists. RAM cache lasts until ComfyUI restarts; Disk cache is saved to sheetsage2_abc_cache.json. Default: Cache to RAM only (no SSD writes).";
    pPanel.appendChild(hint);

    const footer = document.createElement("div");
    footer.className = "ss2-cache-footer";
    const countEl = document.createElement("span");
    countEl.className = "ss2-cache-count";
    countEl.textContent = `Cached entries: ${cacheCount}`;
    const clearBtn = document.createElement("button");
    clearBtn.className = "ss2-btn tiny";
    clearBtn.textContent = "🗑 Clear Cache";
    clearBtn.title = "Clear ALL cached SheetSage2 audio→ABC transcriptions and parsed lyrics sections from RAM and Disk";
    clearBtn.disabled = cacheCount === 0;
    clearBtn.onclick = () => onClearCache?.();
    footer.append(countEl, clearBtn);
    pPanel.appendChild(footer);

    return pPanel;
}

export function renderDawAbcDrawer({
    outputAbc,
    unitLength = "auto",
    onChangeUnitLength = null,
    onCheckStrict = null,
}) {
    const abcPanel = document.createElement("div");
    abcPanel.className = "ss2-panel ss2-panel-output ss2-panel-dawabc";
    const abcHdr = document.createElement("div");
    abcHdr.className = "ss2-panel-header ss2-panel-hdr-output";
    abcHdr.style.cursor = "default";

    const hdrLeft = document.createElement("div");
    hdrLeft.className = "ss2-hdr-left";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = "ABC after current changes in DAW and other settings";
    hdrLeft.appendChild(titleSpan);
    abcHdr.appendChild(hdrLeft);

    const hdrRight = document.createElement("div");
    hdrRight.className = "ss2-hdr-right";

    if (typeof onCheckStrict === "function") {
        const strictCtrl = makeStrictCheckControl({ getText: () => outputAbc, onCheckStrict });
        hdrRight.appendChild(strictCtrl.btn);
    }

    const copyBtn = document.createElement("button");
    copyBtn.className = "ss2-btn tiny";
    copyBtn.textContent = "📋 Copy ABC";
    copyBtn.title = "Copy the ABC after current changes in DAW and other settings to clipboard";
    copyBtn.onclick = (e) => {
        e.stopPropagation();
        if (outputAbc) navigator.clipboard?.writeText(outputAbc);
        copyBtn.textContent = "✓ Copied";
        setTimeout(() => {
            if (copyBtn.isConnected) copyBtn.textContent = "📋 Copy ABC";
        }, 1000);
    };
    hdrRight.appendChild(copyBtn);
    abcHdr.appendChild(hdrRight);
    abcPanel.appendChild(abcHdr);

    const unitRow = document.createElement("div");
    unitRow.className = "ss2-length-row ss2-output-unit-row";
    const unitTitle = "ABC notation grid only — controls how the final ABC text is written and rounded (L: header and numeric durations). Does not affect remixing or musical timing. Auto is recommended.";
    unitRow.title = unitTitle;
    const unitLbl = document.createElement("span");
    unitLbl.style.cssText = "color:#5eead4;font-weight:600;white-space:nowrap;";
    unitLbl.textContent = "📐 Output L: Unit Length:";
    unitLbl.title = unitTitle;
    const unitSel = document.createElement("select");
    unitSel.className = "ss2-select";
    unitSel.style.cssText = "width:auto;font-size:10px;";
    unitSel.title = unitTitle;
    let matchedUnit = null;
    for (const [v, lbl] of [
        ["auto", "Auto (Finest Needed)"],
        ["keep", "Keep Main"],
        ["16", "1/16 (16th)"],
        ["32", "1/32 (32nd)"],
        ["64", "1/64 (64th)"],
    ]) {
        const o = document.createElement("option");
        o.value = v;
        o.textContent = lbl;
        if (matchedUnit === null && String(v) === String(unitLength)) {
            o.selected = true;
            matchedUnit = v;
        }
        unitSel.appendChild(o);
    }
    if (matchedUnit !== null) unitSel.value = matchedUnit;
    unitSel.onchange = () => onChangeUnitLength?.(unitSel.value);
    unitRow.append(unitLbl, unitSel);
    abcPanel.appendChild(unitRow);

    const outTa = document.createElement("textarea");
    outTa.className = "ss2-textarea";
    outTa.readOnly = true;
    outTa.value = outputAbc || "% Resulting ABC notation will appear here after running or previewing.";
    abcPanel.appendChild(outTa);

    return abcPanel;
}

export function renderStemAbcDrawer({ kind = "instrumental", abcText = "", onCheckStrict = null }) {
    const isInst = kind === "instrumental";
    const isChords = kind === "chords";
    const title = isInst ? "Instrumental Only ABC" : (isChords ? "Chords Only ABC" : "Vocal Only ABC");
    const panelCls = isInst ? "ss2-panel-inst-abc" : (isChords ? "ss2-panel-chords-abc" : "ss2-panel-vocal-abc");
    const hdrCls = isInst ? "ss2-panel-hdr-inst-abc" : (isChords ? "ss2-panel-hdr-chords-abc" : "ss2-panel-hdr-vocal-abc");
    const emptyText = isInst
        ? "% Instrumental-only ABC (same as the instrumental_abc output) will appear here after running or previewing."
        : (isChords
            ? "% Chords-only ABC (same as the chords_abc output) will appear here after running or previewing."
            : "% Vocal-only ABC (same as the vocal_abc output) will appear here after running or previewing.");

    const panel = document.createElement("div");
    panel.className = `ss2-panel ss2-panel-output ${panelCls}`;
    const hdr = document.createElement("div");
    hdr.className = `ss2-panel-header ${hdrCls}`;
    hdr.style.cursor = "default";

    const hdrLeft = document.createElement("div");
    hdrLeft.className = "ss2-hdr-left";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = title;
    titleSpan.title = isInst
        ? "ABC containing only Instrumental notes — no chords, no vocal notes (identical to the instrumental_abc node output)"
        : (isChords
            ? "ABC containing only chord symbols — no instrumental or vocal notes (identical to the chords_abc node output)"
            : "ABC containing only Vocal melody notes — no instrumentals, no chords (identical to the vocal_abc node output)");
    hdrLeft.appendChild(titleSpan);
    hdr.appendChild(hdrLeft);

    const hdrRight = document.createElement("div");
    hdrRight.className = "ss2-hdr-right";
    if (typeof onCheckStrict === "function") {
        const strictCtrl = makeStrictCheckControl({ getText: () => abcText, onCheckStrict });
        hdrRight.appendChild(strictCtrl.btn);
    }
    const copyBtn = document.createElement("button");
    copyBtn.className = "ss2-btn tiny";
    copyBtn.textContent = "📋 Copy ABC";
    copyBtn.title = `Copy ${title} to clipboard`;
    copyBtn.disabled = !abcText;
    copyBtn.onclick = (e) => {
        e.stopPropagation();
        if (abcText) navigator.clipboard?.writeText(abcText);
        copyBtn.textContent = "✓ Copied";
        setTimeout(() => {
            if (copyBtn.isConnected) copyBtn.textContent = "📋 Copy ABC";
        }, 1000);
    };
    hdrRight.appendChild(copyBtn);
    hdr.appendChild(hdrRight);
    panel.appendChild(hdr);

    const ta = document.createElement("textarea");
    ta.className = "ss2-textarea";
    ta.readOnly = true;
    ta.value = abcText || emptyText;
    panel.appendChild(ta);

    return panel;
}

export function renderInstLyricsDrawer({ instLyrics }) {
    const lyrPanel = document.createElement("div");
    lyrPanel.className = "ss2-panel ss2-panel-lyrics ss2-panel-lyrics-drawer";
    const lyrHdr = document.createElement("div");
    lyrHdr.className = "ss2-panel-header ss2-panel-hdr-lyrics";
    lyrHdr.style.cursor = "default";

    const hdrLeft = document.createElement("div");
    hdrLeft.className = "ss2-hdr-left";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = "Instrumental Lyrics";
    titleSpan.title = "Reference empty section lyrics — exact [ ] section tags from a connected lyrics input when active, otherwise synced % section labels from the DAW arrangement";
    hdrLeft.appendChild(titleSpan);
    lyrHdr.appendChild(hdrLeft);

    const hdrRight = document.createElement("div");
    hdrRight.className = "ss2-hdr-right";

    const copyBtn = document.createElement("button");
    copyBtn.className = "ss2-btn tiny";
    copyBtn.textContent = "📋 Copy Lyrics";
    copyBtn.title = "Copy synced inst_lyrics tags to clipboard";
    copyBtn.disabled = !instLyrics;
    copyBtn.onclick = (e) => {
        e.stopPropagation();
        if (instLyrics) navigator.clipboard?.writeText(instLyrics);
        copyBtn.textContent = "✓ Copied";
        setTimeout(() => {
            if (copyBtn.isConnected) copyBtn.textContent = "📋 Copy Lyrics";
        }, 1000);
    };
    hdrRight.appendChild(copyBtn);
    lyrHdr.appendChild(hdrRight);
    lyrPanel.appendChild(lyrHdr);

    const lyrTa = document.createElement("textarea");
    lyrTa.className = "ss2-textarea";
    lyrTa.style.color = "#86efac";
    lyrTa.style.minHeight = "56px";
    lyrTa.readOnly = true;
    lyrTa.value = instLyrics || "% Synced section / [instrumental] tags (or [ ] tags from a connected lyrics input) will appear here after running or previewing.";
    lyrPanel.appendChild(lyrTa);

    return lyrPanel;
}