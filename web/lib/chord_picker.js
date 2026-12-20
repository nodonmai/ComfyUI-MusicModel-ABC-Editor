import { api } from "../../../scripts/api.js";

const ROOTS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const FLAVORS = [
    ["", "Major (Bright)"],
    ["m", "Minor (Sad/Moody)"],
    ["7", "7th (Blues/Pull)"],
    ["maj7", "Maj7 (Dreamy)"],
    ["m7", "m7 (Chill/Lo-Fi)"],
    ["sus4", "Sus4 (Open)"],
    ["sus2", "Sus2 (Airy)"],
    ["dim", "Dim (Tense)"],
];

function injectChordPickerStyles() {
    if (document.getElementById("ss2-cp-styles")) return;
    const st = document.createElement("style");
    st.id = "ss2-cp-styles";
    st.textContent = `
        .ss2-cp-overlay {
            position: fixed;
            inset: 0;
            background: rgba(6, 8, 13, 0.78);
            z-index: 10100;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 16px;
            font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
            color: #e2e8f0;
        }
        .ss2-cp-card {
            width: min(560px, 95vw);
            max-height: 88vh;
            background: #161a24;
            border: 1px solid #3b445b;
            border-radius: 10px;
            box-shadow: 0 20px 56px rgba(0, 0, 0, 0.7);
            display: flex;
            flex-direction: column;
            overflow: hidden;
        }
        .ss2-cp-hdr {
            padding: 10px 14px;
            background: #1e2433;
            border-bottom: 1px solid #2e364a;
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 13px;
            font-weight: 700;
        }
        .ss2-cp-body {
            padding: 12px 14px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 12px;
            font-size: 11px;
        }
        .ss2-cp-sec {
            background: #12151e;
            border: 1px solid #283044;
            border-radius: 6px;
            padding: 8px 10px;
            display: flex;
            flex-direction: column;
            gap: 6px;
        }
        .ss2-cp-sec-title {
            font-size: 10px;
            font-weight: 700;
            text-transform: uppercase;
            color: #94a3b8;
            letter-spacing: 0.4px;
        }
        .ss2-cp-row {
            display: flex;
            flex-wrap: wrap;
            gap: 5px;
            align-items: center;
        }
        .ss2-cp-pill {
            background: #23293a;
            border: 1px solid #384158;
            border-radius: 5px;
            padding: 4px 8px;
            display: inline-flex;
            align-items: center;
            gap: 5px;
            cursor: pointer;
            color: #f1f5f9;
            font-size: 11px;
        }
        .ss2-cp-pill:hover { background: #2f3850; border-color: #60a5fa; }
        .ss2-cp-pill.active { background: #1d4ed8; border-color: #60a5fa; color: #fff; }
        .ss2-cp-play {
            background: #334155;
            border: none;
            color: #fde047;
            border-radius: 3px;
            padding: 1px 5px;
            font-size: 9px;
            cursor: pointer;
        }
        .ss2-cp-play:hover { background: #475569; }
        .ss2-cp-ftr {
            padding: 9px 14px;
            background: #1e2433;
            border-top: 1px solid #2e364a;
            display: flex;
            justify-content: flex-end;
            gap: 8px;
        }
    `;
    document.head.appendChild(st);
}

