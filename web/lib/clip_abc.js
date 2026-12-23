// Pure Piano Roll clip-level ABC helpers: export, LLM prompt formatting and
// import modes operating on clip bar arrays (no DOM / network dependencies).

export const CLIP_ABC_TRACKS = [
    { key: "ins", label: "Instrumental notes", color: "#38bdf8" },
    { key: "chords", label: "Chords", color: "#fbbf24" },
    { key: "vocal", label: "Vocal notes", color: "#f472b6" },
];

export const CLIP_ABC_IMPORT_MODES = [
    {
        value: "replace",
        label: "Replace selected tracks",
        description: "Replaces checked parts from the start bar through the incoming passage, including rests. Extends the roll if needed.",
    },
    {
        value: "merge",
        label: "Merge into gaps",
        description: "Adds events from the start bar. Skips duplicates and blocks overlapping notes in one voice or conflicting chords on the same beat.",
    },
    {
        value: "insert",
        label: "Insert at playhead",
        description: "Splits held notes at the cut and shifts later events on checked tracks only. The clip and incoming passage must share one meter.",
    },
    {
        value: "append",
        label: "Append to end",
        description: "Adds whole bars after the last bar. Unchecked tracks stay empty in the new bars.",
    },
    {
        value: "new",
        label: "Create new clip",
        description: "Opens an independent draft. Click Create Clip to place it after the source. Save any unsaved source edits before switching drafts.",
    },
];

const EPS = 1e-4;
const NATURAL_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const CANONICAL_MAJOR_BY_PC = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const CANONICAL_MINOR_BY_PC = ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"];
const SUPPORTED_DURATIONS = [48, 32, 24, 16, 12, 8, 6, 4, 3, 2, 1];
const CHORD_QUALITIES = new Set([
    "", "m", "dim", "aug", "7", "maj7", "m7", "dim7", "m7b5", "sus4", "sus2", "6", "m6", "7sus4", "m(maj7)",
]);

function makeKeyAcc(sharps = "", flats = "") {
    const acc = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
    for (const ch of sharps) acc[ch] = 1;
    for (const ch of flats) acc[ch] = -1;
    return acc;
}

const KEY_DEFS = {};
function addKey(name, tonic, minor, preferFlats, sharps = "", flats = "") {
    KEY_DEFS[name] = { tonic, minor, preferFlats, acc: makeKeyAcc(sharps, flats) };
}
addKey("C", 0, false, false);
addKey("G", 7, false, false, "F");
addKey("D", 2, false, false, "FC");
addKey("A", 9, false, false, "FCG");
addKey("E", 4, false, false, "FCGD");
addKey("B", 11, false, false, "FCGDA");
addKey("F#", 6, false, false, "FCGDAE");
addKey("C#", 1, false, false, "FCGDAEB");
addKey("F", 5, false, true, "", "B");
addKey("Bb", 10, false, true, "", "BE");
addKey("Eb", 3, false, true, "", "BEA");
addKey("Ab", 8, false, true, "", "BEAD");
addKey("Db", 1, false, true, "", "BEADG");
addKey("Gb", 6, false, true, "", "BEADGC");
addKey("Cb", 11, false, true, "", "BEADGCF");
addKey("Am", 9, true, false);
addKey("Em", 4, true, false, "F");
addKey("Bm", 11, true, false, "FC");
addKey("F#m", 6, true, false, "FCG");
addKey("C#m", 1, true, false, "FCGD");
addKey("G#m", 8, true, false, "FCGDA");
addKey("D#m", 3, true, false, "FCGDAE");
addKey("A#m", 10, true, false, "FCGDAEB");
addKey("Dm", 2, true, true, "", "B");
addKey("Gm", 7, true, true, "", "BE");
addKey("Cm", 0, true, true, "", "BEA");
addKey("Fm", 5, true, true, "", "BEAD");
addKey("Bbm", 10, true, true, "", "BEADG");
addKey("Ebm", 3, true, true, "", "BEADGC");
addKey("Abm", 8, true, true, "", "BEADGCF");

