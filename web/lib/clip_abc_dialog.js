// Piano Roll clip ABC import/export dialogs + LLM prompt clipboard helpers.
import { api } from "../../../scripts/api.js";
import {
    CLIP_ABC_IMPORT_MODES,
    CLIP_ABC_TRACKS,
    LLM_PROMPT_PRESETS,
    applyClipAbcImport,
    barsToAbc,
    buildLlmPrompt,
    normalizeKeyName,
    parseChordSymbol,
    summarizeClipBars,
} from "./clip_abc.js";

const CHORD_PREVIEW_IVS = {
    "": [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8],
    "7": [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
    dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], sus4: [0, 5, 7],
    sus2: [0, 2, 7], "6": [0, 4, 7, 9], m6: [0, 3, 7, 9],
    "7sus4": [0, 5, 7, 10], "m(maj7)": [0, 3, 7, 11],
};

let dialogAudioCtx = null;
let rememberedLlmDirection = "";
let rememberedIncludeArrangementContext = false;

function ensureDialogAudio() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!dialogAudioCtx) dialogAudioCtx = new AudioCtx();
    if (dialogAudioCtx.state === "suspended") dialogAudioCtx.resume();
    return dialogAudioCtx;
}

function injectClipAbcDialogStyles() {
    if (document.getElementById("ss2-cabc-styles")) return;
    const st = document.createElement("style");
    st.id = "ss2-cabc-styles";
    st.textContent = `
        .cabc-overlay {
            position: fixed;
            inset: 0;
            background: rgba(6, 8, 13, 0.78);
            backdrop-filter: blur(3px);
            z-index: 10120;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 16px;
            font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
            color: #e2e8f0;
        }
        .cabc-overlay.cabc-mismatch-overlay { z-index: 10140; }
        .cabc-modal {
            width: min(780px, 96vw);
            max-height: 92vh;
            background: #141720;
            border: 1px solid #3b445b;
            border-left: 3px solid #60a5fa;
            border-radius: 9px;
            box-shadow: 0 24px 64px rgba(0, 0, 0, 0.7);
            display: flex;
            flex-direction: column;
            overflow: hidden;
            font-size: 12px;
        }
        .cabc-modal.cabc-mismatch { border-left-color: #f59e0b; width: min(640px, 95vw); }
        .cabc-head {
            padding: 10px 12px;
            background: #1a1f2b;
            border-bottom: 1px solid #2d3446;
            display: flex;
            flex-direction: column;
            gap: 3px;
            flex-shrink: 0;
        }
        .cabc-title { font-weight: 700; color: #93c5fd; font-size: 13px; }
        .cabc-modal.cabc-mismatch .cabc-title { color: #fcd34d; }
        .cabc-hint { color: #94a3b8; font-size: 11px; line-height: 1.35; }
        .cabc-body {
            padding: 10px 12px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            overflow-y: auto;
        }
        .cabc-footer {
            padding: 8px 12px;
            background: #171b26;
            border-top: 1px solid #2d3446;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: flex-end;
            gap: 6px;
            flex-shrink: 0;
        }
        .cabc-footer .cabc-footer-left { margin-right: auto; display: flex; gap: 6px; align-items: center; }
        .cabc-section {
            display: flex;
            flex-direction: column;
            gap: 6px;
            padding: 7px 8px;
            background: #0f1218;
            border: 1px solid #2c3448;
            border-radius: 6px;
        }
        .cabc-section-title {
            font-size: 10px;
            font-weight: 700;
            color: #93c5fd;
            text-transform: uppercase;
            letter-spacing: 0.3px;
        }
        .cabc-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
        .cabc-check {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            color: #cbd5e1;
            font-size: 11px;
            cursor: pointer;
        }
        .cabc-check.disabled { opacity: 0.5; cursor: default; }
        .cabc-check input { accent-color: #38bdf8; }
        .cabc-textarea, .cabc-input, .cabc-select {
            background: #0d0f14;
            color: #f1f5f9;
            border: 1px solid #33394b;
            border-radius: 4px;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11px;
            padding: 4px 6px;
            user-select: text;
            -webkit-user-select: text;
        }
        .cabc-textarea { width: 100%; min-height: 150px; resize: vertical; color: #a5f3fc; line-height: 1.35; }
        .cabc-textarea.cabc-direction { min-height: 64px; color: #f1f5f9; }
        .cabc-input { width: 90px; }
        .cabc-select { width: auto; }
        .cabc-status { font-size: 11px; font-weight: 600; color: #94a3b8; min-height: 15px; }
        .cabc-status.ok { color: #86efac; }
        .cabc-status.warn { color: #fcd34d; }
        .cabc-status.error { color: #fca5a5; }
        .cabc-status.info { color: #93c5fd; }
        .cabc-summary {
            font-size: 11px;
            color: #cbd5e1;
            line-height: 1.45;
            font-family: ui-monospace, monospace;
            background: #0b0e14;
            border: 1px solid #2c3448;
            border-radius: 5px;
            padding: 5px 6px;
        }
        .cabc-mismatch-list {
            display: flex;
            flex-direction: column;
            gap: 3px;
            max-height: 150px;
            overflow-y: auto;
            padding: 4px 5px;
            background: #0b0e14;
            border: 1px solid #2c3448;
            border-radius: 5px;
            font-size: 11px;
            color: #fde68a;
        }
        .cabc-mismatch-item { line-height: 1.35; }
        .cabc-fix-section {
            display: flex;
            flex-direction: column;
            gap: 4px;
            padding: 6px;
            background: #0e1a14;
            border: 1px solid #166534;
            border-radius: 5px;
        }
        .cabc-fix-title { font-size: 10px; font-weight: 700; color: #86efac; text-transform: uppercase; letter-spacing: 0.3px; }
        .cabc-fix-list {
            display: flex;
            flex-direction: column;
            gap: 2px;
            max-height: 110px;
            overflow-y: auto;
            padding: 3px 5px;
            background: #0b0e14;
            border: 1px solid #2c3448;
            border-radius: 4px;
            font-size: 11px;
            color: #bbf7d0;
            line-height: 1.35;
        }
        .cabc-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            display: inline-block;
            flex-shrink: 0;
        }
        .cabc-mode-desc { color: #94a3b8; font-size: 10.5px; line-height: 1.35; }
        .cabc-ext-name {
            font-family: ui-monospace, monospace;
            color: #7dd3fc;
            font-size: 11px;
            overflow-wrap: anywhere;
        }
        .cabc-mono-note { color: #94a3b8; font-size: 10px; line-height: 1.35; }
        .cabc-footer .ss2-btn { cursor: pointer; }
        .cabc-footer .ss2-btn:disabled { opacity: 0.45; cursor: default; }
        .cabc-midi-list {
            display: flex;
            flex-direction: column;
            gap: 3px;
            max-height: 230px;
            overflow-y: auto;
            padding: 4px;
            background: #0b0e14;
            border: 1px solid #2c3448;
            border-radius: 5px;
        }
        .cabc-midi-row {
            display: grid;
            grid-template-columns: 18px minmax(100px, 1fr) minmax(145px, 1.25fr) 115px;
            gap: 6px;
            align-items: center;
            padding: 3px 4px;
            border-radius: 4px;
            font-size: 11px;
        }
        .cabc-midi-row:hover { background: #1b2130; }
        .cabc-midi-name { color: #f1f5f9; font-weight: 600; overflow-wrap: anywhere; }
        .cabc-midi-meta { color: #94a3b8; font-size: 10px; line-height: 1.25; overflow-wrap: anywhere; }
        .cabc-midi-row select {
            width: 100%;
            font-size: 10px;
            padding: 1px 3px;
            background: #0d0f14;
            color: #f1f5f9;
            border: 1px solid #33394b;
            border-radius: 4px;
        }
        .cabc-radio-opt {
            display: flex;
            align-items: flex-start;
            gap: 5px;
            font-size: 11px;
            color: #cbd5e1;
            cursor: pointer;
            line-height: 1.35;
        }
        .cabc-radio-opt strong { color: #e2e8f0; }
    `;
    document.head.appendChild(st);
}