export async function openChordPickerModal({
    barIndex,
    barData,
    activeKey,
    currentChord,
    onPlayChord,
    onPick,
}) {
    injectChordPickerStyles();

    let suggestions = [];
    let palette = [];
    try {
        const resp = await api.fetchApi("/sheetsage2_abc_editor/detect_bar_chords", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bar: barData, key: activeKey }),
        });
        if (resp.ok) {
            const data = await resp.json();
            suggestions = data.suggestions || [];
            palette = data.palette || [];
        }
    } catch (err) {
        console.warn("Chord detect error:", err);
    }

    const overlay = document.createElement("div");
    overlay.className = "ss2-cp-overlay";
    const card = document.createElement("div");
    card.className = "ss2-cp-card";
    overlay.appendChild(card);

    const hdr = document.createElement("div");
    hdr.className = "ss2-cp-hdr";
    hdr.innerHTML = `<span>🎸 Pick or Detect Chord — Bar ${barIndex + 1} (Key: ${activeKey})</span>`;
    const xBtn = document.createElement("button");
    xBtn.className = "ss2-pr-btn";
    xBtn.textContent = "✕";
    xBtn.onclick = () => overlay.remove();
    hdr.appendChild(xBtn);
    card.appendChild(hdr);

    const body = document.createElement("div");
    body.className = "ss2-cp-body";

    let selectedRoot = "C";
    let selectedFlavor = "";
    const curClean = currentChord === "-" ? "" : (currentChord || "");
    const mCur = curClean.match(/^([A-G][#b]?)(.*)$/);
    if (mCur) {
        selectedRoot = mCur[1];
        selectedFlavor = mCur[2] || "";
    }

    const customInp = document.createElement("input");
    customInp.className = "ss2-pr-inp";
    customInp.style.width = "140px";
    customInp.value = curClean;
    customInp.placeholder = "e.g. Am7, D/F#";

    const commitChord = (sym) => {
        overlay.remove();
        onPick(sym);
    };

    const makeChordPill = (sym, subLabel = "") => {
        const wrap = document.createElement("div");
        wrap.className = "ss2-cp-pill";
        const mainSpan = document.createElement("span");
        mainSpan.innerHTML = `<strong>${sym}</strong>${subLabel ? ` <span style="color:#94a3b8;font-size:10px;">${subLabel}</span>` : ""}`;
        wrap.appendChild(mainSpan);

        if (onPlayChord) {
            const pBtn = document.createElement("button");
            pBtn.className = "ss2-cp-play";
            pBtn.textContent = "▶";
            pBtn.title = `Hear ${sym}`;
            pBtn.onclick = (e) => {
                e.stopPropagation();
                onPlayChord(sym);
            };
            wrap.appendChild(pBtn);
        }
        wrap.onclick = () => commitChord(sym);
        return wrap;
    };

    // 1. Detected from Bar Notes
    const secDet = document.createElement("div");
    secDet.className = "ss2-cp-sec";
    secDet.innerHTML = `<div class="ss2-cp-sec-title">🔍 Suggested From Notes in Bar ${barIndex + 1} (Click to use · ▶ to hear)</div>`;
    const detRow = document.createElement("div");
    detRow.className = "ss2-cp-row";
    if (suggestions.length) {
        for (const s of suggestions) {
            detRow.appendChild(makeChordPill(s.symbol, `(${s.score}% · ${s.reason})`));
        }
    } else {
        detRow.innerHTML = `<span style="color:#64748b;">Draw some notes in this bar first, or pick from the key below.</span>`;
    }
    secDet.appendChild(detRow);
    body.appendChild(secDet);

    // 2. Diatonic In-Key Chords with Mood Tags
    const secKey = document.createElement("div");
    secKey.className = "ss2-cp-sec";
    secKey.innerHTML = `<div class="ss2-cp-sec-title">🎵 Chords That Naturally Fit Key "${activeKey}"</div>`;
    const keyRow = document.createElement("div");
    keyRow.className = "ss2-cp-row";
    for (const d of palette) {
        keyRow.appendChild(makeChordPill(d.symbol, `${d.degree} · ${d.mood}`));
    }
    secKey.appendChild(keyRow);
    body.appendChild(secKey);

    // 3. Visual Root + Flavor Builder
    const secBuild = document.createElement("div");
    secBuild.className = "ss2-cp-sec";
    secBuild.innerHTML = `<div class="ss2-cp-sec-title">🎛 Visual Chord Builder (Pick Root + Mood/Flavor)</div>`;

    const rootRow = document.createElement("div");
    rootRow.className = "ss2-cp-row";
    const flavRow = document.createElement("div");
    flavRow.className = "ss2-cp-row";

    const updatePreviewInput = () => {
        customInp.value = `${selectedRoot}${selectedFlavor}`;
        renderBuilder();
    };

    const renderBuilder = () => {
        rootRow.innerHTML = "";
        for (const r of ROOTS) {
            const b = document.createElement("button");
            b.className = `ss2-cp-pill ${selectedRoot === r ? "active" : ""}`;
            b.textContent = r;
            b.onclick = () => {
                selectedRoot = r;
                updatePreviewInput();
                if (onPlayChord) onPlayChord(`${selectedRoot}${selectedFlavor}`);
            };
            rootRow.appendChild(b);
        }
        flavRow.innerHTML = "";
        for (const [fVal, fLbl] of FLAVORS) {
            const b = document.createElement("button");
            b.className = `ss2-cp-pill ${selectedFlavor === fVal ? "active" : ""}`;
            b.textContent = fLbl;
            b.onclick = () => {
                selectedFlavor = fVal;
                updatePreviewInput();
                if (onPlayChord) onPlayChord(`${selectedRoot}${selectedFlavor}`);
            };
            flavRow.appendChild(b);
        }
    };
    renderBuilder();
    secBuild.appendChild(rootRow);
    secBuild.appendChild(flavRow);

    const customRow = document.createElement("div");
    customRow.className = "ss2-cp-row";
    customRow.style.marginTop = "4px";
    const lblC = document.createElement("span");
    lblC.textContent = "Result / Custom:";
    customRow.appendChild(lblC);
    customRow.appendChild(customInp);

    if (onPlayChord) {
        const audBtn = document.createElement("button");
        audBtn.className = "ss2-pr-btn";
        audBtn.textContent = "▶ Audition";
        audBtn.onclick = () => onPlayChord(customInp.value.trim());
        customRow.appendChild(audBtn);
    }
    secBuild.appendChild(customRow);
    body.appendChild(secBuild);
    card.appendChild(body);

    const ftr = document.createElement("div");
    ftr.className = "ss2-cp-ftr";

    const clrBtn = document.createElement("button");
    clrBtn.className = "ss2-pr-btn danger";
    clrBtn.textContent = "Clear Chord";
    clrBtn.onclick = () => commitChord("");
    ftr.appendChild(clrBtn);

    const canBtn = document.createElement("button");
    canBtn.className = "ss2-pr-btn";
    canBtn.textContent = "Cancel";
    canBtn.onclick = () => overlay.remove();
    ftr.appendChild(canBtn);

    const okBtn = document.createElement("button");
    okBtn.className = "ss2-pr-btn primary";
    okBtn.textContent = "Apply Chord";
    okBtn.onclick = () => commitChord(customInp.value.trim());
    ftr.appendChild(okBtn);

    card.appendChild(ftr);
    document.body.appendChild(overlay);
}

export function openUserPresetsModal({
    currentChords,
    userPresets: initialPresets,
    onPresetsChanged,
}) {
    injectChordPickerStyles();

    let presets = { ...(initialPresets || {}) };
    const overlay = document.createElement("div");
    overlay.className = "ss2-cp-overlay";
    const card = document.createElement("div");
    card.className = "ss2-cp-card";
    overlay.appendChild(card);

    const hdr = document.createElement("div");
    hdr.className = "ss2-cp-hdr";
    hdr.innerHTML = `<span>💾 User Chord Presets & Backup Manager</span>`;
    const xBtn = document.createElement("button");
    xBtn.className = "ss2-pr-btn";
    xBtn.textContent = "✕";
    xBtn.onclick = () => overlay.remove();
    hdr.appendChild(xBtn);
    card.appendChild(hdr);

    const body = document.createElement("div");
    body.className = "ss2-cp-body";

    // Save New Preset section
    const saveSec = document.createElement("div");
    saveSec.className = "ss2-cp-sec";
    saveSec.innerHTML = `<div class="ss2-cp-sec-title">Save New User Chord Preset</div>`;

    const nameInp = document.createElement("input");
    nameInp.className = "ss2-pr-inp";
    nameInp.placeholder = "Preset Name (e.g. My Sunset Chorus)";

    const chordsInp = document.createElement("input");
    chordsInp.className = "ss2-pr-inp";
    chordsInp.placeholder = "Chords (e.g. Am7, Fmaj7, C, G)";
    chordsInp.value = (currentChords || []).filter((c) => c && c !== "-").join(", ");

    const saveRow = document.createElement("div");
    saveRow.className = "ss2-cp-row";
    nameInp.style.flex = "1";
    chordsInp.style.flex = "1.4";
    saveRow.appendChild(nameInp);
    saveRow.appendChild(chordsInp);

    const saveBtn = document.createElement("button");
    saveBtn.className = "ss2-pr-btn primary";
    saveBtn.textContent = "💾 Save Preset";
    saveBtn.onclick = async () => {
        const list = chordsInp.value.split(/[\s,|]+/).map((s) => s.trim()).filter(Boolean);
        if (!list.length) {
            alert("Enter at least one chord (e.g. Em, C, G, D).");
            return;
        }
        const resp = await api.fetchApi("/sheetsage2_abc_editor/chord_presets/save", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: nameInp.value.trim() || "My Progression", chords: list }),
        });
        if (resp.ok) {
            const data = await resp.json();
            presets = data.user_presets || {};
            nameInp.value = "";
            onPresetsChanged(presets);
            renderList();
        }
    };
    saveRow.appendChild(saveBtn);
    saveSec.appendChild(saveRow);
    body.appendChild(saveSec);

    // Saved Presets List
    const listSec = document.createElement("div");
    listSec.className = "ss2-cp-sec";
    listSec.innerHTML = `<div class="ss2-cp-sec-title">Saved User Presets (Available in DAW & Piano Roll)</div>`;
    const listWrap = document.createElement("div");
    listWrap.style.cssText = "display:flex;flex-direction:column;gap:5px;";
    listSec.appendChild(listWrap);
    body.appendChild(listSec);

    const renderList = () => {
        listWrap.innerHTML = "";
        const entries = Object.entries(presets);
        if (!entries.length) {
            listWrap.innerHTML = `<span style="color:#64748b;">No user chord presets saved yet.</span>`;
            return;
        }
        for (const [pid, pdata] of entries) {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;align-items:center;justify-content:space-between;background:#1a202e;padding:5px 8px;border-radius:4px;gap:8px;";
            const info = document.createElement("span");
            info.innerHTML = `<strong style="color:#facc15;">★ ${pdata.name}</strong> <span style="color:#94a3b8;">(${(pdata.chords || []).join(" → ")})</span>`;
            row.appendChild(info);

            const delB = document.createElement("button");
            delB.className = "ss2-pr-btn danger";
            delB.textContent = "🗑";
            delB.title = "Delete preset";
            delB.onclick = async () => {
                const resp = await api.fetchApi("/sheetsage2_abc_editor/chord_presets/delete", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ preset_id: pid }),
                });
                if (resp.ok) {
                    const data = await resp.json();
                    presets = data.user_presets || {};
                    onPresetsChanged(presets);
                    renderList();
                }
            };
            row.appendChild(delB);
            listWrap.appendChild(row);
        }
    };
    renderList();

    // Backup Export / Import section
    const bakSec = document.createElement("div");
    bakSec.className = "ss2-cp-sec";
    bakSec.innerHTML = `<div class="ss2-cp-sec-title">Backup & Restore File (.json)</div>`;
    const bakRow = document.createElement("div");
    bakRow.className = "ss2-cp-row";

    const expBtn = document.createElement("button");
    expBtn.className = "ss2-pr-btn";
    expBtn.textContent = "📤 Export Backup (.json)";
    expBtn.onclick = () => {
        const blob = new Blob([JSON.stringify(presets, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "sheetsage2_user_chord_presets.json";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    };
    bakRow.appendChild(expBtn);

    const impBtn = document.createElement("button");
    impBtn.className = "ss2-pr-btn";
    impBtn.textContent = "📥 Import Backup (.json)";
    impBtn.onclick = () => {
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = ".json";
        inp.onchange = async () => {
            const f = inp.files?.[0];
            if (!f) return;
            try {
                const parsed = JSON.parse(await f.text());
                const replace = !confirm("Click OK to MERGE with existing user presets, or Cancel to REPLACE them.");
                const resp = await api.fetchApi("/sheetsage2_abc_editor/chord_presets/import", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ presets: parsed, replace }),
                });
                if (resp.ok) {
                    const data = await resp.json();
                    presets = data.user_presets || {};
                    onPresetsChanged(presets);
                    renderList();
                }
            } catch (err) {
                alert("Invalid JSON preset backup file.");
            }
        };
        inp.click();
    };
    bakRow.appendChild(impBtn);
    bakSec.appendChild(bakRow);
    body.appendChild(bakSec);

    card.appendChild(body);

    const ftr = document.createElement("div");
    ftr.className = "ss2-cp-ftr";
    const doneBtn = document.createElement("button");
    doneBtn.className = "ss2-pr-btn primary";
    doneBtn.textContent = "Done";
    doneBtn.onclick = () => overlay.remove();
    ftr.appendChild(doneBtn);
    card.appendChild(ftr);

    document.body.appendChild(overlay);
}