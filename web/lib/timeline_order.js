// Pure timeline ordering / shuffling / lyric-section helpers used by the DAW Clip actions bar.

export function normalizeSectionName(raw) {
    return String(raw ?? "").trim().toLowerCase();
}

export function shuffledDifferent(items, keyFn = (x) => x) {
    if (!Array.isArray(items) || items.length < 2) return Array.isArray(items) ? items.slice() : [];
    const sourceKeys = items.map((it) => keyFn(it));
    for (let attempt = 0; attempt < 20; attempt++) {
        const out = items.slice();
        for (let i = out.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [out[i], out[j]] = [out[j], out[i]];
        }
        if (out.some((it, idx) => keyFn(it) !== sourceKeys[idx])) return out;
    }
    return [...items.slice(1), items[0]];
}

export function categorizeSectionLabel(label) {
    const s = normalizeSectionName(label);
    if (s.includes("intro")) return "intro";
    if (s.includes("outro")) return "outro";
    if (s.includes("post") && (s.includes("chorus") || s.includes("hook"))) return "post";
    if (s.includes("pre") && (s.includes("chorus") || s.includes("hook"))) return "pre";
    if (s.includes("chorus") || s.includes("hook")) return "chorus";
    if (s.includes("verse")) return "verse";
    if (s.includes("bridge")) return "bridge";
    return "other";
}

function buildTemplateMiddle(items, getLabel) {
    const buckets = {
        verse: [],
        pre: [],
        chorus: [],
        post: [],
        bridge: [],
        other: [],
    };
    for (const item of items) {
        const cat = categorizeSectionLabel(getLabel(item));
        if (buckets[cat]) buckets[cat].push(item);
        else buckets.other.push(item);
    }

    const out = [];
    const coreRemaining = () => buckets.verse.length + buckets.pre.length + buckets.chorus.length + buckets.post.length;
    let guard = items.length * 4 + 24;
    while (coreRemaining() > 0 && guard-- > 0) {
        const before = coreRemaining();
        if (buckets.verse.length) out.push(buckets.verse.shift());
        if (buckets.pre.length) out.push(buckets.pre.shift());
        if (buckets.chorus.length) {
            out.push(buckets.chorus.shift());
            if (buckets.post.length) out.push(buckets.post.shift());
        } else if (buckets.post.length) {
            out.push(buckets.post.shift());
        }
        // Place a bridge before the final remaining chorus after verses/pre-choruses are exhausted.
        if (buckets.bridge.length && buckets.verse.length === 0 && buckets.pre.length === 0 && buckets.chorus.length > 0) {
            out.push(buckets.bridge.shift());
        }
        if (coreRemaining() === before) break;
    }
    for (const key of ["verse", "pre", "chorus", "post", "bridge", "other"]) {
        while (buckets[key].length) out.push(buckets[key].shift());
    }
    return out;
}

export function orderItemsIntroToOutro(items, getLabel = (x) => x) {
    const intros = [];
    const outros = [];
    const middle = [];
    for (const item of items) {
        const cat = categorizeSectionLabel(getLabel(item));
        if (cat === "intro") intros.push(item);
        else if (cat === "outro") outros.push(item);
        else middle.push(item);
    }
    return [...intros, ...buildTemplateMiddle(middle, getLabel), ...outros];
}

export function orderLabelsIntroToOutro(labels) {
    const src = Array.isArray(labels) ? labels.map((l) => String(l ?? "section")) : [];
    const out = orderItemsIntroToOutro(src, (x) => x);
    if (out.length === 0) return out;
    if (out.length === 1) return ["intro"];
    out[0] = "intro";
    out[out.length - 1] = "outro";
    return out;
}

export function sortLabelsByMainOrder(labels, mainLabels) {
    const rank = new Map();
    (Array.isArray(mainLabels) ? mainLabels : []).forEach((lbl, idx) => {
        const key = normalizeSectionName(lbl);
        if (!rank.has(key)) rank.set(key, idx);
    });
    const decorated = (Array.isArray(labels) ? labels : []).map((label, idx) => {
        const key = normalizeSectionName(label);
        return {
            label,
            idx,
            rank: rank.has(key) ? rank.get(key) : Number.POSITIVE_INFINITY,
        };
    });
    decorated.sort((a, b) => {
        if (a.rank !== b.rank) {
            if (a.rank === Number.POSITIVE_INFINITY) return 1;
            if (b.rank === Number.POSITIVE_INFINITY) return -1;
            return a.rank - b.rank;
        }
        return a.idx - b.idx;
    });
    return decorated.map((x) => x.label);
}