function setStatus(el, kind, text) {
    if (!el) return;
    el.className = `cabc-status ${kind || ""}`.trim();
    el.textContent = text || "";
}

function sanitizeFilenameBase(raw, fallback = "clip") {
    const cleaned = String(raw ?? "").trim().replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").replace(/^_+|_+$/g, "");
    return cleaned || fallback;
}

async function copyTextToClipboard(text) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (_) {}
    try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        ta.style.top = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
    } catch (_) {
        return false;
    }
}

function downloadTextFile(filename, text) {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createDialogShell(titleText, hintText) {
    injectClipAbcDialogStyles();
    const overlay = document.createElement("div");
    overlay.className = "cabc-overlay";
    const modal = document.createElement("div");
    modal.className = "cabc-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    const head = document.createElement("div");
    head.className = "cabc-head";
    const title = document.createElement("div");
    title.className = "cabc-title";
    title.textContent = titleText;
    const hint = document.createElement("div");
    hint.className = "cabc-hint";
    hint.textContent = hintText || "";
    head.append(title, hint);
    const body = document.createElement("div");
    body.className = "cabc-body";
    const footer = document.createElement("div");
    footer.className = "cabc-footer";
    modal.append(head, body, footer);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    return { overlay, modal, head, title, hint, body, footer };
}

export function showAbcMismatchDialog({
    title = "Import ABC — non-conforming notation",
    summary = "",
    mismatches = [],
    actionLabel = "Import anyway (best-effort)",
    cancelLabel = "Cancel",
    normalizeResult = null,
}) {
    injectClipAbcDialogStyles();
    return new Promise((resolve) => {
        const overlay = document.createElement("div");
        overlay.className = "cabc-overlay cabc-mismatch-overlay";
        const modal = document.createElement("div");
        modal.className = "cabc-modal cabc-mismatch";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        const head = document.createElement("div");
        head.className = "cabc-head";
        const titleEl = document.createElement("div");
        titleEl.className = "cabc-title";
        titleEl.textContent = `⚠ ${title}`;
        const hint = document.createElement("div");
        hint.className = "cabc-hint";
        hint.textContent = summary || "This ABC uses notation outside the SheetSage2 / Yue2 / ACE Flash v1-safe subset.";
        head.append(titleEl, hint);
        const body = document.createElement("div");
        body.className = "cabc-body";
        const list = document.createElement("div");
        list.className = "cabc-mismatch-list";
        const items = Array.isArray(mismatches) ? mismatches : [];
        if (!items.length) {
            const item = document.createElement("div");
            item.className = "cabc-mismatch-item";
            item.textContent = "• Unsupported notation detected.";
            list.appendChild(item);
        } else {
            for (const m of items) {
                const item = document.createElement("div");
                item.className = "cabc-mismatch-item";
                item.textContent = `• ${typeof m === "string" ? m : (m?.message || m?.code || "Unsupported notation")}`;
                list.appendChild(item);
            }
        }
        body.appendChild(list);

        const changes = Array.isArray(normalizeResult?.changes) ? normalizeResult.changes : [];
        const remaining = Array.isArray(normalizeResult?.remaining_mismatches)
            ? normalizeResult.remaining_mismatches
            : (Array.isArray(normalizeResult?.mismatches) ? normalizeResult.mismatches : []);
        let fixSection = null;
        if (normalizeResult) {
            fixSection = document.createElement("div");
            fixSection.className = "cabc-fix-section";
            const fixTitle = document.createElement("div");
            fixTitle.className = "cabc-fix-title";
            fixTitle.textContent = changes.length
                ? `Safe fixes available (${changes.length})`
                : "Safe fixes available (none)";
            fixSection.appendChild(fixTitle);
            if (changes.length) {
                const fixList = document.createElement("div");
                fixList.className = "cabc-fix-list";
                for (const ch of changes) {
                    const item = document.createElement("div");
                    item.textContent = `• ${typeof ch === "string" ? ch : (ch?.message || ch?.code || String(ch))}`;
                    fixList.appendChild(item);
                }
                fixSection.appendChild(fixList);
            }
            const remNote = document.createElement("div");
            remNote.className = "cabc-mono-note";
            if (!changes.length) {
                remNote.textContent = "No safe automatic fixes are available for these items — edit the ABC or use best-effort import.";
            } else if (remaining.length) {
                remNote.textContent = `After normalization, ${remaining.length} non-conforming item(s) remain — Normalize & Import will continue best-effort for those.`;
                remNote.title = remaining.slice(0, 12).map((m) => `• ${typeof m === "string" ? m : (m?.message || m?.code || "")}`).join("\n");
                remNote.style.color = "#fcd34d";
            } else {
                remNote.textContent = "After normalization, the ABC will be strict SheetSage2-compatible.";
                remNote.style.color = "#86efac";
            }
            fixSection.appendChild(remNote);
            body.appendChild(fixSection);
        }

        const note = document.createElement("div");
        note.className = "cabc-mono-note";
        note.textContent = "Best-effort import may skip, collapse, or approximate unsupported notation. Cancel to edit the ABC manually.";
        body.appendChild(note);

        const footer = document.createElement("div");
        footer.className = "cabc-footer";
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "ss2-btn";
        cancelBtn.textContent = cancelLabel;
        const okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = "ss2-btn";
        okBtn.textContent = actionLabel;
        const normalizeBtn = document.createElement("button");
        normalizeBtn.type = "button";
        normalizeBtn.className = "ss2-btn primary";
        normalizeBtn.textContent = "✨ Normalize & Import";
        normalizeBtn.title = "Apply the safe fixes shown above, then import (remaining unsupported items are handled best-effort)";
        normalizeBtn.style.display = changes.length ? "" : "none";
        if (changes.length) {
            okBtn.className = "ss2-btn";
            normalizeBtn.className = "ss2-btn primary";
        } else {
            okBtn.className = "ss2-btn primary";
        }
        footer.append(cancelBtn, okBtn, normalizeBtn);
        modal.append(head, body, footer);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            document.removeEventListener("keydown", onKey, true);
            overlay.remove();
            resolve(value);
        };
        const onKey = (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                finish("cancel");
            }
        };
        document.addEventListener("keydown", onKey, true);
        overlay.onclick = (e) => { if (e.target === overlay) finish("cancel"); };
        cancelBtn.onclick = () => finish("cancel");
        okBtn.onclick = () => finish("best_effort");
        normalizeBtn.onclick = () => finish("normalize");
        (changes.length ? normalizeBtn : okBtn).focus();
    });
}

