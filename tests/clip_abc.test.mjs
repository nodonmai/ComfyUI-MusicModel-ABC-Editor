import test from "node:test";
import assert from "node:assert/strict";
import {
    LLM_PROMPT_PRESETS,
    addOrReplaceChordAtOffset,
    applyChordPolicyToTargetBar,
    applyClipAbcImport,
    barsToAbc,
    buildLlmPrompt,
    extractChordProgression,
    listWholeAbcSources,
    moveChordInBar,
    normalizeKeyName,
    pasteChordProgressionIntoBars,
    removeChordAtOffset,
    semitoneDeltaBetweenKeys,
    summarizeClipBars,
    transposeChordSymbol,
} from "../web/lib/clip_abc.js";

function bar(opts = {}) {
    return {
        meter_num: opts.meter_num ?? 4,
        meter_den: opts.meter_den ?? 4,
        key: opts.key ?? "C",
        bpm: opts.bpm ?? 120,
        chords: opts.chords ?? [],
        vocal_notes: opts.vocal_notes ?? [],
        ins_notes: opts.ins_notes ?? [],
    };
}

function note(offset_q, dur_q, midi, extra = {}) {
    return { offset_q, dur_q, midi, ...extra };
}

function chord(offset_q, symbol) {
    return { offset_q, symbol };
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function flattenTrack(bars, track) {
    const prop = track === "vocal" ? "vocal_notes" : "ins_notes";
    const out = [];
    let acc = 0;
    for (const b of bars) {
        for (const n of (b[prop] || [])) {
            out.push({
                midi: n.midi,
                start: acc + n.offset_q,
                dur: n.dur_q,
                tied_from_prev: Boolean(n.tied_from_prev),
                tied_to_next: Boolean(n.tied_to_next),
            });
        }
        acc += ((Number(b.meter_num) || 4) * 4) / (Number(b.meter_den) || 4);
    }
    out.sort((a, b) => a.start - b.start || a.midi - b.midi);
    return out;
}

const BASE_BARS = [
    bar({
        key: "C",
        bpm: 120,
        chords: [chord(0, "C")],
        vocal_notes: [note(0, 1, 60), note(1, 1, 64)],
        ins_notes: [note(0, 0.5, 48), note(0.5, 0.5, 52)],
    }),
    bar({
        key: "C",
        bpm: 120,
        chords: [chord(0, "G")],
        vocal_notes: [note(0, 2, 67)],
        ins_notes: [note(0, 2, 55)],
    }),
];

test("barsToAbc exports header, voices, chords and Selected notes only", () => {
    const abc = barsToAbc({ bars: BASE_BARS, clipLabel: "verse", bpm: 120, key: "C" });
    assert.match(abc, /^X:1\nT:verse\nM:4\/4\nL:1\/16\nQ:1\/4=120\n/);
    assert.match(abc, /V: Vocal clef=treble name="Vocal Melody" snm="Vocal"/);
    assert.match(abc, /V: Ins clef=treble name="Inst. Melody" snm="Inst\."/);
    assert.match(abc, /K:C/);
    assert.ok(abc.includes('"C"C4E4z8|"G"G8z8|'));
    assert.ok(abc.includes("C,2E,2z12|G,8z8|"));

    const selected = new Set([BASE_BARS[0].vocal_notes[0]]);
    const selectedAbc = barsToAbc({
        bars: BASE_BARS,
        clipLabel: "verse",
        bpm: 120,
        key: "C",
        selectedOnly: true,
        selectedNotes: selected,
    });
    assert.ok(selectedAbc.includes("C4z12|Z|"));
    assert.ok(!selectedAbc.includes('"C"'));
    assert.ok(!selectedAbc.includes('"G"'));
    assert.ok(!selectedAbc.includes("E4"));
    assert.ok(!selectedAbc.includes("G8"));
    assert.throws(() => barsToAbc({
        bars: BASE_BARS,
        clipLabel: "verse",
        bpm: 120,
        key: "C",
        selectedOnly: true,
        selectedNotes: new Set(),
    }), /No notes are selected/);
});

test("barsToAbc keeps key accidentals, ties and bar gaps", () => {
    const bars = [
        bar({
            key: "G",
            chords: [],
            vocal_notes: [note(0, 1, 66, { tied_to_next: true }), note(1, 0.5, 65)],
            ins_notes: [],
        }),
        bar({
            key: "G",
            chords: [],
            vocal_notes: [note(0, 1, 66, { tied_from_prev: true })],
            ins_notes: [],
        }),
    ];
    const abc = barsToAbc({ bars, clipLabel: "tie-test", bpm: 120, key: "G" });
    assert.match(abc, /K:G/);
    assert.ok(abc.includes("F4-"), abc);
    assert.ok(abc.includes("=F2"), abc);
});

test("buildLlmPrompt includes clip metadata, writing rules, direction and ABC", () => {
    const prompt = buildLlmPrompt({
        bars: BASE_BARS,
        clipLabel: "verse",
        bpm: 120,
        key: "C",
        direction: "Keep the chords. Return only V: Ins.",
    });
    assert.ok(prompt.includes("Clip label: % verse"));
    assert.ok(prompt.includes("Bars: 2"));
    assert.ok(prompt.includes("Meter: 4/4"));
    assert.ok(prompt.includes("Key: C"));
    assert.ok(prompt.includes("Tempo: 120 BPM"));
    assert.ok(prompt.includes("complete bars"));
    assert.ok(prompt.includes("V: Ins"));
    assert.ok(prompt.includes("V: Vocal"));
    assert.ok(prompt.includes("No repeats".toLowerCase()) || prompt.includes("Do not use repeats"));
    assert.ok(prompt.includes("Keep the chords. Return only V: Ins."));
    assert.ok(prompt.includes("X:1"));
    assert.ok(prompt.includes("ABC:"));

    const noDir = buildLlmPrompt({ bars: BASE_BARS, clipLabel: "verse", bpm: 120, key: "C" });
    assert.ok(noDir.includes("(none — preserve"));

    assert.equal(LLM_PROMPT_PRESETS.length, 4);
    for (const preset of LLM_PROMPT_PRESETS) {
        assert.ok(preset.label && preset.text);
    }
    const withContext = buildLlmPrompt({
        bars: BASE_BARS,
        clipLabel: "verse",
        bpm: 120,
        key: "C",
        includeContext: true,
        currentClipId: "clip2",
        arrangementClips: [
            { id: "clip1", label: "intro", barCount: 4, isBlank: false },
            { id: "clip2", label: "verse", barCount: 2, isBlank: false },
            { id: "clip3", label: "chorus", barCount: 8, isBlank: false },
        ],
    });
    assert.ok(withContext.includes("Arrangement context:"));
    assert.ok(withContext.includes("intro [4 bars]"));
    assert.ok(withContext.includes("verse [2 bars · this clip]"));
    assert.ok(withContext.includes("intro [4 bars] → verse [2 bars · this clip] → chorus [8 bars]"));
    assert.ok(withContext.includes("Current clip position: 2 / 3 · previous: intro · next: chorus"));
});

test("key and chord helpers transpose between clip keys", () => {
    assert.equal(normalizeKeyName("Am"), "Am");
    assert.equal(normalizeKeyName("C major"), "C");
    assert.equal(normalizeKeyName("F# minor"), "F#m");
    assert.equal(semitoneDeltaBetweenKeys("C", "Am"), -3);
    assert.equal(semitoneDeltaBetweenKeys("Am", "C"), 3);
    assert.equal(transposeChordSymbol("C", -3, "Am"), "A");
    assert.equal(transposeChordSymbol("G7", -3, "Am"), "E7");
    assert.equal(transposeChordSymbol("Am7", 3, "C"), "Cm7");
    assert.equal(transposeChordSymbol("C/E", -3, "Am"), "A/C#");
});

test("replace selected tracks clears region including rests, extends and leaves unchecked tracks alone", () => {
    const original = clone(BASE_BARS);
    const incoming = [
        bar({ key: "C", bpm: 90, chords: [chord(0, "F")], vocal_notes: [note(0, 1, 77)], ins_notes: [note(0, 0.5, 36)] }),
        bar({ key: "C", bpm: 90, chords: [], vocal_notes: [], ins_notes: [] }),
    ];
    const res = applyClipAbcImport({
        bars: BASE_BARS,
        incomingBars: incoming,
        mode: "replace",
        startBar: 2,
        includeIns: true,
        includeChords: false,
        includeVocal: false,
        matchKey: false,
        bpm: 120,
    });
    assert.deepEqual(BASE_BARS, original);
    assert.equal(res.bars.length, 3);
    // Bar 1 unchanged
    assert.deepEqual(flattenTrack([res.bars[0]], "ins"), [
        { midi: 48, start: 0, dur: 0.5, tied_from_prev: false, tied_to_next: false },
        { midi: 52, start: 0.5, dur: 0.5, tied_from_prev: false, tied_to_next: false },
    ]);
    assert.deepEqual(res.bars[0].vocal_notes, original[0].vocal_notes);
    assert.deepEqual(res.bars[0].chords, original[0].chords);
    // Bar 2 instrumental replaced (including the empty/rest second incoming bar)
    assert.deepEqual(flattenTrack(res.bars, "ins").filter((n) => n.start >= 4), [
        { midi: 36, start: 4, dur: 0.5, tied_from_prev: false, tied_to_next: false },
    ]);
    // Vocal and chords in bar 2 preserved
    assert.deepEqual(res.bars[1].vocal_notes, original[1].vocal_notes);
    assert.deepEqual(res.bars[1].chords, original[1].chords);
    assert.equal(res.bars[2].ins_notes.length, 0);
    assert.equal(res.bars[2].vocal_notes.length, 0);
    assert.equal(res.bars[2].chords.length, 0);
});

test("merge into gaps skips duplicates, overlaps and chord conflicts, but adds free notes/chords", () => {
    const existing = [
        bar({
            chords: [chord(0, "C"), chord(2, "F")],
            vocal_notes: [],
            ins_notes: [note(0, 1, 60), note(1, 1, 62)],
        }),
    ];
    const incoming = [
        bar({
            chords: [chord(0, "C"), chord(2, "G"), chord(3, "Am")],
            vocal_notes: [],
            ins_notes: [
                note(0, 1, 60),   // duplicate
                note(0.5, 1, 67), // overlaps 60/62
                note(2, 1, 64),   // free gap
            ],
        }),
    ];
    const res = applyClipAbcImport({
        bars: existing,
        incomingBars: incoming,
        mode: "merge",
        startBar: 1,
        includeIns: true,
        includeChords: true,
        includeVocal: false,
        bpm: 120,
    });
    assert.deepEqual(flattenTrack(res.bars, "ins"), [
        { midi: 60, start: 0, dur: 1, tied_from_prev: false, tied_to_next: false },
        { midi: 62, start: 1, dur: 1, tied_from_prev: false, tied_to_next: false },
        { midi: 64, start: 2, dur: 1, tied_from_prev: false, tied_to_next: false },
    ]);
    assert.deepEqual(res.bars[0].chords.map((c) => [c.offset_q, c.symbol]), [
        [0, "C"], [2, "F"], [3, "Am"],
    ]);
    assert.equal(res.stats.duplicates, 2); // duplicate C chord + duplicate note 60
    assert.equal(res.stats.overlaps, 1);
    assert.equal(res.stats.conflicts, 1); // F vs G at offset 2
    assert.equal(res.stats.addedNotes, 1);
    assert.equal(res.stats.addedChords, 1);
});

test("insert at playhead splits held notes and shifts only checked tracks; rejects meter mismatch", () => {
    const existing = [
        bar({
            chords: [chord(0, "C")],
            vocal_notes: [note(0, 2, 72)],
            ins_notes: [note(0, 2, 60), note(2, 1, 62)],
        }),
        bar({
            chords: [chord(0, "G")],
            vocal_notes: [note(0, 1, 74)],
            ins_notes: [note(0, 1, 64)],
        }),
    ];
    const incoming = [
        bar({
            chords: [chord(0, "Dm")],
            vocal_notes: [note(0, 1, 76)],
            ins_notes: [note(0, 1, 65)],
        }),
    ];
    const res = applyClipAbcImport({
        bars: existing,
        incomingBars: incoming,
        mode: "insert",
        playheadQ: 1,
        includeIns: true,
        includeChords: false,
        includeVocal: false,
        bpm: 120,
    });
    assert.equal(res.bars.length, 3);
    // Instrumental: prefix 0-1, inserted 65 at 1, suffix 60 at 5, later original 62 at 6, original later bar note 64 at 8
    assert.deepEqual(flattenTrack(res.bars, "ins"), [
        { midi: 60, start: 0, dur: 1, tied_from_prev: false, tied_to_next: false },
        { midi: 65, start: 1, dur: 1, tied_from_prev: false, tied_to_next: false },
        { midi: 60, start: 5, dur: 1, tied_from_prev: false, tied_to_next: false },
        { midi: 62, start: 6, dur: 1, tied_from_prev: false, tied_to_next: false },
        { midi: 64, start: 8, dur: 1, tied_from_prev: false, tied_to_next: false },
    ]);
    // Vocal and chords were unchecked: remain at original absolute positions
    assert.deepEqual(flattenTrack(res.bars, "vocal"), [
        { midi: 72, start: 0, dur: 2, tied_from_prev: false, tied_to_next: false },
        { midi: 74, start: 4, dur: 1, tied_from_prev: false, tied_to_next: false },
    ]);
    assert.deepEqual(res.bars[0].chords.map((c) => c.symbol), ["C"]);
    assert.deepEqual(res.bars[1].chords.map((c) => c.symbol), ["G"]);

    assert.throws(() => applyClipAbcImport({
        bars: existing,
        incomingBars: [bar({ meter_num: 3, meter_den: 4, ins_notes: [note(0, 1, 60)] })],
        mode: "insert",
        playheadQ: 1,
        includeIns: true,
        bpm: 120,
    }), /share one meter/);
});

test("append to end adds whole bars and keeps unchecked tracks empty in new bars", () => {
    const existing = [bar({ key: "C", chords: [chord(0, "C")], vocal_notes: [note(0, 1, 60)], ins_notes: [note(0, 1, 48)] })];
    const incoming = [
        bar({ meter_num: 3, meter_den: 4, key: "D", bpm: 90, chords: [chord(0, "D")], vocal_notes: [note(0, 1, 74)], ins_notes: [note(0, 1, 50)] }),
        bar({ meter_num: 3, meter_den: 4, key: "D", bpm: 90, chords: [chord(1, "A")], vocal_notes: [], ins_notes: [note(0, 0.5, 52)] }),
    ];
    const res = applyClipAbcImport({
        bars: existing,
        incomingBars: incoming,
        mode: "append",
        includeIns: true,
        includeVocal: false,
        includeChords: true,
        bpm: 120,
    });
    assert.equal(res.bars.length, 3);
    assert.deepEqual(res.bars[0], existing[0]);
    assert.equal(res.bars[1].meter_num, 3);
    assert.equal(res.bars[1].meter_den, 4);
    assert.equal(res.bars[1].key, "D");
    assert.equal(res.bars[1].bpm, 120);
    assert.deepEqual(res.bars[1].ins_notes, [note(0, 1, 50)]);
    assert.deepEqual(res.bars[1].vocal_notes, []);
    assert.deepEqual(res.bars[1].chords, [chord(0, "D")]);
    assert.deepEqual(res.bars[2].chords, [chord(1, "A")]);
});

test("match clip key transposes incoming notes/chords while project tempo stays unchanged", () => {
    const incoming = [
        bar({ key: "C", bpm: 90, chords: [chord(0, "C")], vocal_notes: [], ins_notes: [note(0, 1, 60)] }),
    ];
    const transposed = applyClipAbcImport({
        bars: [],
        incomingBars: incoming,
        mode: "new",
        includeIns: true,
        includeChords: true,
        includeVocal: false,
        matchKey: true,
        targetKey: "Am",
        incomingKey: "C",
        bpm: 120,
    });
    assert.equal(transposed.bars[0].key, "Am");
    assert.equal(transposed.bars[0].bpm, 120);
    assert.equal(transposed.bars[0].ins_notes[0].midi, 57);
    assert.deepEqual(transposed.bars[0].chords, [chord(0, "A")]);

    const untransposed = applyClipAbcImport({
        bars: [],
        incomingBars: incoming,
        mode: "new",
        includeIns: true,
        includeChords: true,
        includeVocal: false,
        matchKey: false,
        targetKey: "Am",
        incomingKey: "C",
        bpm: 120,
    });
    assert.equal(untransposed.bars[0].key, "C");
    assert.equal(untransposed.bars[0].bpm, 120);
    assert.equal(untransposed.bars[0].ins_notes[0].midi, 60);
    assert.deepEqual(untransposed.bars[0].chords, [chord(0, "C")]);
});

test("create new clip uses filtered incoming bars and summarizeClipBars counts events", () => {
    const existing = clone(BASE_BARS);
    const incoming = [
        bar({ chords: [chord(0, "Dm")], vocal_notes: [note(0, 1, 72)], ins_notes: [note(0, 1, 48)] }),
        bar({ chords: [chord(0, "G")], vocal_notes: [], ins_notes: [note(0, 1, 50)] }),
    ];
    const res = applyClipAbcImport({
        bars: existing,
        incomingBars: incoming,
        mode: "new",
        includeIns: true,
        includeChords: false,
        includeVocal: true,
        bpm: 120,
    });
    assert.deepEqual(existing, BASE_BARS);
    assert.equal(res.bars.length, 2);
    assert.equal(res.bars[0].chords.length, 0);
    assert.deepEqual(res.bars[0].ins_notes, [note(0, 1, 48)]);
    assert.deepEqual(res.bars[0].vocal_notes, [note(0, 1, 72)]);
    assert.deepEqual(res.bars[1].vocal_notes, []);
    assert.deepEqual(res.bars[1].ins_notes, [note(0, 1, 50)]);
    assert.deepEqual(summarizeClipBars(res.bars), {
        bars: 2,
        insNotes: 2,
        vocalNotes: 1,
        chords: 0,
        meter: "4/4",
        key: "C",
    });
    assert.throws(() => applyClipAbcImport({
        bars: existing,
        incomingBars: incoming,
        mode: "new",
        includeIns: false,
        includeChords: false,
        includeVocal: false,
    }), /Select at least one track/);
});

test("Cross Clip chord policy supports replace, fill-empty and merge-by-offset", () => {
    const source = [chord(0, "Am"), chord(2, "Dm")];
    const replaceTarget = bar({ chords: [chord(0, "C"), chord(1, "G")] });
    applyChordPolicyToTargetBar(replaceTarget, source, "replace");
    assert.deepEqual(replaceTarget.chords, source);
    const cleared = bar({ chords: [chord(0, "C")] });
    applyChordPolicyToTargetBar(cleared, [], "replace");
    assert.deepEqual(cleared.chords, []);

    const fillExisting = bar({ chords: [chord(0, "C")] });
    applyChordPolicyToTargetBar(fillExisting, source, "fill");
    assert.deepEqual(fillExisting.chords, [chord(0, "C")]);
    const fillEmpty = bar({ chords: [] });
    applyChordPolicyToTargetBar(fillEmpty, source, "fill");
    assert.deepEqual(fillEmpty.chords, source);

    const mergeTarget = bar({ chords: [chord(0, "C"), chord(1, "G")] });
    applyChordPolicyToTargetBar(mergeTarget, source, "merge");
    assert.deepEqual(mergeTarget.chords, [
        chord(0, "C"), chord(1, "G"), chord(2, "Dm"),
    ]);
});

test("multi-chord bar helpers add, replace, move, prevent collisions and remove events", () => {
    const b = bar({ chords: [] });
    addOrReplaceChordAtOffset(b, 1.5, "Dm7");
    addOrReplaceChordAtOffset(b, 0, "Am7");
    assert.deepEqual(b.chords, [chord(0, "Am7"), chord(1.5, "Dm7")]);
    addOrReplaceChordAtOffset(b, 0, "C");
    assert.deepEqual(b.chords, [chord(0, "C"), chord(1.5, "Dm7")]);

    const conflict = moveChordInBar(b, 1.5, 0);
    assert.equal(conflict.moved, false);
    assert.match(conflict.reason, /already exists/);
    assert.deepEqual(b.chords, [chord(0, "C"), chord(1.5, "Dm7")]);

    const moved = moveChordInBar(b, 1.5, 2);
    assert.equal(moved.moved, true);
    assert.deepEqual(b.chords, [chord(0, "C"), chord(2, "Dm7")]);

    removeChordAtOffset(b, 0);
    assert.deepEqual(b.chords, [chord(2, "Dm7")]);
});

test("chord progression copy/paste preserves internal gaps, replaces target chords and extends bars", () => {
    const sourceBars = [
        bar({ chords: [] }),
        bar({ chords: [chord(0, "Am"), chord(1.5, "F")] }),
        bar({ chords: [] }),
        bar({ chords: [chord(0, "C")] }),
        bar({ chords: [] }),
    ];
    const progression = extractChordProgression(sourceBars);
    assert.equal(progression.barCount, 3);
    assert.equal(progression.chordCount, 3);
    assert.deepEqual(progression.bars, [
        [chord(0, "Am"), chord(1.5, "F")],
        [],
        [chord(0, "C")],
    ]);
    assert.equal(extractChordProgression([bar({}), bar({})]), null);

    const target = [
        bar({ chords: [chord(0, "G")], vocal_notes: [note(0, 1, 60)], ins_notes: [] }),
        bar({ chords: [chord(0, "D")], vocal_notes: [], ins_notes: [note(0, 1, 48)] }),
    ];
    const res = pasteChordProgressionIntoBars(target, progression, 1, 110);
    assert.equal(res.startBarIndex, 1);
    assert.equal(res.barCount, 3);
    assert.equal(res.chordCount, 3);
    assert.equal(res.extended, true);
    assert.equal(res.bars.length, 4);
    assert.deepEqual(res.bars[0].chords, [chord(0, "G")]);
    assert.deepEqual(res.bars[0].vocal_notes, [note(0, 1, 60)]);
    assert.deepEqual(res.bars[1].chords, [chord(0, "Am"), chord(1.5, "F")]);
    assert.deepEqual(res.bars[1].ins_notes, [note(0, 1, 48)]);
    assert.deepEqual(res.bars[2].chords, []);
    assert.deepEqual(res.bars[3].chords, [chord(0, "C")]);
    assert.equal(res.bars[3].bpm, 110);
});

test("whole-song ABC source list exposes output, stems and loaded Main source with suffixes", () => {
    const sources = listWholeAbcSources({
        payload: {
            output_abc: "X:1\nT:Out\n",
            instrumental_abc: " X:1\nT:Inst\n ",
            chords_abc: "",
            vocal_abc: null,
        },
        mainSourceAbc: "X:1\nT:Source\n",
    });
    assert.deepEqual(sources.map((s) => s.key), ["output", "instrumental", "chords", "vocal", "source_main"]);
    assert.equal(sources[0].label, "Main DAW output ABC");
    assert.equal(sources[0].suffix, "");
    assert.equal(sources[1].text, "X:1\nT:Inst");
    assert.equal(sources[1].suffix, "_instrumental");
    assert.equal(sources[2].text, "");
    assert.equal(sources[2].suffix, "_chords");
    assert.equal(sources[3].text, "");
    assert.equal(sources[3].suffix, "_vocal");
    assert.equal(sources[4].text, "X:1\nT:Source");
    assert.equal(sources[4].suffix, "_source_main");
});

const COMFY_URL = process.env.COMFY_URL || "";
test("live parser: exported clip ABC is strict-compatible and unlabeled melody routes to Instrumental", { skip: !COMFY_URL }, async () => {
    const exported = barsToAbc({ bars: BASE_BARS, clipLabel: "verse", bpm: 120, key: "C" });
    const resp = await fetch(`${COMFY_URL.replace(/\/$/, "")}/sheetsage2_abc_editor/parse_clip_abc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ abc_text: exported, clip_mode: true }),
    });
    assert.equal(resp.ok, true);
    const data = await resp.json();
    assert.equal(data.valid, true);
    assert.equal(data.strict_ok, true, JSON.stringify(data.mismatches));
    assert.equal(data.bars, 2);
    assert.equal(data.key, "C");
    assert.equal(data.bpm, 120);
    assert.equal(data.counts.instrumental_notes, 3);
    assert.equal(data.counts.vocal_notes, 3);
    assert.equal(data.counts.chords, 2);

    const unlabeled = "X:1\nM:4/4\nL:1/8\nQ:1/4=110\nK:C\nC2 D2 E2 F2 | G2 A2 B2 c2 |\n";
    const resp2 = await fetch(`${COMFY_URL.replace(/\/$/, "")}/sheetsage2_abc_editor/parse_clip_abc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ abc_text: unlabeled, clip_mode: true }),
    });
    const data2 = await resp2.json();
    assert.equal(data2.strict_ok, true, JSON.stringify(data2.mismatches));
    assert.equal(data2.routed_unlabeled_to_ins, true);
    assert.equal(data2.counts.vocal_notes, 0);
    assert.equal(data2.counts.instrumental_notes, 8);

    const nonConforming = "X:1\nM:4/4\nL:1/8\nQ:1/4=110\nK:C\n% a\nV:Vocal\nC D E F |\n% b\nV:Violin\n(3cde f2 |\n";
    const resp3 = await fetch(`${COMFY_URL.replace(/\/$/, "")}/sheetsage2_abc_editor/parse_clip_abc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ abc_text: nonConforming, clip_mode: true }),
    });
    const data3 = await resp3.json();
    assert.equal(data3.strict_ok, false);
    const codes = new Set((data3.mismatches || []).map((m) => m.code));
    assert.ok(codes.has("multiple_sections"));
    assert.ok(codes.has("unsupported_voice"));
    assert.ok(codes.has("tuplet"));

    const normResp = await fetch(`${COMFY_URL.replace(/\/$/, "")}/sheetsage2_abc_editor/normalize_abc_import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            abc_text: "X:1\nM:4/4\nL:1/8\nQ:1/4=120\nK:C\n%%MIDI program 1\nV:Ins\n!trill!C2 D E F |\nw: la\n",
            clip_mode: true,
        }),
    });
    assert.equal(normResp.ok, true);
    const normData = await normResp.json();
    assert.equal(normData.valid, true);
    assert.equal(normData.strict_ok, true, JSON.stringify(normData.remaining_mismatches));
    assert.ok(normData.changes.length >= 3);
    assert.ok(!normData.abc_text.includes("%%MIDI"));
    assert.ok(!normData.abc_text.includes("!trill!"));
    assert.ok(!normData.abc_text.includes("w:"));

    const baseUrl = COMFY_URL.replace(/\/$/, "");
    const clipMidiResp = await fetch(`${baseUrl}/sheetsage2_abc_editor/export_clip_midi`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bars: BASE_BARS, bpm: 120, key: "C", title: "verse" }),
    });
    assert.equal(clipMidiResp.ok, true);
    const clipMidiBytes = Buffer.from(await clipMidiResp.arrayBuffer());
    assert.equal(clipMidiBytes.subarray(0, 4).toString(), "MThd");
    const midiB64 = clipMidiBytes.toString("base64");
    const inspResp = await fetch(`${baseUrl}/sheetsage2_abc_editor/inspect_midi`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ midi_b64: midiB64, filename: "verse.mid" }),
    });
    assert.equal(inspResp.ok, true);
    const inspData = await inspResp.json();
    const importTracks = (inspData.tracks || [])
        .filter((t) => t.note_count > 0 && t.suggested_role !== "ignore" && t.suggested_role !== "chords")
        .slice(0, 1)
        .map((t) => ({ idx: t.idx, role: t.suggested_role === "vocal" ? "vocal" : "ins" }));
    if (importTracks.length) {
        const midiImportResp = await fetch(`${baseUrl}/sheetsage2_abc_editor/import_midi`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                midi_b64: midiB64,
                filename: "verse.mid",
                options: { merge_mode: "separate", infer_chords: true, single_section: true, tracks: importTracks },
            }),
        });
        assert.equal(midiImportResp.ok, true);
        const midiImportData = await midiImportResp.json();
        assert.ok(midiImportData.abc_text && midiImportData.sections === 1);
    }
});
