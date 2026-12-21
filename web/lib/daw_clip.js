import { SECTION_LABELS, buildPresetOptions, drawPianoRoll, getSectionColor } from "./synth.js";

export function renderDawClipCard({
    clip,
    idx,
    totalClips,
    bars,
    srcTags,
    clipPrev,
    rankByClipId,
    activePlayIdx,
    openSplitClipId,
    userPresets,
    lastFocusTarget,
    enableAutoSelect,
    onToggleSelect,
    onChangeLabel,
    onDelete,
    onOpenPianoRoll,
    onChangePreset,
    onChangeCustomChords,
    onMove,
    onDuplicate,
    onToggleSplit,
    onSplitAtBar,
    onMergeNext,
    onMirror,
    onChangeRemix,
    onChangeTranspose,
    onClearFocusTarget,
    onDragDropReorder,
}) {
    let inputToRefocus = null;

    const card = document.createElement("div");
    card.className = `ss2-clip ${clip.selected ? "selected-clip" : ""} ${activePlayIdx === idx ? "active-play" : ""}`;
    card.style.borderTopColor = getSectionColor(clip.label);
    card.draggable = true;

    card.ondragstart = (e) => {
        if (["CANVAS", "INPUT", "SELECT", "BUTTON"].includes(e.target?.tagName)) {
            e.preventDefault();
            return;
        }
        e.dataTransfer.setData("text/plain", String(idx));
    };
    card.ondragover = (e) => {
        e.preventDefault();
        card.classList.add("drag-over");
    };
    card.ondragleave = () => card.classList.remove("drag-over");
    card.ondrop = (e) => {
        e.preventDefault();
        card.classList.remove("drag-over");
        const fromIdx = Number(e.dataTransfer.getData("text/plain"));
        if (!Number.isNaN(fromIdx) && fromIdx !== idx) {
            onDragDropReorder(fromIdx, idx);
        }
    };

    const topRow = document.createElement("div");
    topRow.className = "ss2-clip-top";

    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.className = "ss2-clip-check";
    chk.checked = Boolean(clip.selected);
    chk.title = "Mark this clip in selection order for Merge Sel / Apply Preset / Duplicate / Mirror";
    chk.onchange = () => onToggleSelect(chk.checked);
    topRow.appendChild(chk);

    if (clip.selected && rankByClipId[clip.id]) {
        const ordBadge = document.createElement("span");
        ordBadge.className = "ss2-sel-order";
        ordBadge.textContent = `#${rankByClipId[clip.id]}`;
        ordBadge.title = `Selection order #${rankByClipId[clip.id]} (used for Merge Sel)`;
        topRow.appendChild(ordBadge);
    }

    const labelSelect = document.createElement("select");
    labelSelect.className = "ss2-select";
    labelSelect.style.fontWeight = "700";
    const curLbl = (clip.label || "section").toLowerCase();
    const lblOpts = Array.from(new Set([...SECTION_LABELS, curLbl]));
    for (const lOpt of lblOpts) {
        const o = document.createElement("option");
        o.value = lOpt;
        o.textContent = `% ${lOpt}`;
        if (lOpt === curLbl) o.selected = true;
        labelSelect.appendChild(o);
    }
    labelSelect.onchange = () => onChangeLabel(labelSelect.value);
    topRow.appendChild(labelSelect);

    const delBtn = document.createElement("button");
    delBtn.className = "ss2-btn tiny";
    delBtn.textContent = "✕";
    delBtn.title = "Remove clip from arrangement";
    delBtn.onclick = onDelete;
    topRow.appendChild(delBtn);
    card.appendChild(topRow);

    const totalBars = bars.length || (clip.custom_bars?.length) || (clip.segments || []).reduce((a, s) => a + Math.max(0, s.end_bar - s.start_bar), 0);
    const metaRow = document.createElement("div");
    metaRow.className = "ss2-clip-meta";
    const srcLabel = clip.is_blank
        ? "BLANK"
        : (clip.custom_bars?.length ? "✎ EDITED" : (srcTags.map((s) => (s === "main" ? "MAIN" : s.replace("append_", "APP"))).join("+") || "SRC"));
    metaRow.innerHTML = `<span>${srcLabel} · ${totalBars} bars</span><span>${clip.mirror ? "⇄ Mirrored" : ""}</span>`;
    card.appendChild(metaRow);

    const canvas = document.createElement("canvas");
    canvas.className = "ss2-pianoroll";
    canvas.width = 216;
    canvas.height = 46;
    canvas.title = "Click to Open Interactive Piano Roll Editor (Pink=Vocal, Cyan=Inst)";
    canvas.draggable = false;
    canvas.addEventListener("dragstart", (e) => {
        e.preventDefault();
        e.stopPropagation();
    });
    canvas.onclick = onOpenPianoRoll;
    drawPianoRoll(canvas, clipPrev);
    card.appendChild(canvas);

    const openPrBtn = document.createElement("button");
    openPrBtn.className = "ss2-btn tiny accent";
    openPrBtn.style.justifyContent = "center";
    openPrBtn.textContent = "🎹 Open Piano Roll";
    openPrBtn.title = "Open full note & chord editor for this section";
    openPrBtn.onclick = onOpenPianoRoll;
    card.appendChild(openPrBtn);

    const chordList = bars.map((b) => b.chords).filter((c) => c && c !== "-");
    const chordStrip = document.createElement("div");
    chordStrip.className = "ss2-chords-strip";
    chordStrip.title = chordList.join(" | ");
    chordStrip.textContent = chordList.length ? chordList.slice(0, 6).join(" → ") + (chordList.length > 6 ? " …" : "") : "(no chords / rests)";
    card.appendChild(chordStrip);

    const presetSel = document.createElement("select");
    presetSel.className = "ss2-select";
    presetSel.style.fontSize = "10px";
    const curPreset = clip.chord_preset || "none";
    for (const [pv, plbl] of buildPresetOptions(userPresets)) {
        const o = document.createElement("option");
        o.value = pv;
        o.textContent = plbl;
        if (pv === curPreset) o.selected = true;
        presetSel.appendChild(o);
    }
    presetSel.onchange = () => onChangePreset(presetSel.value);
    card.appendChild(presetSel);

    if (curPreset === "custom") {
        const customInp = document.createElement("input");
        customInp.className = "ss2-input";
        customInp.style.fontSize = "10px";
        customInp.placeholder = "e.g. Am7, Fmaj7, C, G";
        customInp.value = clip.custom_chords || "";
        enableAutoSelect(customInp);
        customInp.onchange = () => onChangeCustomChords(customInp.value);
        customInp.onblur = () => onClearFocusTarget("custom_chords");
        if (lastFocusTarget?.clipId === clip.id && lastFocusTarget?.field === "custom_chords") {
            inputToRefocus = customInp;
        }
        card.appendChild(customInp);
    }

    const ctrlRow = document.createElement("div");
    ctrlRow.className = "ss2-clip-controls";

    const mkMiniBtn = (txt, title, fn, disabled = false) => {
        const b = document.createElement("button");
        b.className = "ss2-btn tiny";
        b.textContent = txt;
        b.title = title;
        b.disabled = disabled;
        b.onclick = fn;
        return b;
    };

    ctrlRow.appendChild(mkMiniBtn("◀", "Move Left", () => onMove(-1), idx === 0));
    ctrlRow.appendChild(mkMiniBtn("▶", "Move Right", () => onMove(1), idx === totalClips - 1));
    ctrlRow.appendChild(mkMiniBtn("⧉", "Duplicate Section", onDuplicate));
    ctrlRow.appendChild(mkMiniBtn("✂ Split", "Split / Break Apart at any bar", onToggleSplit, totalBars < 2));
    ctrlRow.appendChild(mkMiniBtn("⊕ Merge", "Merge with next clip", onMergeNext, idx === totalClips - 1));
    ctrlRow.appendChild(mkMiniBtn("⇄", "Mirror Bars in Clip", onMirror));
    card.appendChild(ctrlRow);

    const slRow = document.createElement("div");
    slRow.className = "ss2-clip-sliders";

    const remWrap = document.createElement("div");
    remWrap.innerHTML = `<div>Remix % (-1=Global)</div>`;
    const remInp = document.createElement("input");
    remInp.className = "ss2-input";
    remInp.type = "number";
    remInp.min = -1;
    remInp.max = 100;
    remInp.value = clip.remix_pct ?? -1;
    enableAutoSelect(remInp);
    remInp.onchange = () => onChangeRemix(Math.max(-1, Math.min(100, Number(remInp.value))));
    remInp.onblur = () => onClearFocusTarget("remix");
    if (lastFocusTarget?.clipId === clip.id && lastFocusTarget?.field === "remix") inputToRefocus = remInp;
    remWrap.appendChild(remInp);
    slRow.appendChild(remWrap);

    const trWrap = document.createElement("div");
    trWrap.innerHTML = `<div>Transpose (semi)</div>`;
    const trInp = document.createElement("input");
    trInp.className = "ss2-input";
    trInp.type = "number";
    trInp.min = -12;
    trInp.max = 12;
    trInp.value = clip.transpose ?? 0;
    enableAutoSelect(trInp);
    trInp.onchange = () => onChangeTranspose(Math.max(-12, Math.min(12, Number(trInp.value))));
    trInp.onblur = () => onClearFocusTarget("transpose");
    if (lastFocusTarget?.clipId === clip.id && lastFocusTarget?.field === "transpose") inputToRefocus = trInp;
    trWrap.appendChild(trInp);
    slRow.appendChild(trWrap);
    card.appendChild(slRow);

    if (openSplitClipId === clip.id && totalBars >= 2) {
        const splitBox = document.createElement("div");
        splitBox.className = "ss2-split-box";
        for (let bIdx = 0; bIdx < totalBars; bIdx++) {
            const bTag = document.createElement("span");
            bTag.className = "ss2-split-bar";
            const ch = bars[bIdx]?.chords;
            bTag.textContent = `${bIdx + 1}${ch && ch !== "-" ? `:${ch}` : ""}`;
            splitBox.appendChild(bTag);

            if (bIdx < totalBars - 1) {
                const cutBtn = document.createElement("button");
                cutBtn.className = "ss2-split-cut";
                cutBtn.textContent = "✂";
                cutBtn.title = `Split after bar ${bIdx + 1}`;
                cutBtn.onclick = () => onSplitAtBar(bIdx + 1);
                splitBox.appendChild(cutBtn);
            }
        }
        card.appendChild(splitBox);
    }

    return { card, inputToRefocus };
}