function previewBarsAudio(bars, bpm, onEnd = null) {
    const ctx = ensureDialogAudio();
    if (!ctx) return () => {};
    const starts = [];
    let totalQ = 0;
    for (const b of (bars || [])) {
        starts.push(totalQ);
        const mn = Number(b?.meter_num) > 0 ? Number(b.meter_num) : 4;
        const md = Number(b?.meter_den) > 0 ? Number(b.meter_den) : 4;
        totalQ += (mn * 4) / md;
    }
    if (totalQ <= 0) { if (onEnd) onEnd(); return () => {}; }
    const secPerQ = 60 / Math.max(20, Number(bpm) || 120);
    const t0 = ctx.currentTime + 0.04;
    const nodes = [];
    const sched = (startS, durS, midi, type, peak) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(440 * Math.pow(2, (midi - 69) / 12), t0 + startS);
        const atk = Math.min(0.015, durS * 0.25);
        const rel = Math.min(0.05, durS * 0.3);
        g.gain.setValueAtTime(0.0001, t0 + startS);
        g.gain.linearRampToValueAtTime(peak, t0 + startS + atk);
        g.gain.setValueAtTime(peak, t0 + startS + Math.max(atk, durS - rel));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + startS + durS);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t0 + startS);
        osc.stop(t0 + startS + durS + 0.02);
        nodes.push(osc, g);
    };
    (bars || []).forEach((b, bIdx) => {
        const bStart = starts[bIdx];
        const bLen = (Number(b.meter_num) || 4) * 4 / (Number(b.meter_den) || 4);
        for (const n of (b.vocal_notes || [])) {
            sched((bStart + Number(n.offset_q || 0)) * secPerQ, Math.max(0.04, Number(n.dur_q || 0) * secPerQ), Number(n.midi), "triangle", 0.13);
        }
        for (const n of (b.ins_notes || [])) {
            sched((bStart + Number(n.offset_q || 0)) * secPerQ, Math.max(0.04, Number(n.dur_q || 0) * secPerQ), Number(n.midi), "sine", 0.10);
        }
        const chords = b.chords || [];
        chords.forEach((ch, idx) => {
            const parsed = parseChordSymbol(ch.symbol);
            if (!parsed) return;
            const nextOff = idx + 1 < chords.length ? Number(chords[idx + 1].offset_q || 0) : bLen;
            const durQ = Math.max(0.05, nextOff - Number(ch.offset_q || 0));
            const ivs = CHORD_PREVIEW_IVS[parsed.quality] || CHORD_PREVIEW_IVS[""];
            for (const iv of ivs) {
                sched((bStart + Number(ch.offset_q || 0)) * secPerQ, durQ * secPerQ, 48 + ((parsed.rootPc + iv) % 12), "sine", 0.03);
            }
        });
    });
    let stopped = false;
    let timer = null;
    const stop = () => {
        if (stopped) return;
        stopped = true;
        if (timer) clearTimeout(timer);
        for (const n of nodes) {
            try { n.stop(); } catch (_) {}
            try { n.disconnect(); } catch (_) {}
        }
    };
    timer = setTimeout(() => {
        if (stopped) return;
        stop();
        if (onEnd) onEnd();
    }, Math.max(100, totalQ * secPerQ * 1000 + 120));
    return stop;
}

export async function copyClipLlmPrompt({ bars, clipLabel, bpm, key, onStatus = null }) {
    try {
        const prompt = buildLlmPrompt({ bars, clipLabel, bpm, key });
        const ok = await copyTextToClipboard(prompt);
        if (onStatus) onStatus(ok ? "ok" : "error", ok ? "📋 Copied LLM prompt to clipboard." : "Could not copy LLM prompt to clipboard.");
        return ok;
    } catch (err) {
        if (onStatus) onStatus("error", "Could not build LLM prompt: " + (err?.message || err));
        return false;
    }
}