export function sortClipsByMainOrder(clips, mainSections) {
    const rank = new Map();
    (Array.isArray(mainSections) ? mainSections : []).forEach((sec, idx) => {
        const key = normalizeSectionName(sec?.label);
        if (!rank.has(key)) rank.set(key, idx);
    });
    const decorated = (Array.isArray(clips) ? clips : []).map((clip, idx) => {
        let clipRank = null;
        if (clip && Array.isArray(clip.segments)) {
            const mainIdxs = clip.segments
                .filter((seg) => seg && seg.source === "main")
                .map((seg) => Number(seg.section_idx))
                .filter((n) => Number.isFinite(n));
            if (mainIdxs.length) clipRank = Math.min(...mainIdxs);
        }
        if (clipRank === null) {
            const key = normalizeSectionName(clip?.label);
            if (rank.has(key)) clipRank = rank.get(key);
        }
        return {
            clip,
            idx,
            rank: clipRank === null ? Number.POSITIVE_INFINITY : clipRank,
        };
    });
    decorated.sort((a, b) => {
        if (a.rank !== b.rank) {
            if (a.rank === Number.POSITIVE_INFINITY) return 1;
            if (b.rank === Number.POSITIVE_INFINITY) return -1;
            return a.rank - b.rank;
        }
        return a.idx - b.idx;
    });
    return decorated.map((x) => x.clip);
}

export function sortClipsByBars(clips, getBars, descending = true) {
    const decorated = (Array.isArray(clips) ? clips : []).map((clip, idx) => ({
        clip,
        idx,
        bars: Math.max(0, Number(getBars(clip)) || 0),
    }));
    decorated.sort((a, b) => {
        if (a.bars !== b.bars) {
            return descending ? (b.bars - a.bars) : (a.bars - b.bars);
        }
        return a.idx - b.idx;
    });
    return decorated.map((x) => x.clip);
}

export function shuffleVoiceOrChordEvents(barsList, kind) {
    const field = kind === "ins" ? "ins_notes" : (kind === "vocal" ? "vocal_notes" : "chords");
    const locations = [];
    (Array.isArray(barsList) ? barsList : []).forEach((bars, listIdx) => {
        if (!Array.isArray(bars)) return;
        bars.forEach((bar, bIdx) => {
            const list = kind === "chords" ? bar?.chords : bar?.[field];
            if (!Array.isArray(list)) return;
            list.forEach((ev, nIdx) => {
                if (ev && typeof ev === "object") locations.push({ listIdx, bIdx, nIdx });
            });
        });
    });
    if (locations.length < 2) {
        return { ok: false, count: locations.length, changed: false };
    }
    const getEvent = (loc) => {
        const bar = barsList[loc.listIdx][loc.bIdx];
        const list = kind === "chords" ? bar.chords : bar[field];
        return list[loc.nIdx];
    };
    const values = locations.map((loc) => (kind === "chords" ? getEvent(loc).symbol : getEvent(loc).midi));
    const shuffled = shuffledDifferent(values, (x) => String(x));
    if (shuffled.every((v, i) => v === values[i])) {
        return { ok: true, count: locations.length, changed: false };
    }
    locations.forEach((loc, i) => {
        const ev = getEvent(loc);
        if (kind === "chords") ev.symbol = String(shuffled[i]);
        else ev.midi = Number(shuffled[i]);
    });
    return { ok: true, count: locations.length, changed: true };
}

export const RANDOM_SECTION_LABELS = [
    "intro", "verse", "pre-chorus", "chorus", "post-chorus",
    "bridge", "interlude", "solo", "outro", "instrumental",
];

const RANDOM_KEYS = [
    "C", "G", "D", "A", "E", "B", "F#", "C#", "F", "Bb", "Eb", "Ab", "Db",
    "Am", "Em", "Bm", "F#m", "C#m", "Dm", "Gm", "Cm", "Fm", "Bbm",
];

const RANDOM_METERS = [
    [4, 4], [3, 4], [2, 4], [5, 4], [6, 8], [7, 8], [9, 8], [12, 8], [3, 8],
];

const RANDOM_CHORD_ROOTS = [
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];

const RANDOM_CHORD_QUALITIES = [
    "", "m", "7", "maj7", "m7", "dim", "aug", "sus4", "sus2", "6", "m6", "dim7", "m7b5",
];

export function randomInt(min, max) {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return lo + Math.floor(Math.random() * Math.max(1, hi - lo + 1));
}

export function randomChoice(list) {
    if (!Array.isArray(list) || !list.length) return null;
    return list[Math.floor(Math.random() * list.length)];
}

export function randomChordSymbol() {
    return `${randomChoice(RANDOM_CHORD_ROOTS)}${randomChoice(RANDOM_CHORD_QUALITIES)}`;
}