export function noteNameToPc(name) {
    const m = String(name || "").trim().match(/^([A-Ga-g])([#b]{0,2})$/);
    if (!m) return null;
    let pc = NATURAL_PC[m[1].toUpperCase()];
    for (const ch of m[2]) pc += ch === "#" ? 1 : -1;
    return ((pc % 12) + 12) % 12;
}

export function pcToNoteName(pc, preferFlats = false) {
    const p = ((Math.round(Number(pc) || 0) % 12) + 12) % 12;
    return (preferFlats ? FLAT_NAMES : SHARP_NAMES)[p];
}

export function normalizeKeyName(rawKey) {
    let k = String(rawKey ?? "").trim();
    if (!k) return "C";
    k = k.replace(/:/g, " ").trim();
    const parts = k.split(/\s+/);
    let rootPart = parts[0] || "";
    const modePart = String(parts[1] || "").toLowerCase();
    let isMinor = false;
    if (/major|maj$/i.test(rootPart)) {
        rootPart = rootPart.replace(/(major|maj)$/i, "");
        isMinor = false;
    } else if (/minor|min$/i.test(rootPart)) {
        rootPart = rootPart.replace(/(minor|min)$/i, "");
        isMinor = true;
    } else if (rootPart.length >= 2 && rootPart.endsWith("m")) {
        rootPart = rootPart.slice(0, -1);
        isMinor = true;
    } else {
        isMinor = modePart.startsWith("min") || modePart === "m";
    }
    if (!rootPart) return "C";
    const m = rootPart.match(/^([A-Ga-g])([#b]{0,2})$/);
    if (!m) return "C";
    const rootNorm = m[1].toUpperCase() + m[2];
    const candidate = `${rootNorm}${isMinor ? "m" : ""}`;
    if (KEY_DEFS[candidate]) return candidate;
    const pc = noteNameToPc(rootNorm);
    if (pc === null) return "C";
    return isMinor ? CANONICAL_MINOR_BY_PC[pc] : CANONICAL_MAJOR_BY_PC[pc];
}

export function getKeyInfo(key) {
    const name = normalizeKeyName(key);
    const def = KEY_DEFS[name] || KEY_DEFS.C;
    return { name, tonic: def.tonic, minor: def.minor, preferFlats: def.preferFlats, acc: { ...def.acc } };
}

export function semitoneDeltaBetweenKeys(srcKey, dstKey) {
    const src = getKeyInfo(srcKey);
    const dst = getKeyInfo(dstKey);
    let diff = (dst.tonic - src.tonic) % 12;
    if (diff < 0) diff += 12;
    if (diff > 6) diff -= 12;
    return diff;
}

export function parseChordSymbol(symbol) {
    let s = String(symbol ?? "").trim();
    if (!s) return null;
    let mainPart = s;
    let bassPc = null;
    const slash = s.indexOf("/");
    if (slash >= 0) {
        mainPart = s.slice(0, slash);
        bassPc = noteNameToPc(s.slice(slash + 1));
        if (bassPc === null) return null;
    }
    const m = mainPart.match(/^([A-Ga-g][#b]{0,2})(.*)$/);
    if (!m) return null;
    const rootPc = noteNameToPc(m[1]);
    if (rootPc === null) return null;
    const qual = m[2];
    if (CHORD_QUALITIES.has(qual)) return { rootPc, quality: qual, bassPc };
    const ql = qual.toLowerCase();
    if (ql === "maj" || ql === "major") return { rootPc, quality: "", bassPc };
    if (ql === "min" || ql === "minor" || qual === "-") return { rootPc, quality: "m", bassPc };
    if (ql.includes("maj9") || ql.includes("maj13")) return { rootPc, quality: "maj7", bassPc };
    if (ql.includes("m9") || ql.includes("m11") || ql.includes("m13")) return { rootPc, quality: "m7", bassPc };
    if (ql === "9" || ql === "11" || ql === "13") return { rootPc, quality: "7", bassPc };
    if (ql.includes("sus4")) return { rootPc, quality: "sus4", bassPc };
    if (ql.includes("sus2") || ql.includes("sus")) return { rootPc, quality: "sus2", bassPc };
    if (ql.includes("dim")) return { rootPc, quality: "dim", bassPc };
    if (ql.includes("aug") || ql.includes("+")) return { rootPc, quality: "aug", bassPc };
    return null;
}

export function spellChordSymbol(rootPc, quality, bassPc, key) {
    const info = getKeyInfo(key);
    const rootName = pcToNoteName(rootPc, info.preferFlats);
    const q = CHORD_QUALITIES.has(quality) ? quality : "";
    let res = `${rootName}${q}`;
    if (bassPc !== null && bassPc !== undefined) res += `/${pcToNoteName(bassPc, info.preferFlats)}`;
    return res;
}

export function transposeChordSymbol(symbol, semitones, targetKey) {
    const parsed = parseChordSymbol(symbol);
    if (!parsed) return String(symbol ?? "");
    const delta = Math.round(Number(semitones) || 0);
    const newRoot = ((parsed.rootPc + delta) % 12 + 12) % 12;
    const newBass = parsed.bassPc === null ? null : ((parsed.bassPc + delta) % 12 + 12) % 12;
    return spellChordSymbol(newRoot, parsed.quality, newBass, targetKey);
}

function round6(v) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : 0;
}

function clampMidi(m) {
    return Math.max(0, Math.min(127, Math.round(Number(m) || 60)));
}

function barLenQ(b) {
    const n = Number(b?.meter_num) > 0 ? Number(b.meter_num) : 4;
    const d = Number(b?.meter_den) > 0 ? Number(b.meter_den) : 4;
    return (n * 4) / d;
}

function noteProp(track) {
    return track === "vocal" ? "vocal_notes" : "ins_notes";
}

function cloneNote(n) {
    const out = {
        offset_q: round6(Number(n?.offset_q) || 0),
        dur_q: round6(Math.max(0, Number(n?.dur_q) || 0)),
        midi: clampMidi(n?.midi),
    };
    if (n?.tied_from_prev) out.tied_from_prev = true;
    if (n?.tied_to_next) out.tied_to_next = true;
    return out;
}

function normalizeBarShape(b, bpmFallback = 120) {
    const chords = Array.isArray(b?.chords)
        ? b.chords
            .map((c) => ({ offset_q: round6(Number(c?.offset_q) || 0), symbol: String(c?.symbol ?? "").trim() }))
            .filter((c) => c.symbol)
        : [];
    const vocal = Array.isArray(b?.vocal_notes) ? b.vocal_notes.map(cloneNote) : [];
    const ins = Array.isArray(b?.ins_notes) ? b.ins_notes.map(cloneNote) : [];
    return {
        meter_num: Number(b?.meter_num) > 0 ? Number(b.meter_num) : 4,
        meter_den: Number(b?.meter_den) > 0 ? Number(b.meter_den) : 4,
        key: normalizeKeyName(b?.key || "C"),
        bpm: Math.max(20, Math.min(360, Math.round(Number(b?.bpm) || Number(bpmFallback) || 120))),
        chords,
        vocal_notes: vocal,
        ins_notes: ins,
    };
}

function sortBarEvents(bar) {
    bar.chords.sort((a, b) => a.offset_q - b.offset_q);
    bar.vocal_notes.sort((a, b) => a.offset_q - b.offset_q || a.midi - b.midi);
    bar.ins_notes.sort((a, b) => a.offset_q - b.offset_q || a.midi - b.midi);
    return bar;
}

function cloneBars(bars, bpmFallback = 120) {
    return (Array.isArray(bars) ? bars : []).map((b) => normalizeBarShape(b, bpmFallback));
}

export function summarizeClipBars(bars) {
    let insNotes = 0;
    let vocalNotes = 0;
    let chords = 0;
    for (const b of (Array.isArray(bars) ? bars : [])) {
        insNotes += Array.isArray(b?.ins_notes) ? b.ins_notes.length : 0;
        vocalNotes += Array.isArray(b?.vocal_notes) ? b.vocal_notes.length : 0;
        chords += Array.isArray(b?.chords) ? b.chords.length : 0;
    }
    const first = Array.isArray(bars) && bars.length ? bars[0] : {};
    return {
        bars: Array.isArray(bars) ? bars.length : 0,
        insNotes,
        vocalNotes,
        chords,
        meter: `${Number(first?.meter_num) || 4}/${Number(first?.meter_den) || 4}`,
        key: normalizeKeyName(first?.key || "C"),
    };
}

// ---------- ABC export (clip bars -> ABC text) ----------

function isIntUnit(val) {
    return Math.abs(val - Math.round(val)) <= 1e-3;
}

function chooseUnitDenom(bars, selectedOnly, selectedSet) {
    for (const denom of [16, 32, 64, 128]) {
        const unitQ = 4 / denom;
        let ok = true;
        for (const bar of bars) {
            if (!isIntUnit(barLenQ(bar) / unitQ)) { ok = false; break; }
            for (const voice of ["vocal", "ins"]) {
                let notes = Array.isArray(bar[noteProp(voice)]) ? bar[noteProp(voice)] : [];
                if (selectedOnly) notes = notes.filter((n) => selectedSet.has(n));
                for (const n of notes) {
                    if (!isIntUnit((Number(n.offset_q) || 0) / unitQ) || !isIntUnit((Number(n.dur_q) || 0) / unitQ)) {
                        ok = false;
                        break;
                    }
                }
                if (!ok) break;
            }
            if (!ok) break;
            if (!selectedOnly) {
                for (const ch of (bar.chords || [])) {
                    if (!isIntUnit((Number(ch.offset_q) || 0) / unitQ)) { ok = false; break; }
                }
            }
            if (!ok) break;
        }
        if (ok) return denom;
    }
    return 128;
}

function decomposeDuration(units) {
    let rem = Math.max(0, Math.round(Number(units) || 0));
    const out = [];
    let guard = 0;
    while (rem > 0 && guard++ < 512) {
        let picked = false;
        for (const d of SUPPORTED_DURATIONS) {
            if (d <= rem) {
                out.push(d);
                rem -= d;
                picked = true;
                break;
            }
        }
        if (!picked) break;
    }
    return out;
}

function formatDurationToken(prefix, units, isRest, tieEnd) {
    const parts = decomposeDuration(units);
    if (!parts.length) return "";
    return parts.map((d, idx) => {
        const durStr = d === 1 ? "" : String(d);
        if (isRest) return `${prefix}${durStr}`;
        const isLast = idx === parts.length - 1;
        const tieStr = (!isLast || tieEnd) ? "-" : "";
        return `${prefix}${durStr}${tieStr}`;
    }).join("");
}

function spellMidiInBar(midi, key, barAcc, forceAccidentalIfNeeded = false) {
    const info = getKeyInfo(key);
    const m = Math.round(Number(midi) || 60);
    const pc = ((m % 12) + 12) % 12;
    const octave = Math.floor(m / 12) - 1;
    let chosenLetter = null;
    let chosenAcc = 0;
    for (const letter of ["C", "D", "E", "F", "G", "A", "B"]) {
        const keyOffset = barAcc[letter] || 0;
        if (((NATURAL_PC[letter] + keyOffset) % 12 + 12) % 12 === pc) {
            chosenLetter = letter;
            chosenAcc = keyOffset;
            break;
        }
    }
    if (!chosenLetter) {
        const name = pcToNoteName(pc, info.preferFlats);
        chosenLetter = name[0];
        chosenAcc = name.length > 1 ? (name[1] === "#" ? 1 : -1) : 0;
    }
    const natPc = NATURAL_PC[chosenLetter];
    let actualOctave = octave;
    if (natPc === 11 && pc === 0 && chosenAcc === 1) actualOctave -= 1;
    else if (natPc === 0 && pc === 11 && chosenAcc === -1) actualOctave += 1;
    let pitchStr;
    if (actualOctave <= 4) pitchStr = chosenLetter + ",".repeat(Math.max(0, 4 - actualOctave));
    else pitchStr = chosenLetter.toLowerCase() + "'".repeat(Math.max(0, actualOctave - 5));

    const currentState = barAcc[chosenLetter] || 0;
    let accPrefix = "";
    if (chosenAcc !== currentState || (forceAccidentalIfNeeded && chosenAcc !== 0 && currentState !== chosenAcc)) {
        const accMap = { 2: "^^", 1: "^", 0: "=", "-1": "_", "-2": "__" };
        accPrefix = accMap[chosenAcc] ?? "";
        barAcc[chosenLetter] = chosenAcc;
    }
    return `${accPrefix}${pitchStr}`;
}

function serializeBarVoice(bar, voice, unitDenom, allowTieOut, includeChords, selectedOnly, selectedSet) {
    const unitQ = 4 / unitDenom;
    const barUnits = Math.max(1, Math.round(barLenQ(bar) / unitQ));
    let notes = Array.isArray(bar[noteProp(voice === "Vocal" ? "vocal" : "ins")])
        ? bar[noteProp(voice === "Vocal" ? "vocal" : "ins")]
        : [];
    if (selectedOnly) notes = notes.filter((n) => selectedSet.has(n));
    const chords = (voice === "Vocal" && includeChords && !selectedOnly) ? (bar.chords || []) : [];
    if (!notes.length && !chords.length) return "Z";

    const chordAtUnit = new Map();
    for (const ch of chords) {
        let u = Math.round((Number(ch.offset_q) || 0) / unitQ);
        u = Math.max(0, Math.min(barUnits - 1, u));
        chordAtUnit.set(u, String(ch.symbol ?? "").replace(/"/g, ""));
    }

    const spans = [];
    for (const n of notes) {
        const sRaw = Math.round((Number(n.offset_q) || 0) / unitQ);
        const eRaw = Math.round(((Number(n.offset_q) || 0) + (Number(n.dur_q) || 0)) / unitQ);
        const sU = Math.max(0, Math.min(barUnits, sRaw));
        const eU = Math.max(sU, Math.min(barUnits, eRaw));
        if (eU > sU) {
            spans.push({
                s: sU,
                e: eU,
                midi: Number(n.midi),
                tiedFromPrev: Boolean(n.tied_from_prev),
                tiedToNext: Boolean(n.tied_to_next) && allowTieOut,
            });
        }
    }
    spans.sort((a, b) => a.s - b.s);
    const cleanSpans = [];
    let cursor = 0;
    for (const sp of spans) {
        let s = sp.s;
        const e = sp.e;
        if (s < cursor) s = cursor;
        if (e <= s) continue;
        cleanSpans.push({ ...sp, s, e });
        cursor = e;
    }

    const splitSet = new Set([0, barUnits]);
    for (const u of chordAtUnit.keys()) splitSet.add(u);
    for (const sp of cleanSpans) {
        splitSet.add(sp.s);
        splitSet.add(sp.e);
    }
    const sortedSplits = Array.from(splitSet).sort((a, b) => a - b);

    const barKey = normalizeKeyName(bar.key || "C");
    const barAcc = getKeyInfo(barKey).acc;
    const outParts = [];
    for (let i = 0; i < sortedSplits.length - 1; i++) {
        const segStart = sortedSplits[i];
        const segEnd = sortedSplits[i + 1];
        const segDur = segEnd - segStart;
        if (segDur <= 0) continue;
        if (chordAtUnit.has(segStart)) outParts.push(`"${chordAtUnit.get(segStart)}"`);
        let covering = null;
        for (const sp of cleanSpans) {
            if (sp.s <= segStart && segEnd <= sp.e) { covering = sp; break; }
        }
        if (!covering) {
            outParts.push(formatDurationToken("z", segDur, true, false));
        } else {
            const isContinuedInside = segEnd < covering.e;
            const tieEnd = isContinuedInside || covering.tiedToNext;
            const isFirstAttack = (segStart === covering.s) && !covering.tiedFromPrev;
            const pitchTok = spellMidiInBar(covering.midi, barKey, barAcc, !isFirstAttack);
            outParts.push(formatDurationToken(pitchTok, segDur, false, tieEnd));
        }
    }
    return outParts.join("") || "Z";
}

export function barsToAbc({
    bars,
    clipLabel = "Clip",
    bpm = null,
    key = "C",
    selectedOnly = false,
    selectedNotes = null,
}) {
    if (!Array.isArray(bars) || bars.length === 0) throw new Error("This clip has no bars to export.");
    const selectedSet = selectedNotes instanceof Set ? selectedNotes : new Set(selectedNotes || []);
    if (selectedOnly && selectedSet.size === 0) throw new Error("No notes are selected for Selected notes only export.");

    const firstBar = bars[0];
    const firstMeterNum = Number(firstBar?.meter_num) || 4;
    const firstMeterDen = Number(firstBar?.meter_den) || 4;
    const firstBpm = Math.max(20, Math.min(360, Math.round(Number(bpm) || Number(firstBar?.bpm) || 120)));
    const firstKey = normalizeKeyName(firstBar?.key || key || "C");
    const unitDenom = chooseUnitDenom(bars, selectedOnly, selectedSet);
    const title = String(clipLabel ?? "Clip").replace(/[\r\n]+/g, " ").trim() || "Clip";

    const lines = [
        "X:1",
        `T:${title}`,
        `M:${firstMeterNum}/${firstMeterDen}`,
        `L:1/${unitDenom}`,
        `Q:1/4=${firstBpm}`,
        'V: Vocal clef=treble name="Vocal Melody" snm="Vocal"',
        'V: Ins clef=treble name="Inst. Melody" snm="Inst."',
        `K:${firstKey}`,
    ];

    let prevMeterNum = firstMeterNum;
    let prevMeterDen = firstMeterDen;
    let prevKey = firstKey;
    let i = 0;
    while (i < bars.length) {
        const grpMeterNum = Number(bars[i]?.meter_num) || 4;
        const grpMeterDen = Number(bars[i]?.meter_den) || 4;
        const grpKey = normalizeKeyName(bars[i]?.key || prevKey || "C");
        const indices = [i];
        let j = i + 1;
        while (j < bars.length && indices.length < 4) {
            const nm = Number(bars[j]?.meter_num) || 4;
            const nd = Number(bars[j]?.meter_den) || 4;
            const nk = normalizeKeyName(bars[j]?.key || grpKey || "C");
            if (nm !== grpMeterNum || nd !== grpMeterDen || nk !== grpKey) break;
            indices.push(j);
            j += 1;
        }
        const meterChanged = grpMeterNum !== prevMeterNum || grpMeterDen !== prevMeterDen;
        const keyChanged = grpKey !== prevKey;
        const vocalBars = indices.map((idx) => serializeBarVoice(
            bars[idx], "Vocal", unitDenom, idx < bars.length - 1, !selectedOnly, selectedOnly, selectedSet
        ));
        const insBars = indices.map((idx) => serializeBarVoice(
            bars[idx], "Ins", unitDenom, idx < bars.length - 1, false, selectedOnly, selectedSet
        ));

        lines.push("V: Vocal");
        if (meterChanged) lines.push(`M:${grpMeterNum}/${grpMeterDen}`);
        if (keyChanged) lines.push(`K:${grpKey}`);
        if (vocalBars.every((s) => s === "Z")) lines.push(`Z${vocalBars.length === 1 ? "" : vocalBars.length}|`);
        else lines.push(`${vocalBars.join("|")}|`);

        lines.push("V: Ins");
        if (meterChanged) lines.push(`M:${grpMeterNum}/${grpMeterDen}`);
        if (keyChanged) lines.push(`K:${grpKey}`);
        if (insBars.every((s) => s === "Z")) lines.push(`Z${insBars.length === 1 ? "" : insBars.length}|`);
        else lines.push(`${insBars.join("|")}|`);

        prevMeterNum = grpMeterNum;
        prevMeterDen = grpMeterDen;
        prevKey = grpKey;
        i = j;
    }
    return `${lines.join("\n")}\n`;
}

export const LLM_PROMPT_PRESETS = [
    {
        key: "gap_answer",
        label: "💬 Answer in gaps",
        text: "Keep the chords. Write a short answer in the gaps between vocal phrases. Return only V: Ins.",
    },
    {
        key: "reharmonize",
        label: "🎼 Reharmonize",
        text: "Reharmonize the chords while keeping the rhythms and existing melodies intact. Return only the full clip ABC.",
    },
    {
        key: "vary_vocal",
        label: "🎤 Vary vocal",
        text: "Vary the vocal melody while keeping the chords and instrumental line intact. Return only the full clip ABC.",
    },
    {
        key: "double_inst",
        label: "🎸 Double inst.",
        text: "Double the instrumental line with a complementary harmony while keeping the chords and vocal melody intact. Return only the full clip ABC.",
    },
];

export function buildLlmPrompt({
    bars,
    clipLabel = "clip",
    bpm = null,
    key = "C",
    direction = "",
    selectedOnly = false,
    selectedNotes = null,
    includeContext = false,
    arrangementClips = null,
    currentClipId = null,
}) {
    const abc = barsToAbc({ bars, clipLabel, bpm, key, selectedOnly, selectedNotes });
    const firstBar = Array.isArray(bars) && bars.length ? bars[0] : null;
    const totalBars = Array.isArray(bars) ? bars.length : 0;
    const meter = `${Number(firstBar?.meter_num) || 4}/${Number(firstBar?.meter_den) || 4}`;
    const keyNorm = normalizeKeyName(firstBar?.key || key || "C");
    const tempo = Math.max(20, Math.min(360, Math.round(Number(bpm) || Number(firstBar?.bpm) || 120)));
    const dir = String(direction ?? "").trim();

    const lines = [
        "You are editing one Piano Roll clip in a SheetSage2-compatible ABC music editor.",
        "",
        "Clip metadata:",
        `- Clip label: % ${String(clipLabel || "clip").trim() || "clip"}`,
        `- Bars: ${totalBars}`,
        `- Meter: ${meter}`,
        `- Key: ${keyNorm}`,
        `- Tempo: ${tempo} BPM`,
        "- Voices: V: Ins = Instrumental notes (cyan), V: Vocal = Vocal notes (pink)",
    ];

    const clips = Array.isArray(arrangementClips) ? arrangementClips.filter((c) => c && typeof c === "object") : [];
    if (includeContext && clips.length) {
        const clipLabelText = (c) => `${c.isBlank ? "BLANK" : (String(c.label || "section").trim() || "section")} [${Math.max(0, Math.round(Number(c.barCount) || 0))} bars${c.id && currentClipId && c.id === currentClipId ? " · this clip" : ""}]`;
        const currentIdx = currentClipId ? clips.findIndex((c) => c.id === currentClipId) : -1;
        lines.push("");
        lines.push("Arrangement context:");
        lines.push(`- Section map (timeline order): ${clips.map(clipLabelText).join(" → ")}`);
        if (currentIdx >= 0) {
            const prev = clips[currentIdx - 1];
            const next = clips[currentIdx + 1];
            const prevTxt = prev ? (prev.isBlank ? "BLANK" : String(prev.label || "section")) : "(start)";
            const nextTxt = next ? (next.isBlank ? "BLANK" : String(next.label || "section")) : "(end)";
            lines.push(`- Current clip position: ${currentIdx + 1} / ${clips.length} · previous: ${prevTxt} · next: ${nextTxt}`);
        }
    }

    lines.push(
        "",
        "Writing rules:",
        "- Return only valid ABC notation for one tune and one section (no markdown fences or explanation).",
        "- Use complete bars, integer note lengths, rests written as z, and quoted chord symbols placed on only one voice per bar.",
        "- Use V: Ins for Instrumental notes and V: Vocal for Vocal notes; keep both voices the same bar length.",
        "- Do not use repeats, voltas, tuplets, grace notes, decorations, dynamics, lyrics lines (w:/W:), percussion directives, bracket note chords, or extra voices beyond Vocal and Ins.",
        "- Keep the same key, meter and tempo unless the musical direction asks otherwise.",
        "",
        "Musical direction:",
        dir || "(none — preserve the existing music and notation conventions.)",
        "",
        "ABC:",
        abc.trimEnd(),
        "",
    );
    return lines.join("\n");
}

// ---------- ABC import modes (clip bars + parsed incoming bars -> new bars) ----------

function computeBarsLayout(bars) {
    const starts = [];
    let acc = 0;
    for (const b of bars) {
        starts.push(acc);
        acc += barLenQ(b);
    }
    return { starts, totalQ: acc };
}

function ensureBarsCover(bars, needQ, bpmFallback, templateBar = null) {
    let total = computeBarsLayout(bars).totalQ;
    let guard = 0;
    while (total < needQ - EPS && guard++ < 512) {
        const tpl = bars.length ? bars[bars.length - 1] : (templateBar || { meter_num: 4, meter_den: 4, key: "C", bpm: bpmFallback });
        const nb = {
            meter_num: Number(tpl?.meter_num) > 0 ? Number(tpl.meter_num) : 4,
            meter_den: Number(tpl?.meter_den) > 0 ? Number(tpl.meter_den) : 4,
            key: normalizeKeyName(tpl?.key || "C"),
            bpm: Math.max(20, Math.min(360, Math.round(Number(bpmFallback) || Number(tpl?.bpm) || 120))),
            chords: [],
            vocal_notes: [],
            ins_notes: [],
        };
        bars.push(nb);
        total += barLenQ(nb);
    }
}

function extractEventsFromBars(bars) {
    const { starts } = computeBarsLayout(bars);
    const out = { ins: [], vocal: [], chords: [] };
    bars.forEach((b, bi) => {
        const bStart = starts[bi];
        for (const track of ["ins", "vocal"]) {
            for (const n of (b[noteProp(track)] || [])) {
                out[track].push({
                    track,
                    absStartQ: bStart + (Number(n.offset_q) || 0),
                    durQ: Math.max(0, Number(n.dur_q) || 0),
                    midi: Number(n.midi),
                    tiedFromPrev: Boolean(n.tied_from_prev),
                    tiedToNext: Boolean(n.tied_to_next),
                });
            }
        }
        for (const ch of (b.chords || [])) {
            out.chords.push({
                track: "chords",
                absStartQ: bStart + (Number(ch.offset_q) || 0),
                symbol: String(ch.symbol ?? ""),
            });
        }
    });
    return out;
}

function placeNoteEvent(bars, starts, ev) {
    let pos = Math.max(0, Number(ev.absStartQ) || 0);
    let remaining = Math.max(0, Number(ev.durQ) || 0);
    if (remaining <= EPS) return;
    let firstPart = true;
    let guard = 0;
    while (remaining > EPS && guard++ < 256) {
        let bi = 0;
        for (let i = 0; i < starts.length; i++) {
            if (pos + EPS >= starts[i]) bi = i;
            else break;
        }
        const bar = bars[bi];
        if (!bar) break;
        const bStart = starts[bi];
        const bLen = barLenQ(bar);
        let local = pos - bStart;
        if (local < 0) local = 0;
        if (local >= bLen - EPS) {
            pos = bStart + bLen;
            continue;
        }
        const take = Math.min(remaining, bLen - local);
        if (take <= EPS) break;
        const note = {
            offset_q: round6(local),
            dur_q: round6(take),
            midi: clampMidi(ev.midi),
        };
        if (!firstPart || ev.tiedFromPrev) note.tied_from_prev = true;
        if (remaining > take + EPS || ev.tiedToNext) note.tied_to_next = true;
        (ev.track === "vocal" ? bar.vocal_notes : bar.ins_notes).push(note);
        pos += take;
        remaining -= take;
        firstPart = false;
    }
}

function placeChordEvent(bars, starts, ev) {
    const symbol = String(ev.symbol ?? "").trim();
    if (!symbol) return;
    const pos = Math.max(0, Number(ev.absStartQ) || 0);
    let bi = 0;
    for (let i = 0; i < starts.length; i++) {
        if (pos + EPS >= starts[i]) bi = i;
        else break;
    }
    const bar = bars[bi];
    if (!bar) return;
    const bLen = barLenQ(bar);
    let local = pos - starts[bi];
    if (local < 0) local = 0;
    if (local > bLen - 1e-4) local = Math.max(0, bLen - 1e-4);
    bar.chords.push({ offset_q: round6(local), symbol });
}

function placeEventsIntoBars(bars, events) {
    const { starts } = computeBarsLayout(bars);
    for (const track of ["ins", "vocal"]) {
        const list = Array.isArray(events[track]) ? events[track].slice() : [];
        list.sort((a, b) => (a.absStartQ - b.absStartQ) || (Number(a.midi) - Number(b.midi)));
        for (const ev of list) placeNoteEvent(bars, starts, { ...ev, track });
    }
    const chords = Array.isArray(events.chords) ? events.chords.slice() : [];
    chords.sort((a, b) => a.absStartQ - b.absStartQ);
    for (const ev of chords) placeChordEvent(bars, starts, ev);
    bars.forEach(sortBarEvents);
}

function clearTracksInBars(bars, include) {
    for (const bar of bars) {
        if (include.ins) bar.ins_notes = [];
        if (include.vocal) bar.vocal_notes = [];
        if (include.chords) bar.chords = [];
    }
}

function prepareIncomingBars(incomingBars, { matchKey, targetKey, incomingKey, bpmFallback }) {
    const raw = Array.isArray(incomingBars) ? incomingBars : [];
    if (!raw.length) throw new Error("No bars were parsed from the ABC.");
    const src = raw.map((b) => normalizeBarShape(b, bpmFallback));
    const srcKey = normalizeKeyName(incomingKey || src[0].key || "C");
    const dstKey = normalizeKeyName(targetKey || "C");
    const delta = matchKey ? semitoneDeltaBetweenKeys(srcKey, dstKey) : 0;
    for (const bar of src) {
        if (matchKey) {
            for (const n of [...bar.vocal_notes, ...bar.ins_notes]) {
                n.midi = Math.max(36, Math.min(88, n.midi + delta));
            }
            for (const ch of bar.chords) {
                ch.symbol = transposeChordSymbol(ch.symbol, delta, dstKey);
            }
            bar.key = dstKey;
        }
        if (Number(bpmFallback) > 0) bar.bpm = Math.max(20, Math.min(360, Math.round(Number(bpmFallback))));
        sortBarEvents(bar);
    }
    return src;
}

function filterIncomingForTracks(incoming, include, bpmFallback) {
    return incoming.map((ib) => {
        const b = normalizeBarShape(ib, bpmFallback);
        if (Number(bpmFallback) > 0) b.bpm = Math.max(20, Math.min(360, Math.round(Number(bpmFallback))));
        if (!include.ins) b.ins_notes = [];
        if (!include.vocal) b.vocal_notes = [];
        if (!include.chords) b.chords = [];
        sortBarEvents(b);
        return b;
    });
}

function countEventsInBars(bars) {
    let ins = 0;
    let vocal = 0;
    let chords = 0;
    for (const b of bars) {
        ins += (b.ins_notes || []).length;
        vocal += (b.vocal_notes || []).length;
        chords += (b.chords || []).length;
    }
    return { ins, vocal, chords };
}

export function applyClipAbcImport({
    bars,
    incomingBars,
    mode = "replace",
    startBar = 1,
    playheadQ = 0,
    includeIns = true,
    includeChords = true,
    includeVocal = true,
    matchKey = false,
    targetKey = "C",
    incomingKey = null,
    bpm = null,
}) {
    const include = {
        ins: includeIns !== false,
        chords: includeChords !== false,
        vocal: includeVocal !== false,
    };
    if (!include.ins && !include.chords && !include.vocal) {
        throw new Error("Select at least one track (Instrumental notes, Chords, or Vocal notes).");
    }
    const bpmFallback = Number(bpm) > 0 ? Math.round(Number(bpm)) : null;
    const incoming = prepareIncomingBars(incomingBars, {
        matchKey: Boolean(matchKey),
        targetKey,
        incomingKey,
        bpmFallback,
    });
    const incomingLayout = computeBarsLayout(incoming);
    const incomingTotalQ = incomingLayout.totalQ;
    const incomingEvents = extractEventsFromBars(incoming);
    const modeNorm = String(mode || "replace").toLowerCase();

    if (modeNorm === "new") {
        const out = filterIncomingForTracks(incoming, include, bpmFallback);
        const counts = countEventsInBars(out);
        return {
            bars: out,
            isDraft: false,
            status: `Prepared independent draft from ${out.length} bar${out.length === 1 ? "" : "s"} (${counts.ins} instrumental, ${counts.chords} chords, ${counts.vocal} vocal) — click ＋ Create Clip to place it after the source.`,
            stats: { mode: "new", addedBars: out.length, ...counts },
        };
    }

    if (modeNorm === "append") {
        const out = cloneBars(bars, bpmFallback || 120);
        const filtered = filterIncomingForTracks(incoming, include, bpmFallback);
        for (const b of filtered) out.push(normalizeBarShape(b, bpmFallback));
        const counts = countEventsInBars(filtered);
        return {
            bars: out,
            isDraft: false,
            status: `Appended ${filtered.length} bar${filtered.length === 1 ? "" : "s"} to the end (${counts.ins} instrumental, ${counts.chords} chords, ${counts.vocal} vocal).`,
            stats: { mode: "append", addedBars: filtered.length, ...counts },
        };
    }

    const out = cloneBars(bars, bpmFallback || 120);
    const templateIncoming = incoming[0] || null;

    if (modeNorm === "insert") {
        const incMeter = { num: Number(incoming[0]?.meter_num) || 4, den: Number(incoming[0]?.meter_den) || 4 };
        for (const ib of incoming) {
            if ((Number(ib.meter_num) || 4) !== incMeter.num || (Number(ib.meter_den) || 4) !== incMeter.den) {
                throw new Error("Insert at playhead requires the incoming passage to use one meter.");
            }
        }
        for (const b of out) {
            if ((Number(b.meter_num) || 4) !== incMeter.num || (Number(b.meter_den) || 4) !== incMeter.den) {
                throw new Error("Insert at playhead requires the clip and incoming passage to share one meter.");
            }
        }
        if (!out.length) {
            out.push({
                meter_num: incMeter.num,
                meter_den: incMeter.den,
                key: normalizeKeyName(templateIncoming?.key || targetKey || "C"),
                bpm: bpmFallback || 120,
                chords: [],
                vocal_notes: [],
                ins_notes: [],
            });
        }
        const beforeLayout = computeBarsLayout(out);
        const totalQBefore = beforeLayout.totalQ;
        const cutQ = Math.max(0, Math.min(totalQBefore, Number(playheadQ) || 0));
        ensureBarsCover(out, totalQBefore + incomingTotalQ, bpmFallback, templateIncoming);
        const existing = extractEventsFromBars(out);
        const nextEvents = { ins: [], vocal: [], chords: [] };
        for (const track of ["ins", "vocal"]) {
            if (!include[track]) continue;
            for (const ev of existing[track]) {
                const s = ev.absStartQ;
                const e = s + ev.durQ;
                if (e <= cutQ + EPS) {
                    nextEvents[track].push(ev);
                } else if (s >= cutQ - EPS) {
                    nextEvents[track].push({ ...ev, absStartQ: s + incomingTotalQ });
                } else {
                    const prefixDur = cutQ - s;
                    if (prefixDur > EPS) {
                        nextEvents[track].push({ ...ev, durQ: prefixDur, tiedToNext: false });
                    }
                    const suffixDur = e - cutQ;
                    if (suffixDur > EPS) {
                        nextEvents[track].push({
                            ...ev,
                            absStartQ: cutQ + incomingTotalQ,
                            durQ: suffixDur,
                            tiedFromPrev: false,
                        });
                    }
                }
            }
            for (const ev of incomingEvents[track]) {
                nextEvents[track].push({ ...ev, absStartQ: cutQ + ev.absStartQ });
            }
        }
        if (include.chords) {
            for (const ev of existing.chords) {
                if (ev.absStartQ < cutQ - EPS) nextEvents.chords.push(ev);
                else nextEvents.chords.push({ ...ev, absStartQ: ev.absStartQ + incomingTotalQ });
            }
            for (const ev of incomingEvents.chords) {
                nextEvents.chords.push({ ...ev, absStartQ: cutQ + ev.absStartQ });
            }
        }
        clearTracksInBars(out, include);
        placeEventsIntoBars(out, nextEvents);
        const counts = countEventsInBars(out);
        return {
            bars: out,
            isDraft: false,
            status: `Inserted ${incomingTotalQ} quarter-note span at the playhead; shifted later events on checked tracks. Now ${out.length} bars (${counts.ins} instrumental, ${counts.chords} chords, ${counts.vocal} vocal).`,
            stats: { mode: "insert", cutQ, insertedQ: incomingTotalQ, bars: out.length, ...counts },
        };
    }

    // replace / merge need a valid start bar
    if (!out.length) {
        out.push({
            meter_num: Number(templateIncoming?.meter_num) || 4,
            meter_den: Number(templateIncoming?.meter_den) || 4,
            key: normalizeKeyName(templateIncoming?.key || targetKey || "C"),
            bpm: bpmFallback || 120,
            chords: [],
            vocal_notes: [],
            ins_notes: [],
        });
    }
    const startIdx = Math.max(0, Math.min(out.length - 1, Math.floor(Number(startBar) || 1) - 1));
    const startQ = computeBarsLayout(out).starts[startIdx] || 0;

    if (modeNorm === "merge") {
        ensureBarsCover(out, startQ + incomingTotalQ, bpmFallback, templateIncoming);
        const existing = extractEventsFromBars(out);
        const stats = { mode: "merge", addedNotes: 0, addedChords: 0, duplicates: 0, overlaps: 0, conflicts: 0 };
        for (const track of ["ins", "vocal"]) {
            if (!include[track]) continue;
            const accepted = existing[track].slice();
            let added = 0;
            const incomingTrack = incomingEvents[track].slice().sort((a, b) => a.absStartQ - b.absStartQ || a.midi - b.midi);
            for (const ev of incomingTrack) {
                const candStart = startQ + ev.absStartQ;
                const candEnd = candStart + ev.durQ;
                const duplicate = accepted.some((ex) => ex.midi === ev.midi && Math.abs(ex.absStartQ - candStart) <= EPS);
                if (duplicate) { stats.duplicates++; continue; }
                const overlap = accepted.some((ex) => ex.absStartQ < candEnd - EPS && ex.absStartQ + ex.durQ > candStart + EPS);
                if (overlap) { stats.overlaps++; continue; }
                accepted.push({ ...ev, absStartQ: candStart });
                added++;
                stats.addedNotes++;
            }
            if (added > 0) {
                clearTracksInBars(out, { ins: track === "ins", vocal: track === "vocal", chords: false });
                placeEventsIntoBars(out, { [track]: accepted });
            }
        }
        if (include.chords) {
            const accepted = existing.chords.slice();
            let added = 0;
            const incomingChords = incomingEvents.chords.slice().sort((a, b) => a.absStartQ - b.absStartQ);
            for (const ev of incomingChords) {
                const candStart = startQ + ev.absStartQ;
                const sameSlot = accepted.filter((ex) => Math.abs(ex.absStartQ - candStart) <= EPS);
                if (sameSlot.length) {
                    if (sameSlot.some((ex) => ex.symbol === ev.symbol)) stats.duplicates++;
                    else stats.conflicts++;
                    continue;
                }
                accepted.push({ ...ev, absStartQ: candStart });
                added++;
                stats.addedChords++;
            }
            if (added > 0) {
                clearTracksInBars(out, { ins: false, vocal: false, chords: true });
                placeEventsIntoBars(out, { chords: accepted });
            }
        }
        const counts = countEventsInBars(out);
        return {
            bars: out,
            isDraft: false,
            status: `Merged into gaps from Bar ${startIdx + 1}: added ${stats.addedNotes} note${stats.addedNotes === 1 ? "" : "s"} + ${stats.addedChords} chord${stats.addedChords === 1 ? "" : "s"} (skipped ${stats.duplicates} duplicate${stats.duplicates === 1 ? "" : "s"}, ${stats.overlaps} overlap${stats.overlaps === 1 ? "" : "s"}, ${stats.conflicts} chord conflict${stats.conflicts === 1 ? "" : "s"}).`,
            stats: { ...stats, bars: out.length, ...counts },
        };
    }

    // Replace selected tracks
    ensureBarsCover(out, startQ + incomingTotalQ, bpmFallback, templateIncoming);
    const regionStart = startQ;
    const regionEnd = startQ + incomingTotalQ;
    const existing = extractEventsFromBars(out);
    const nextEvents = { ins: [], vocal: [], chords: [] };
    for (const track of ["ins", "vocal"]) {
        if (!include[track]) continue;
        for (const ev of existing[track]) {
            const s = ev.absStartQ;
            const e = s + ev.durQ;
            if (e <= regionStart + EPS || s >= regionEnd - EPS) {
                nextEvents[track].push(ev);
                continue;
            }
            if (s < regionStart - EPS) {
                const prefixDur = regionStart - s;
                if (prefixDur > EPS) nextEvents[track].push({ ...ev, durQ: prefixDur, tiedToNext: false });
            }
            if (e > regionEnd + EPS) {
                const suffixDur = e - regionEnd;
                if (suffixDur > EPS) nextEvents[track].push({
                    ...ev,
                    absStartQ: regionEnd,
                    durQ: suffixDur,
                    tiedFromPrev: false,
                });
            }
        }
        for (const ev of incomingEvents[track]) {
            nextEvents[track].push({ ...ev, absStartQ: regionStart + ev.absStartQ });
        }
    }
    if (include.chords) {
        for (const ev of existing.chords) {
            if (ev.absStartQ < regionStart - EPS || ev.absStartQ >= regionEnd - EPS) nextEvents.chords.push(ev);
        }
        for (const ev of incomingEvents.chords) {
            nextEvents.chords.push({ ...ev, absStartQ: regionStart + ev.absStartQ });
        }
    }
    clearTracksInBars(out, include);
    placeEventsIntoBars(out, nextEvents);
    const counts = countEventsInBars(out);
    return {
        bars: out,
        isDraft: false,
        status: `Replaced selected tracks from Bar ${startIdx + 1} through Bar ${Math.max(startIdx + incoming.length, startIdx + 1)}. Now ${out.length} bars (${counts.ins} instrumental, ${counts.chords} chords, ${counts.vocal} vocal).`,
        stats: { mode: "replace", startBar: startIdx + 1, regionStartQ: regionStart, regionEndQ: regionEnd, bars: out.length, ...counts },
    };
}

// ---------- Chord editing / Cross Clip chord policies / chord progression clipboard ----------

export function normalizeChordEvents(chords) {
    return (Array.isArray(chords) ? chords : [])
        .map((c) => ({
            offset_q: round6(Math.max(0, Number(c?.offset_q) || 0)),
            symbol: String(c?.symbol ?? "").trim(),
        }))
        .filter((c) => c.symbol)
        .sort((a, b) => a.offset_q - b.offset_q);
}

/** Apply source chords to a target bar. policy: replace | fill | merge */
export function applyChordPolicyToTargetBar(targetBar, sourceChords, policy = "replace") {
    if (!targetBar) return targetBar;
    const src = normalizeChordEvents(sourceChords);
    const existing = normalizeChordEvents(targetBar.chords);
    const p = String(policy || "replace").trim().toLowerCase();
    if (p === "fill") {
        targetBar.chords = existing.length ? existing : src;
        return targetBar;
    }
    if (p === "merge") {
        for (const ch of src) {
            if (!existing.some((ex) => Math.abs(ex.offset_q - ch.offset_q) <= EPS)) {
                existing.push({ ...ch });
            }
        }
        existing.sort((a, b) => a.offset_q - b.offset_q);
        targetBar.chords = existing;
        return targetBar;
    }
    targetBar.chords = src;
    return targetBar;
}

export function addOrReplaceChordAtOffset(bar, offsetQ, symbol) {
    if (!bar) return [];
    const sym = String(symbol ?? "").trim();
    const off = round6(Math.max(0, Number(offsetQ) || 0));
    const chords = normalizeChordEvents(bar.chords);
    if (!sym) return chords;
    const idx = chords.findIndex((c) => Math.abs(c.offset_q - off) <= EPS);
    if (idx >= 0) chords[idx] = { offset_q: off, symbol: sym };
    else chords.push({ offset_q: off, symbol: sym });
    chords.sort((a, b) => a.offset_q - b.offset_q);
    bar.chords = chords;
    return chords;
}

export function removeChordAtOffset(bar, offsetQ) {
    if (!bar) return [];
    const off = round6(Math.max(0, Number(offsetQ) || 0));
    const chords = normalizeChordEvents(bar.chords);
    const next = chords.filter((c) => Math.abs(c.offset_q - off) > EPS);
    bar.chords = next;
    return next;
}

export function moveChordInBar(bar, fromOffsetQ, toOffsetQ) {
    if (!bar) return { moved: false, reason: "Bar missing." };
    const chords = normalizeChordEvents(bar.chords);
    const from = round6(Math.max(0, Number(fromOffsetQ) || 0));
    const to = round6(Math.max(0, Number(toOffsetQ) || 0));
    const idx = chords.findIndex((c) => Math.abs(c.offset_q - from) <= EPS);
    if (idx < 0) return { moved: false, reason: "Chord not found." };
    if (Math.abs(from - to) <= EPS) return { moved: false, reason: "Unchanged." };
    if (chords.some((c, i) => i !== idx && Math.abs(c.offset_q - to) <= EPS)) {
        return { moved: false, reason: "Another chord already exists at that beat." };
    }
    const moved = { ...chords[idx], offset_q: to };
    chords[idx] = moved;
    chords.sort((a, b) => a.offset_q - b.offset_q);
    bar.chords = chords;
    return { moved: true, chord: moved };
}

export function extractChordProgression(bars) {
    const src = Array.isArray(bars) ? bars : [];
    let first = -1;
    let last = -1;
    src.forEach((b, idx) => {
        if (Array.isArray(b?.chords) && b.chords.length) {
            if (first < 0) first = idx;
            last = idx;
        }
    });
    if (first < 0) return null;
    const slice = src.slice(first, last + 1).map((b) => normalizeChordEvents(b.chords));
    return {
        barCount: slice.length,
        chordCount: slice.reduce((n, list) => n + list.length, 0),
        bars: slice,
    };
}

/** Replaces destination chord bars starting at startBarIndex (0-based), extending bars when needed. */
export function pasteChordProgressionIntoBars(bars, progression, startBarIndex, bpmFallback = 120) {
    const targetBars = Array.isArray(bars) ? bars : [];
    const progBars = Array.isArray(progression?.bars) ? progression.bars : [];
    if (!progBars.length) throw new Error("Chord progression is empty.");
    if (!targetBars.length) throw new Error("No bars to paste chords into.");
    const startIdx = Math.max(0, Math.min(targetBars.length - 1, Math.floor(Number(startBarIndex) || 0)));
    let extended = false;
    let chordCount = 0;
    for (let i = 0; i < progBars.length; i++) {
        const idx = startIdx + i;
        while (targetBars.length <= idx) {
            const tpl = targetBars[targetBars.length - 1] || { meter_num: 4, meter_den: 4, key: "C", bpm: bpmFallback || 120 };
            targetBars.push({
                meter_num: Number(tpl.meter_num) > 0 ? Number(tpl.meter_num) : 4,
                meter_den: Number(tpl.meter_den) > 0 ? Number(tpl.meter_den) : 4,
                key: normalizeKeyName(tpl.key || "C"),
                bpm: Number(bpmFallback) || Number(tpl.bpm) || 120,
                chords: [],
                vocal_notes: [],
                ins_notes: [],
            });
            extended = true;
        }
        const chords = normalizeChordEvents(progBars[i]);
        targetBars[idx].chords = chords;
        chordCount += chords.length;
    }
    return { bars: targetBars, startBarIndex: startIdx, barCount: progBars.length, chordCount, extended };
}

export function listWholeAbcSources({ payload = {}, mainSourceAbc = "" } = {}) {
    return [
        {
            key: "output",
            label: "Main DAW output ABC",
            text: String(payload?.output_abc || "").trim(),
            suffix: "",
        },
        {
            key: "instrumental",
            label: "Instrumental Only ABC (stem)",
            text: String(payload?.instrumental_abc || "").trim(),
            suffix: "_instrumental",
        },
        {
            key: "chords",
            label: "Chords Only ABC (stem)",
            text: String(payload?.chords_abc || "").trim(),
            suffix: "_chords",
        },
        {
            key: "vocal",
            label: "Vocal Only ABC (stem)",
            text: String(payload?.vocal_abc || "").trim(),
            suffix: "_vocal",
        },
        {
            key: "source_main",
            label: "Loaded Main source ABC (input/manual)",
            text: String(mainSourceAbc || "").trim(),
            suffix: "_source_main",
        },
    ];
}