export function openClipAbcImportDialog({
    clipLabel = "clip",
    bars = [],
    bpm = 120,
    key = "C",
    playheadQ = 0,
    hasUnsavedChanges = null,
    onApply = null,
    onStatus = null,
    initialText = "",
    dialogTitle = "",
    dialogHint = "",
}) {
    const shell = createDialogShell(
        dialogTitle || `📂 Import ABC — % ${clipLabel || "clip"}`,
        dialogHint || "Paste SheetSage2-compatible ABC or open an .abc/.txt file. Use Check ABC before previewing or importing."
    );
    const baseBars = JSON.parse(JSON.stringify(bars || []));
    const activeKey = normalizeKeyName(key || "C");
    const playhead = Math.max(0, Number(playheadQ) || 0);
    let checkResult = null;
    let checkedText = "";
    let checking = false;
    let busy = false;
    let stopPreview = null;

    const stopPreviewAudio = () => {
        if (stopPreview) {
            try { stopPreview(); } catch (_) {}
            stopPreview = null;
        }
    };

    // --- Notational input section ---
    const inputSec = document.createElement("div");
    inputSec.className = "cabc-section";
    const inputTtl = document.createElement("div");
    inputTtl.className = "cabc-section-title";
    inputTtl.textContent = "ABC notation";
    const inputRow = document.createElement("div");
    inputRow.className = "cabc-row";
    const pasteBtn = document.createElement("button");
    pasteBtn.type = "button"; pasteBtn.className = "ss2-btn"; pasteBtn.textContent = "📋 Paste ABC";
    pasteBtn.title = "Paste ABC from clipboard into the text box";
    const openBtn = document.createElement("button");
    openBtn.type = "button"; openBtn.className = "ss2-btn"; openBtn.textContent = "📂 Open .abc";
    openBtn.title = "Load an .abc or .txt file into the text box";
    const fileInp = document.createElement("input");
    fileInp.type = "file"; fileInp.accept = ".abc,.txt,text/plain"; fileInp.style.display = "none";
    const checkBtn = document.createElement("button");
    checkBtn.type = "button"; checkBtn.className = "ss2-btn primary"; checkBtn.textContent = "✓ Check ABC";
    checkBtn.title = "Validate and inspect the ABC against the SheetSage2 / Yue2 / ACE Flash v1-safe subset";
    inputRow.append(pasteBtn, openBtn, fileInp, checkBtn);
    const ta = document.createElement("textarea");
    ta.className = "cabc-textarea";
    ta.spellcheck = false;
    ta.placeholder = [
        "Paste or write ABC for this clip here...",
        "Example:",
        "X:1",
        "M:4/4",
        "L:1/8",
        "Q:1/4=110",
        "K:Am",
        "V:Ins",
        '"Am7"z A c2 e2 c2 | "Dm7"d2 c A "E7"B2 ^G2 |',
    ].join("\n");
    inputSec.append(inputTtl, inputRow, ta);

    // --- Check panel ---
    const checkSec = document.createElement("div");
    checkSec.className = "cabc-section";
    checkSec.style.display = "none";
    const checkTtl = document.createElement("div");
    checkTtl.className = "cabc-section-title";
    checkTtl.textContent = "Check result";
    const checkSummary = document.createElement("div");
    checkSummary.className = "cabc-summary";
    const checkMismatchList = document.createElement("div");
    checkMismatchList.className = "cabc-mismatch-list";
    checkSec.append(checkTtl, checkSummary, checkMismatchList);

    // --- Options section ---
    const optsSec = document.createElement("div");
    optsSec.className = "cabc-section";
    const optsTtl = document.createElement("div");
    optsTtl.className = "cabc-section-title";
    optsTtl.textContent = "Import options";
    const modeRow = document.createElement("div");
    modeRow.className = "cabc-row";
    const modeLbl = document.createElement("label");
    modeLbl.textContent = "Mode:";
    modeLbl.style.color = "#cbd5e1";
    modeLbl.style.fontSize = "11px";
    const modeSel = document.createElement("select");
    modeSel.className = "cabc-select";
    for (const m of CLIP_ABC_IMPORT_MODES) {
        const o = document.createElement("option");
        o.value = m.value;
        o.textContent = m.label;
        modeSel.appendChild(o);
    }
    modeLbl.appendChild(modeSel);
    modeRow.appendChild(modeLbl);
    const startWrap = document.createElement("label");
    startWrap.className = "cabc-row";
    startWrap.style.color = "#cbd5e1";
    startWrap.style.fontSize = "11px";
    startWrap.textContent = "Start bar:";
    const startBarInp = document.createElement("input");
    startBarInp.type = "number";
    startBarInp.className = "cabc-input";
    startBarInp.min = "1";
    startBarInp.max = String(Math.max(1, (bars || []).length));
    startBarInp.step = "1";
    startBarInp.value = "1";
    startWrap.appendChild(startBarInp);
    modeRow.appendChild(startWrap);
    const modeDescEl = document.createElement("div");
    modeDescEl.className = "cabc-mode-desc";

    const tracksRow = document.createElement("div");
    tracksRow.className = "cabc-row";
    const trackChecks = {};
    for (const track of CLIP_ABC_TRACKS) {
        const lbl = document.createElement("label");
        lbl.className = "cabc-check";
        const chk = document.createElement("input");
        chk.type = "checkbox";
        chk.checked = true;
        const dot = document.createElement("span");
        dot.className = "cabc-dot";
        dot.style.background = track.color;
        const span = document.createElement("span");
        span.textContent = track.label;
        lbl.append(chk, dot, span);
        tracksRow.appendChild(lbl);
        trackChecks[track.key] = chk;
    }
    const matchKeyLbl = document.createElement("label");
    matchKeyLbl.className = "cabc-check";
    const matchKeyChk = document.createElement("input");
    matchKeyChk.type = "checkbox";
    const matchKeyTxt = document.createElement("span");
    matchKeyTxt.textContent = `Match clip key (transpose incoming notes and chords to ${activeKey})`;
    matchKeyLbl.append(matchKeyChk, matchKeyTxt);
    const projectTempoNote = document.createElement("span");
    projectTempoNote.className = "cabc-mono-note";
    projectTempoNote.textContent = `Project tempo stays ${Number(bpm) || 120} BPM.`;
    optsSec.append(optsTtl, modeRow, modeDescEl, tracksRow, matchKeyLbl, projectTempoNote);

    const statusEl = document.createElement("div");
    statusEl.className = "cabc-status";

    shell.body.append(inputSec, checkSec, optsSec, statusEl);

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button"; cancelBtn.className = "ss2-btn"; cancelBtn.textContent = "Cancel";
    const previewBtn = document.createElement("button");
    previewBtn.type = "button"; previewBtn.className = "ss2-btn"; previewBtn.textContent = "▶ Preview";
    previewBtn.title = "Preview the proposed import result before applying";
    const importBtn = document.createElement("button");
    importBtn.type = "button"; importBtn.className = "ss2-btn primary"; importBtn.textContent = "✓ Import";
    shell.footer.append(cancelBtn, previewBtn, importBtn);

    const isCheckedForCurrentText = () => {
        const txt = ta.value.trim();
        return Boolean(txt && checkResult && checkedText === txt);
    };
    const updateButtons = () => {
        const ok = isCheckedForCurrentText();
        previewBtn.disabled = !ok || checking || busy;
        importBtn.disabled = !ok || checking || busy;
    };
    const invalidateCheck = (msg = "Text changed — click Check ABC to validate again.") => {
        checkResult = null;
        checkedText = "";
        checkSec.style.display = "none";
        stopPreviewAudio();
        setStatus(statusEl, "info", msg);
        updateButtons();
    };
    const renderCheckResult = (data) => {
        if (!data) { checkSec.style.display = "none"; return; }
        checkSec.style.display = "";
        const counts = data.counts || {};
        const strictLine = data.strict_ok
            ? "✓ Strict SheetSage2-compatible subset"
            : `⚠ ${Array.isArray(data.mismatches) ? data.mismatches.length : 0} non-conforming item(s) found`;
        const routed = data.routed_unlabeled_to_ins ? " · unlabeled melody → Instrumental" : "";
        checkSummary.textContent = `${strictLine}${routed}\nBars: ${data.bars ?? "?"} · Key: ${data.key || "?"} · Tempo: ${data.bpm ?? "?"} BPM · Meter: ${data.meter || "?"} · Instrumental: ${counts.instrumental_notes ?? 0} · Chords: ${counts.chords ?? 0} · Vocal: ${counts.vocal_notes ?? 0}`;
        checkMismatchList.innerHTML = "";
        const mismatches = Array.isArray(data.mismatches) ? data.mismatches : [];
        if (mismatches.length) {
            for (const m of mismatches) {
                const item = document.createElement("div");
                item.className = "cabc-mismatch-item";
                item.textContent = `• ${typeof m === "string" ? m : (m?.message || m?.code || "Mismatch")}`;
                checkMismatchList.appendChild(item);
            }
            checkMismatchList.style.display = "";
        } else {
            checkMismatchList.style.display = "none";
        }
    };
    const updateModeUI = () => {
        const mode = modeSel.value;
        const meta = CLIP_ABC_IMPORT_MODES.find((m) => m.value === mode);
        let desc = meta ? meta.description : "";
        if (mode === "insert") desc += ` Current playhead: Q ${playhead.toFixed(2)}.`;
        modeDescEl.textContent = desc;
        startWrap.style.display = (mode === "replace" || mode === "merge") ? "" : "none";
    };
    modeSel.onchange = () => {
        stopPreviewAudio();
        updateModeUI();
        updateButtons();
    };
    ta.oninput = () => {
        if (checkedText && ta.value.trim() !== checkedText) invalidateCheck();
    };

    pasteBtn.onclick = async () => {
        let txt = "";
        try {
            if (navigator.clipboard?.readText) txt = await navigator.clipboard.readText();
        } catch (_) {}
        if (!txt || !txt.trim()) {
            const manual = window.prompt("Paste SheetSage2-compatible ABC here:");
            if (manual === null) return;
            txt = manual;
        }
        if (!txt || !txt.trim()) {
            setStatus(statusEl, "error", "Clipboard is empty.");
            return;
        }
        ta.value = txt;
        invalidateCheck("Pasted from clipboard — click Check ABC to validate.");
    };
    openBtn.onclick = () => fileInp.click();
    fileInp.onchange = async () => {
        const file = fileInp.files?.[0];
        fileInp.value = "";
        if (!file) return;
        try {
            const txt = String(await file.text() || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
            ta.value = txt;
            invalidateCheck(`Loaded ${file.name} — click Check ABC to validate.`);
        } catch (err) {
            setStatus(statusEl, "error", "Could not read file: " + (err?.message || err));
        }
    };

    const runCheck = async () => {
        if (checking) return null;
        const txt = ta.value.trim();
        if (!txt) {
            setStatus(statusEl, "error", "ABC text is empty — paste or open a file first.");
            return null;
        }
        checking = true;
        checkBtn.disabled = true;
        checkBtn.textContent = "⏳ Checking...";
        setStatus(statusEl, "info", "Checking ABC...");
        try {
            const resp = await api.fetchApi("/sheetsage2_abc_editor/parse_clip_abc", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ abc_text: txt, clip_mode: true }),
            });
            let data = {};
            try { data = await resp.json(); } catch (_) {}
            checking = false;
            checkBtn.disabled = false;
            checkBtn.textContent = "✓ Check ABC";
            if (!resp.ok || !data?.valid) {
                checkResult = null;
                checkedText = "";
                renderCheckResult({
                    strict_ok: false,
                    mismatches: [{ message: data?.error || "ABC could not be parsed." }],
                    counts: {},
                    bars: 0,
                });
                setStatus(statusEl, "error", "✕ " + (data?.error || "ABC is not valid."));
                updateButtons();
                return null;
            }
            checkResult = data;
            checkedText = txt;
            renderCheckResult(data);
            const mismatchCount = Array.isArray(data.mismatches) ? data.mismatches.length : 0;
            if (mismatchCount) setStatus(statusEl, "warn", `⚠ Valid ABC with ${mismatchCount} non-conforming item(s) — Import will ask to confirm best-effort.`);
            else setStatus(statusEl, "ok", "✓ Valid ABC — strict SheetSage2-compatible.");
            updateButtons();
            return data;
        } catch (err) {
            checking = false;
            checkBtn.disabled = false;
            checkBtn.textContent = "✓ Check ABC";
            checkResult = null;
            checkedText = "";
            setStatus(statusEl, "error", "✕ Check request failed: " + (err?.message || err));
            updateButtons();
            return null;
        }
    };
    checkBtn.onclick = () => runCheck();

    const computeProposed = (dataOverride = null) => {
        const data = dataOverride || checkResult;
        if (!data || (!dataOverride && !isCheckedForCurrentText())) {
            throw new Error("Click Check ABC first so the current notation is validated.");
        }
        const mode = modeSel.value;
        return applyClipAbcImport({
            bars: baseBars,
            incomingBars: data.bars_json || [],
            mode,
            startBar: Math.max(1, Math.floor(Number(startBarInp.value) || 1)),
            playheadQ: playhead,
            includeIns: trackChecks.ins.checked,
            includeChords: trackChecks.chords.checked,
            includeVocal: trackChecks.vocal.checked,
            matchKey: matchKeyChk.checked,
            targetKey: activeKey,
            incomingKey: data.key || "C",
            bpm,
        });
    };

    const fetchNormalizePreview = async () => {
        const txt = ta.value.trim();
        try {
            const resp = await api.fetchApi("/sheetsage2_abc_editor/normalize_abc_import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ abc_text: txt, clip_mode: true }),
            });
            let data = {};
            try { data = await resp.json(); } catch (_) {}
            if (!resp.ok || !data?.valid) return null;
            return data;
        } catch (err) {
            console.warn("ABC normalize preview failed:", err);
            return null;
        }
    };

    previewBtn.onclick = () => {
        stopPreviewAudio();
        try {
            const proposed = computeProposed();
            if (typeof onStatus === "function") onStatus("info", "Previewing proposed import...");
            const proposedBpm = Number(bpm) || Number(proposed.bars?.[0]?.bpm) || 120;
            setStatus(statusEl, "info", `▶ Previewing proposed result (${proposed.bars.length} bar${proposed.bars.length === 1 ? "" : "s"})...`);
            stopPreview = previewBarsAudio(proposed.bars, proposedBpm, () => {
                stopPreview = null;
                if (shell.overlay.isConnected) setStatus(statusEl, "info", "Preview finished.");
            });
        } catch (err) {
            setStatus(statusEl, "error", "✕ " + (err?.message || err));
        }
    };

    importBtn.onclick = async () => {
        if (busy) return;
        if (!isCheckedForCurrentText()) {
            setStatus(statusEl, "error", "Click Check ABC first so the current notation is validated.");
            return;
        }
        const mode = modeSel.value;
        if (mode === "new" && typeof hasUnsavedChanges === "function" && hasUnsavedChanges()) {
            const ok = confirm(
                "This source roll has unsaved edits. Opening an independent imported draft will discard them?\n\n" +
                "Save source edits first with ✓ Apply to Clip. Continue with the new draft?"
            );
            if (!ok) {
                setStatus(statusEl, "info", "Cancelled — unsaved source edits kept.");
                return;
            }
        }
        const mismatches = Array.isArray(checkResult?.mismatches) ? checkResult.mismatches : [];
        let effectiveData = checkResult;
        if (mismatches.length) {
            const normalizeResult = await fetchNormalizePreview();
            const action = await showAbcMismatchDialog({
                title: "Import ABC — non-conforming notation",
                summary: `${mismatches.length} non-conforming item(s) found. Best-effort import may skip, collapse, or approximate unsupported notation.`,
                mismatches,
                actionLabel: "Import anyway (best-effort)",
                cancelLabel: "Cancel",
                normalizeResult,
            });
            if (action === "cancel") {
                setStatus(statusEl, "info", "Import cancelled — adjust the ABC and check again.");
                return;
            }
            if (action === "normalize") {
                if (!normalizeResult?.abc_text || normalizeResult.valid === false) {
                    setStatus(statusEl, "error", "✕ Could not normalize ABC for import.");
                    return;
                }
                effectiveData = normalizeResult;
                setStatus(statusEl, "info", "Applying safe fixes, then importing...");
            }
        }
        let proposed = null;
        try {
            proposed = computeProposed(effectiveData);
        } catch (err) {
            setStatus(statusEl, "error", "✕ " + (err?.message || err));
            return;
        }
        busy = true;
        stopPreviewAudio();
        previewBtn.disabled = true;
        importBtn.disabled = true;
        const okApply = typeof onApply === "function";
        if (!okApply) {
            busy = false;
            updateButtons();
            setStatus(statusEl, "error", "Import target is unavailable.");
            return;
        }
        const asDraft = mode === "new";
        try {
            onApply({
                bars: proposed.bars,
                isDraft: asDraft,
                statusText: proposed.status,
                mode,
            });
            if (typeof onStatus === "function") onStatus("ok", "✓ Imported ABC into Piano Roll.");
        } catch (err) {
            busy = false;
            updateButtons();
            setStatus(statusEl, "error", "✕ Could not apply import: " + (err?.message || err));
            return;
        }
        close();
    };

    const close = () => {
        stopPreviewAudio();
        document.removeEventListener("keydown", onKey, true);
        shell.overlay.remove();
    };
    const onKey = (e) => {
        if (e.key === "Escape" && !document.querySelector(".cabc-mismatch-overlay")) {
            e.preventDefault();
            e.stopPropagation();
            close();
        }
    };
    document.addEventListener("keydown", onKey, true);
    shell.overlay.onclick = (e) => { if (e.target === shell.overlay) close(); };
    cancelBtn.onclick = close;

    updateModeUI();
    updateButtons();
    if (initialText && String(initialText).trim()) {
        ta.value = String(initialText);
        setStatus(statusEl, "info", "Converted MIDI to ABC — checking...");
        runCheck();
    } else {
        setStatus(statusEl, "info", "Paste/open ABC or type it above, then click Check ABC.");
    }
    ta.focus();
}