export function randomSectionTitle(avoidLabel = null) {
    const avoid = normalizeSectionName(avoidLabel);
    const pool = RANDOM_SECTION_LABELS.filter((lbl) => lbl !== avoid);
    return randomChoice(pool.length ? pool : RANDOM_SECTION_LABELS);
}

export function randomBarMeta(wild = false, base = {}) {
    if (!wild) {
        return {
            meter_num: Number(base.meter_num) || 4,
            meter_den: Number(base.meter_den) || 4,
            key: String(base.key || "C"),
            bpm: Number(base.bpm) || 120,
        };
    }
    const meter = randomChoice(RANDOM_METERS);
    return {
        meter_num: meter[0],
        meter_den: meter[1],
        key: randomChoice(RANDOM_KEYS),
        bpm: randomInt(60, 200),
    };
}

export function barLengthQuarters(bar) {
    const num = Math.max(1, Number(bar?.meter_num) || 4);
    const den = Math.max(1, Number(bar?.meter_den) || 4);
    return (num * 4) / den;
}

export function randomizeBarMetadata(bar, wild = false, base = {}) {
    if (!bar) return bar;
    if (!wild) return bar;
    const meta = randomBarMeta(true, base);
    bar.meter_num = meta.meter_num;
    bar.meter_den = meta.meter_den;
    bar.key = meta.key;
    bar.bpm = meta.bpm;
    return bar;
}

export function randomizeAllBarMetadata(bars, wild = false, base = {}) {
    if (!wild) return bars;
    for (const bar of (Array.isArray(bars) ? bars : [])) {
        randomizeBarMetadata(bar, true, base);
    }
    return bars;
}

export function generateRandomNotes(bar, kind = "ins", wild = false) {
    const barLenQ = Math.max(0.25, barLengthQuarters(bar));
    const totalUnits = Math.max(1, Math.round(barLenQ * 4)); // 16th-note grid
    const maxCount = kind === "ins" ? (wild ? 8 : 5) : (wild ? 6 : 4);
    const count = randomInt(1, maxCount);
    const minMidi = kind === "ins" ? 36 : 48;
    const maxMidi = kind === "ins" ? 96 : 84;
    const maxDurUnits = Math.min(totalUnits, wild ? 8 : 4);
    const notes = [];
    for (let i = 0; i < count; i++) {
        const durUnits = randomInt(1, maxDurUnits);
        const maxStart = Math.max(0, totalUnits - durUnits);
        const startUnits = randomInt(0, maxStart);
        notes.push({
            offset_q: Math.round((startUnits / 4) * 1e6) / 1e6,
            dur_q: Math.round((durUnits / 4) * 1e6) / 1e6,
            midi: randomInt(minMidi, maxMidi),
        });
    }
    notes.sort((a, b) => a.offset_q - b.offset_q);
    return notes;
}

export function generateRandomChords(bar, wild = false) {
    const barLenQ = Math.max(0.25, barLengthQuarters(bar));
    const totalUnits = Math.max(1, Math.round(barLenQ * 4));
    const count = wild ? randomInt(0, 3) : 1;
    const usedOffsets = new Set();
    const chords = [];
    for (let i = 0; i < count; i++) {
        const offUnits = wild ? randomInt(0, Math.max(0, totalUnits - 1)) : 0;
        if (usedOffsets.has(offUnits)) continue;
        usedOffsets.add(offUnits);
        chords.push({
            offset_q: Math.round((offUnits / 4) * 1e6) / 1e6,
            symbol: randomChordSymbol(),
        });
    }
    chords.sort((a, b) => a.offset_q - b.offset_q);
    return chords;
}

export function randomizeBarContents(bar, kinds = [], wild = false) {
    if (!bar) return bar;
    if (wild) randomizeBarMetadata(bar, true);
    const set = new Set(kinds);
    if (set.has("chords")) bar.chords = generateRandomChords(bar, wild);
    if (set.has("ins")) bar.ins_notes = generateRandomNotes(bar, "ins", wild);
    if (set.has("vocal")) bar.vocal_notes = generateRandomNotes(bar, "vocal", wild);
    return bar;
}

export function randomizeBarsContents(bars, kinds = [], wild = false) {
    for (const bar of (Array.isArray(bars) ? bars : [])) {
        randomizeBarContents(bar, kinds, wild);
    }
    return bars;
}

export function expandLyricLabelsToCount(selectedLabels, count) {
    const selected = (Array.isArray(selectedLabels) ? selectedLabels : [])
        .map((lbl) => String(lbl ?? "").trim())
        .filter(Boolean);
    if (!selected.length || count <= 0) return [];
    const out = [];
    for (let i = 0; i < count; i++) out.push(selected[i % selected.length]);
    return out;
}