function midiNoteLabel(m) {
    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const n = Number(m);
    if (!Number.isFinite(n)) return "?";
    return `${names[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}

export function openMidiTrackPickerDialog({ filename = "MIDI", inspect = {} }) {
    injectClipAbcDialogStyles();
    return new Promise((resolve) => {
        const info = inspect || {};
        const displayTitle = info.title || info.fallback_title || String(filename).replace(/\.(mid|midi)$/i, "");
        const shell = createDialogShell(
            `📂 Import MIDI — ${filename}`,
            `${displayTitle} · ${info.bars || "?"} bars · ${info.meter || "4/4"} · Key ${info.key || "?"} · ${info.bpm || "?"} BPM · ${info.track_count || (info.tracks?.length || 0)} track(s)`
        );
        const statusEl = document.createElement("div");
        statusEl.className = "cabc-status";
        const setStatus = (kind, text) => {
            statusEl.className = `cabc-status ${kind || ""}`.trim();
            statusEl.textContent = text || "";
        };

        const tracksSec = document.createElement("div");
        tracksSec.className = "cabc-section";
        const tracksTtl = document.createElement("div");
        tracksTtl.className = "cabc-section-title";
        tracksTtl.textContent = "Tracks — choose tracks and assign lanes";
        const list = document.createElement("div");
        list.className = "cabc-midi-list";
        const rows = [];
        const usedRoles = new Set();
        for (const tr of (info.tracks || [])) {
            const row = document.createElement("div");
            row.className = "cabc-midi-row";
            const chk = document.createElement("input");
            chk.type = "checkbox";
            const nameEl = document.createElement("div");
            nameEl.className = "cabc-midi-name";
            nameEl.textContent = tr.name || `Track ${Number(tr.idx) + 1}`;
            nameEl.title = tr.role_reason || "";
            const metaEl = document.createElement("div");
            metaEl.className = "cabc-midi-meta";
            const chStr = (tr.channels || []).length ? tr.channels.map((c) => Number(c) + 1).join(",") : "—";
            const metaParts = [
                `${tr.note_count || 0} notes`,
                tr.percussion_note_count ? `🥁 ${tr.percussion_note_count} perc` : null,
                `ch ${chStr}`,
            ];
            if (tr.note_count && tr.pitch_min != null && tr.pitch_max != null) {
                metaParts.push(`range ${midiNoteLabel(tr.pitch_min)}–${midiNoteLabel(tr.pitch_max)}`);
                metaParts.push(`poly ~${tr.avg_polyphony ?? "?"}`);
            }
            metaEl.textContent = metaParts.filter(Boolean).join(" · ");
            const roleSel = document.createElement("select");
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
                updateStatus();
            };
            roleSel.onchange = () => updateStatus();
            row.append(chk, nameEl, metaEl, roleSel);
            list.appendChild(row);
            rows.push(rowObj);
        }
        tracksSec.append(tracksTtl, list);
        shell.body.appendChild(tracksSec);

        const optsSec = document.createElement("div");
        optsSec.className = "cabc-section";
        const optsTtl = document.createElement("div");
        optsTtl.className = "cabc-section-title";
        optsTtl.textContent = "MIDI conversion options";
        optsSec.appendChild(optsTtl);
        const modeName = `cabc-midi-mode-${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        const mkMode = (value, titleText, descText, checked) => {
            const lbl = document.createElement("label");
            lbl.className = "cabc-radio-opt";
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
        const preserveRadio = mkMode("separate", "Preserve separation (recommended)", "one selected track per Instrumental / Chords / Vocal lane.", true);
        const mergeRadio = mkMode("merge", "Merge selected tracks into Instrumental", "combine selected tracks into one Instrumental melody line (intentional blend).", false);
        const inferLbl = document.createElement("label");
        inferLbl.className = "cabc-check";
        const inferChk = document.createElement("input");
        inferChk.type = "checkbox";
        inferChk.checked = true;
        const inferTxt = document.createElement("span");
        inferTxt.textContent = "Infer chord symbols from selected notes when no Chords track is assigned";
        inferLbl.append(inferChk, inferTxt);
        optsSec.appendChild(inferLbl);
        shell.body.appendChild(optsSec);

        const note = document.createElement("div");
        note.className = "cabc-mono-note";
        note.textContent = "After converting, the clip import dialog opens with Check ABC, import modes, track protection, preview and Match clip key for this clip.";
        shell.body.appendChild(note);
        shell.body.appendChild(statusEl);

        const footer = shell.footer;
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button"; cancelBtn.className = "ss2-btn"; cancelBtn.textContent = "Cancel";
        const importBtn = document.createElement("button");
        importBtn.type = "button"; importBtn.className = "ss2-btn primary"; importBtn.textContent = "✓ Import MIDI";
        importBtn.title = "Convert selected MIDI tracks to ABC and continue to clip import options";
        footer.append(cancelBtn, importBtn);

        const getMode = () => (mergeRadio.checked ? "merge" : "separate");
        const ROLE_LABELS = { ins: "Instrumental", chords: "Chords", vocal: "Vocal" };
        const updateStatus = () => {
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
            const chordNote = counts.chords ? "Chord symbols will come from the Chords track." : (inferChk.checked ? "Chord symbols will be inferred from selected notes." : "No chord symbols.");
            setStatus("ok", `Will convert: ${laneDesc}. ${chordNote}`);
            importBtn.disabled = false;
        };
        for (const radio of [preserveRadio, mergeRadio]) radio.onchange = updateStatus;
        inferChk.onchange = updateStatus;
        updateStatus();

        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            document.removeEventListener("keydown", onKey, true);
            shell.overlay.remove();
            resolve(value);
        };
        const onKey = (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                finish(null);
            }
        };
        document.addEventListener("keydown", onKey, true);
        shell.overlay.onclick = (e) => { if (e.target === shell.overlay) finish(null); };
        cancelBtn.onclick = () => finish(null);
        importBtn.onclick = () => {
            if (importBtn.disabled) return;
            const mode = getMode();
            const selected = rows.filter((r) => r.chk.checked);
            const tracksPayload = mode === "merge"
                ? selected.map((r) => ({ idx: r.idx, role: "ins" }))
                : selected.filter((r) => r.roleSel.value !== "ignore").map((r) => ({ idx: r.idx, role: r.roleSel.value }));
            if (!tracksPayload.length) return;
            finish({
                merge_mode: mode,
                infer_chords: Boolean(inferChk.checked),
                single_section: true,
                tracks: tracksPayload,
            });
        };
    });
}

export async function pickMidiFileForClip(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    const midiB64 = btoa(bin);
    const inspResp = await api.fetchApi("/sheetsage2_abc_editor/inspect_midi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ midi_b64: midiB64, filename: file.name }),
    });
    let inspect = {};
    try { inspect = await inspResp.json(); } catch (_) {}
    if (!inspResp.ok || !Array.isArray(inspect?.tracks)) {
        throw new Error(inspect?.error || "Could not inspect MIDI file.");
    }
    const options = await openMidiTrackPickerDialog({ filename: file.name, inspect });
    if (!options) return null;
    const impResp = await api.fetchApi("/sheetsage2_abc_editor/import_midi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ midi_b64: midiB64, filename: file.name, options }),
    });
    let data = {};
    try { data = await impResp.json(); } catch (_) {}
    if (!impResp.ok || !data?.abc_text) {
        throw new Error(data?.error || "Could not import MIDI file.");
    }
    return {
        abcText: data.abc_text,
        filename: file.name,
        title: data.title,
        bpm: data.bpm,
        key: data.key,
        bars: data.bars,
    };
}

export async function exportClipMidiToFile({ bars = [], bpm = 120, key = "C", title = "clip" }) {
    const resp = await api.fetchApi("/sheetsage2_abc_editor/export_clip_midi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bars, bpm, key, title }),
    });
    if (!resp.ok) {
        let data = {};
        try { data = await resp.json(); } catch (_) {}
        throw new Error(data?.error || "MIDI export failed.");
    }
    const blob = await resp.blob();
    const safeBase = sanitizeFilenameBase(title || "clip", "clip");
    const filename = `${safeBase}.mid`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return filename;
}

export function openClipAbcExportDialog({
    clipLabel = "clip",
    bars = [],
    bpm = 120,
    key = "C",
    selectedNotes = null,
    onStatus = null,
    arrangementClips = [],
    currentClipId = null,
}) {
    const info = summarizeClipBars(bars);
    const shell = createDialogShell(
        `💾 Export ABC — % ${clipLabel || "clip"}`,
        "Exports the open roll including unsaved edits."
    );
    const selectedSet = selectedNotes instanceof Set ? selectedNotes : new Set(selectedNotes || []);
    const selectedCount = selectedSet.size;
    const activeKey = normalizeKeyName(key || info.key || "C");
    const tempo = Number(bpm) || Number(bars?.[0]?.bpm) || 120;
    const safeBase = sanitizeFilenameBase(clipLabel || "clip", "clip");

    // Summary
    const summary = document.createElement("div");
    summary.className = "cabc-summary";
    summary.textContent = `Bars: ${info.bars} · Key: ${activeKey} · Tempo: ${tempo} BPM · Meter: ${info.meter} · Instrumental: ${info.insNotes} · Chords: ${info.chords} · Vocal: ${info.vocalNotes}`;
    shell.body.appendChild(summary);

    // Export options
    const abcSec = document.createElement("div");
    abcSec.className = "cabc-section";
    const abcTtl = document.createElement("div");
    abcTtl.className = "cabc-section-title";
    abcTtl.textContent = "ABC export options";
    const selOnlyLbl = document.createElement("label");
    selOnlyLbl.className = `cabc-check${selectedCount === 0 ? " disabled" : ""}`;
    const selOnlyChk = document.createElement("input");
    selOnlyChk.type = "checkbox";
    selOnlyChk.disabled = selectedCount === 0;
    const selOnlyTxt = document.createElement("span");
    selOnlyTxt.textContent = selectedCount > 0
        ? `Selected notes only (${selectedCount} selected) — keeps original bar positions and gaps; omits chords and unselected notes`
        : "Selected notes only (no notes selected)";
    selOnlyLbl.append(selOnlyChk, selOnlyTxt);
    const extRow = document.createElement("div");
    extRow.className = "cabc-row";
    const extLbl = document.createElement("span");
    extLbl.textContent = "Extension:";
    extLbl.style.color = "#cbd5e1";
    extLbl.style.fontSize = "11px";
    const extGroup = `cabc-export-ext-${Date.now()}`;
    const mkExt = (value, labelText, checked) => {
        const lbl = document.createElement("label");
        lbl.className = "cabc-check";
        const input = document.createElement("input");
        input.type = "radio"; input.name = extGroup; input.value = value; input.checked = checked;
        const span = document.createElement("span");
        span.textContent = labelText;
        lbl.append(input, span);
        extRow.appendChild(lbl);
        return input;
    };
    const abcRadio = mkExt("abc", ".abc (ABC notation file)", true);
    const txtRadio = mkExt("txt", ".txt (plain text file)", false);
    const nameEl = document.createElement("div");
    nameEl.className = "cabc-ext-name";
    const updateName = () => {
        nameEl.textContent = `${safeBase}.${abcRadio.checked ? "abc" : "txt"}`;
    };
    abcRadio.onchange = updateName;
    txtRadio.onchange = updateName;
    updateName();
    const btnRow = document.createElement("div");
    btnRow.className = "cabc-row";
    const copyAbcBtn = document.createElement("button");
    copyAbcBtn.type = "button"; copyAbcBtn.className = "ss2-btn"; copyAbcBtn.textContent = "📋 Copy ABC";
    copyAbcBtn.title = "Copy exported ABC notation to the clipboard";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button"; saveBtn.className = "ss2-btn"; saveBtn.textContent = "💾 Save .abc";
    saveBtn.title = "Download the exported ABC as a .abc or .txt file";
    const updateSaveLabel = () => {
        const ext = abcRadio.checked ? "abc" : "txt";
        saveBtn.textContent = `💾 Save .${ext}`;
    };
    abcRadio.addEventListener("change", updateSaveLabel);
    txtRadio.addEventListener("change", updateSaveLabel);
    updateSaveLabel();
    btnRow.append(copyAbcBtn, saveBtn);
    abcSec.append(abcTtl, selOnlyLbl, extRow, nameEl, btnRow);
    shell.body.appendChild(abcSec);

    // LLM prompt section
    const llmSec = document.createElement("div");
    llmSec.className = "cabc-section";
    const llmTtl = document.createElement("div");
    llmTtl.className = "cabc-section-title";
    llmTtl.textContent = "LLM prompt (optional musical direction)";
    const clipsForContext = Array.isArray(arrangementClips) ? arrangementClips.filter((c) => c && typeof c === "object") : [];
    const presetRow = document.createElement("div");
    presetRow.className = "cabc-row";
    const presetLbl = document.createElement("span");
    presetLbl.textContent = "Presets:";
    presetLbl.style.color = "#cbd5e1";
    presetLbl.style.fontSize = "11px";
    presetRow.appendChild(presetLbl);
    const dirTa = document.createElement("textarea");
    dirTa.className = "cabc-textarea cabc-direction";
    dirTa.spellcheck = false;
    dirTa.placeholder = "Optional request for an LLM, e.g. Keep the chords. Write a short guitar answer in the gaps between vocal phrases. Return only V: Ins.";
    dirTa.value = rememberedLlmDirection;
    dirTa.oninput = () => { rememberedLlmDirection = dirTa.value; };
    for (const preset of LLM_PROMPT_PRESETS) {
        const pb = document.createElement("button");
        pb.type = "button";
        pb.className = "ss2-btn tiny";
        pb.textContent = preset.label;
        pb.title = `Set musical direction: ${preset.text}`;
        pb.onclick = () => {
            dirTa.value = preset.text;
            rememberedLlmDirection = preset.text;
            setStatus(statusEl, "info", `Preset loaded: ${preset.label} — edit it or click Copy LLM Prompt.`);
            try { dirTa.focus(); } catch (_) {}
        };
        presetRow.appendChild(pb);
    }
    const ctxLbl = document.createElement("label");
    ctxLbl.className = `cabc-check${clipsForContext.length ? "" : " disabled"}`;
    const ctxChk = document.createElement("input");
    ctxChk.type = "checkbox";
    ctxChk.checked = clipsForContext.length ? rememberedIncludeArrangementContext : false;
    ctxChk.disabled = clipsForContext.length === 0;
    ctxChk.onchange = () => { rememberedIncludeArrangementContext = ctxChk.checked; };
    const ctxTxt = document.createElement("span");
    ctxTxt.textContent = clipsForContext.length
        ? `Include arrangement section map (${clipsForContext.length} clip${clipsForContext.length === 1 ? "" : "s"}) in LLM prompt`
        : "Include arrangement section map (no clip list available)";
    ctxLbl.append(ctxChk, ctxTxt);
    const llmRow = document.createElement("div");
    llmRow.className = "cabc-row";
    const copyPromptBtn = document.createElement("button");
    copyPromptBtn.type = "button"; copyPromptBtn.className = "ss2-btn"; copyPromptBtn.textContent = "📋 Copy LLM Prompt";
    copyPromptBtn.title = "Copy this clip's notation + key, tempo, meter, bar count and writing rules with the musical direction";
    llmRow.appendChild(copyPromptBtn);
    const llmNote = document.createElement("div");
    llmNote.className = "cabc-mono-note";
    llmNote.textContent = "The editor doesn't contact a model or queue a generation — it only copies the prompt to your clipboard.";
    llmSec.append(llmTtl, presetRow, dirTa, ctxLbl, llmRow, llmNote);
    shell.body.appendChild(llmSec);

    const statusEl = document.createElement("div");
    statusEl.className = "cabc-status";
    shell.body.appendChild(statusEl);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button"; closeBtn.className = "ss2-btn"; closeBtn.textContent = "Close";
    shell.footer.appendChild(closeBtn);

    const buildCurrentAbc = () => barsToAbc({
        bars,
        clipLabel,
        bpm: tempo,
        key: activeKey,
        selectedOnly: selOnlyChk.checked,
        selectedNotes: selectedSet,
    });

    copyAbcBtn.onclick = async () => {
        try {
            const abc = buildCurrentAbc();
            const ok = await copyTextToClipboard(abc);
            if (ok) {
                setStatus(statusEl, "ok", selOnlyChk.checked ? "✓ Copied selected-notes ABC to clipboard." : "✓ Copied ABC to clipboard.");
                if (typeof onStatus === "function") onStatus("ok", "📋 Copied ABC to clipboard.");
            } else {
                setStatus(statusEl, "error", "Could not copy ABC to clipboard.");
            }
        } catch (err) {
            setStatus(statusEl, "error", "✕ " + (err?.message || err));
        }
    };
    saveBtn.onclick = () => {
        try {
            const abc = buildCurrentAbc();
            const ext = abcRadio.checked ? "abc" : "txt";
            const filename = `${safeBase}.${ext}`;
            downloadTextFile(filename, abc);
            setStatus(statusEl, "ok", `✓ Saved ${filename}.`);
            if (typeof onStatus === "function") onStatus("ok", `💾 Saved ${filename}.`);
        } catch (err) {
            setStatus(statusEl, "error", "✕ " + (err?.message || err));
        }
    };
    copyPromptBtn.onclick = async () => {
        try {
            rememberedLlmDirection = dirTa.value || "";
            rememberedIncludeArrangementContext = ctxChk.checked;
            const prompt = buildLlmPrompt({
                bars,
                clipLabel,
                bpm: tempo,
                key: activeKey,
                direction: dirTa.value || "",
                includeContext: ctxChk.checked && clipsForContext.length > 0,
                arrangementClips: clipsForContext,
                currentClipId,
            });
            const ok = await copyTextToClipboard(prompt);
            if (ok) {
                setStatus(statusEl, "ok", "✓ Copied LLM prompt to clipboard.");
                if (typeof onStatus === "function") onStatus("ok", "📋 Copied LLM prompt to clipboard.");
            } else {
                setStatus(statusEl, "error", "Could not copy LLM prompt to clipboard.");
            }
        } catch (err) {
            setStatus(statusEl, "error", "✕ " + (err?.message || err));
        }
    };

    const onKey = (e) => {
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close();
        }
    };
    const close = () => {
        document.removeEventListener("keydown", onKey, true);
        shell.overlay.remove();
    };
    document.addEventListener("keydown", onKey, true);
    shell.overlay.onclick = (e) => { if (e.target === shell.overlay) close(); };
    closeBtn.onclick = close;
    setStatus(statusEl, "info", "Choose export options, then Copy ABC, Save, or Copy LLM Prompt.");
}
