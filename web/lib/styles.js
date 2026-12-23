export function injectStylesOnce() {
    if (document.getElementById("ss2-abc-editor-styles")) return;
    const style = document.createElement("style");
    style.id = "ss2-abc-editor-styles";
    style.textContent = `
        [data-widget-name="editor_state_json"] { display: none !important; }

        /* Single unified container — panels stay in exact 1→10 DOM order */
        .ss2-root {
            box-sizing: border-box;
            width: 100%;
            height: 100%;
            background: #11141c;
            color: #e2e8f0;
            border: 1px solid #2d3240;
            border-radius: 8px;
            padding: 5px 7px;
            font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
            font-size: 11px;
            display: flex;
            flex-direction: column;
            overflow: hidden;
            user-select: none;
        }
        .ss2-root * { box-sizing: border-box; }

        /* Permanent Panel Controls bar at the top, above the single scrollable section list */
        .ss2-panel-ctrl-bar {
            flex-shrink: 0;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            margin-bottom: 4px;
            padding: 3px 7px;
            background: #161b28;
            border: 1px solid #2c354b;
            border-left: 3px solid #64748b;
            border-radius: 6px;
            font-size: 10px;
        }
        .ss2-panel-ctrl-title {
            font-weight: 700;
            color: #cbd5e1;
            font-size: 10px;
            letter-spacing: 0.2px;
        }
        .ss2-panel-ctrl-btns {
            display: inline-flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px;
        }

        /* Individual collapsible panels & color-coded accents (1–10) */
        .ss2-panel {
            flex-shrink: 0;
            position: relative;
            z-index: 1;
            margin-bottom: 4px;
            background: #1a1d26;
            border: 1px solid #2b3040;
            border-left-width: 3px;
            border-radius: 6px;
            padding: 4px 7px;
            transition: box-shadow 0.1s ease, border-color 0.1s ease;
        }
        .ss2-panel:last-child { margin-bottom: 0; }

        /* Single scrollable list of all sections below the fixed Panel Controls bar */
        .ss2-sections-scroll {
            flex: 1 1 0;
            min-height: 0;
            overflow-y: auto;
            overflow-x: hidden;
            display: flex;
            flex-direction: column;
            padding-right: 2px;
        }
        .ss2-sections-scroll > .ss2-panel { flex-shrink: 0; }

        /* Fit View: temporarily un-clip everything so natural content height can be measured */
        .ss2-root.ss2-fit-view .ss2-sections-scroll {
            flex: 0 0 auto;
            overflow: visible;
        }

        .ss2-panel.sec-drag-over {
            box-shadow: 0 0 0 2px #38bdf8;
        }

        .ss2-panel-global      { border-left-color: #3b82f6; }
        .ss2-panel-seed        { border-left-color: #eab308; }
        .ss2-panel-abcctrl     { border-left-color: #6366f1; }
        .ss2-panel-instrlock   { border-left-color: #10b981; }
        .ss2-panel-notemerge   { border-left-color: #f97316; }
        .ss2-panel-remix       { border-left-color: #d946ef; }
        .ss2-panel-infolen     { border-left-color: #f59e0b; }
        .ss2-panel-params      { border-left-color: #a855f7; }
        .ss2-panel-dawctrl     { border-left-color: #10b981; }
        .ss2-panel-timeline    { border-left-color: #0ea5e9; }
        .ss2-panel-output      { border-left-color: #14b8a6; }
        .ss2-panel-inst-abc    { border-left-color: #38bdf8; }
        .ss2-panel-chords-abc  { border-left-color: #f59e0b; }
        .ss2-panel-vocal-abc   { border-left-color: #f472b6; }
        .ss2-panel-lyrics      { border-left-color: #ec4899; }
        .ss2-panel-manual      { border-left-color: #f59e0b; }
        .ss2-panel-cache       { border-left-color: #14b8a6; }

        .ss2-panel-header {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 5px;
            font-weight: 700;
            font-size: 11px;
            color: #94a3b8;
            cursor: pointer;
            margin-bottom: 3px;
        }
        .ss2-panel-header.collapsed { margin-bottom: 0; }
        .ss2-panel-hdr-global      { color: #60a5fa; }
        .ss2-panel-hdr-seed        { color: #fde047; }
        .ss2-panel-hdr-abcctrl     { color: #818cf8; }
        .ss2-panel-hdr-instrlock   { color: #34d399; }
        .ss2-panel-hdr-notemerge   { color: #fb923c; }
        .ss2-panel-hdr-remix       { color: #e879f9; }
        .ss2-panel-hdr-infolen     { color: #fbbf24; }
        .ss2-panel-hdr-params      { color: #c084fc; }
        .ss2-panel-hdr-dawctrl     { color: #34d399; }
        .ss2-panel-hdr-timeline    { color: #38bdf8; }
        .ss2-panel-hdr-output      { color: #2dd4bf; }
        .ss2-panel-hdr-inst-abc    { color: #38bdf8; }
        .ss2-panel-hdr-chords-abc  { color: #fbbf24; }
        .ss2-panel-hdr-vocal-abc   { color: #f472b6; }
        .ss2-panel-hdr-lyrics      { color: #f472b6; }
        .ss2-panel-hdr-manual      { color: #fbbf24; }
        .ss2-panel-hdr-cache       { color: #2dd4bf; }

        .ss2-hdr-left {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            min-width: 0;
        }
        .ss2-drag-grip {
            color: #475569;
            font-size: 11px;
            cursor: grab;
            line-height: 1;
            padding: 0 2px;
        }
        .ss2-drag-grip:hover { color: #94a3b8; }
        .ss2-hdr-right {
            display: inline-flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px;
        }
        .ss2-sec-tools {
            display: inline-flex;
            align-items: center;
            gap: 2px;
            margin-left: 2px;
        }
        .ss2-sec-select {
            width: 13px;
            height: 13px;
            margin: 0 2px 0 0;
            accent-color: #38bdf8;
            cursor: pointer;
            flex-shrink: 0;
        }
        .ss2-tool-btn {
            background: #202534;
            color: #94a3b8;
            border: 1px solid #32394d;
            border-radius: 3px;
            padding: 0 4px;
            height: 18px;
            font-size: 9px;
            line-height: 16px;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        .ss2-tool-btn:hover { background: #2f374c; color: #f1f5f9; }
        .ss2-tool-btn:disabled { opacity: 0.3; cursor: default; }

        /* Nested control rows */
        .ss2-subrow {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px 6px;
            padding: 3px 6px;
            margin-bottom: 3px;
            background: #141722;
            border: 1px solid #282f42;
            border-radius: 5px;
            font-size: 10px;
        }
        .ss2-subrow:last-child { margin-bottom: 0; }
        .ss2-subrow-title {
            width: 100%;
            font-size: 10px;
            color: #94a3b8;
            margin-bottom: 1px;
        }
        .ss2-subrow-title strong { color: #e2e8f0; font-weight: 600; }

        .ss2-toolbar-row {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px;
        }
        .ss2-remix-range {
            flex: 1;
            min-width: 110px;
            max-width: 280px;
            accent-color: #d946ef;
            cursor: pointer;
        }
        .ss2-mode-btn {
            background: #1b1f2c;
            color: #94a3b8;
            border: 1px solid #333b50;
            border-radius: 4px;
            padding: 2px 7px;
            font-size: 10px;
            font-weight: 600;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 4px;
            transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
        }
        .ss2-mode-btn:hover { background: #262c3e; color: #e2e8f0; }
        .ss2-help-btn {
            margin-left: auto;
            width: 16px;
            height: 16px;
            padding: 0;
            border-radius: 50%;
            border: 1px solid #3b82f6;
            background: #172554;
            color: #93c5fd;
            font-size: 10px;
            font-weight: 700;
            line-height: 14px;
            cursor: help;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }
        .ss2-help-btn:hover { background: #1e40af; color: #dbeafe; }

        .ss2-length-row {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px 8px;
            padding: 3px 6px;
            margin-bottom: 3px;
            background: #141722;
            border: 1px solid #282f42;
            border-radius: 5px;
            font-size: 10px;
        }
        .ss2-length-group {
            display: inline-flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px;
        }

        /* Current ABC info status bar */
        .ss2-info-bar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px;
            padding: 3px 6px;
            background: #141722;
            border: 1px solid #282f42;
            border-radius: 5px;
            font-size: 10px;
        }
        .ss2-info-subtitle {
            font-size: 9px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.4px;
            color: #94a3b8;
            margin-right: 4px;
        }
        .ss2-durations-bar {
            margin-bottom: 3px;
        }
        .ss2-info-pill {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            background: #1a1f2b;
            border: 1px solid #2d3446;
            border-radius: 4px;
            padding: 1px 6px;
            color: #94a3b8;
            font-variant-numeric: tabular-nums;
        }
        .ss2-info-pill.ok { border-color: #16a34a; background: #0f291a; color: #86efac; font-weight: 600; }
        .ss2-info-pill.warn { border-color: #d97706; background: #2d1f0a; color: #fcd34d; font-weight: 600; }

        /* Simple DAW Preview transport + mixer */
        .ss2-daw-preview-row {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px 6px;
            width: 100%;
        }
        .ss2-daw-mixer-row {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px 12px;
            width: 100%;
            padding-top: 4px;
            margin-top: 2px;
            border-top: 1px solid #2a3040;
        }
        .ss2-daw-seek-wrap {
            display: flex;
            align-items: center;
            gap: 4px;
            flex: 1 1 220px;
            min-width: 150px;
        }
        .ss2-daw-time {
            font-size: 10px;
            color: #cbd5e1;
            font-variant-numeric: tabular-nums;
            white-space: nowrap;
        }
        .ss2-daw-seek {
            -webkit-appearance: none;
            appearance: none;
            flex: 1 1 auto;
            min-width: 70px;
            height: 8px;
            margin: 0;
            border-radius: 999px;
            background: #2a3346;
            outline: none;
            cursor: pointer;
        }
        .ss2-daw-seek::-webkit-slider-thumb {
            -webkit-appearance: none;
            appearance: none;
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background: #4ade80;
            border: 2px solid #1b202c;
            box-shadow: 0 0 0 1px #4ade80;
            cursor: pointer;
        }
        .ss2-daw-seek::-moz-range-thumb {
            width: 12px;
            height: 12px;
            border-radius: 50%;
            background: #4ade80;
            border: 2px solid #1b202c;
            box-shadow: 0 0 0 1px #4ade80;
            cursor: pointer;
        }
        .ss2-daw-seek:disabled { opacity: 0.45; cursor: default; }
        .ss2-mix-ch { display: inline-flex; align-items: center; gap: 3px; color: #cbd5e1; }
        .ss2-mix-ch input[type="range"] { width: 46px; accent-color: #38bdf8; cursor: pointer; }
        .ss2-mute-btn {
            background: #272c3a;
            color: #cbd5e1;
            border: 1px solid #3a4154;
            border-radius: 3px;
            padding: 1px 4px;
            font-size: 9px;
            font-weight: 700;
            cursor: pointer;
        }
        .ss2-mute-btn.muted { background: #991b1b; border-color: #ef4444; color: #fee2e2; }

        /* Buttons */
        .ss2-btn {
            background: #272c3a;
            color: #e2e8f0;
            border: 1px solid #3a4154;
            border-radius: 4px;
            padding: 2px 7px;
            font-size: 10.5px;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }
        .ss2-btn:hover { background: #333a4d; }
        .ss2-btn:disabled { opacity: 0.4; cursor: default; }
        .ss2-btn.primary { background: #2563eb; border-color: #3b82f6; color: #fff; }
        .ss2-btn.primary:hover { background: #1d4ed8; }
        .ss2-btn.accent { background: #6d28d9; border-color: #8b5cf6; color: #fff; }
        .ss2-btn.accent:hover { background: #5b21b6; }
        .ss2-btn.danger { background: #991b1b; border-color: #dc2626; color: #fff; font-weight: 600; }
        .ss2-btn.danger:hover { background: #7f1d1d; }
        .ss2-btn.daw-blue { background: #1d4ed8; border-color: #60a5fa; color: #fff; }
        .ss2-btn.daw-slate { background: #475569; border-color: #94a3b8; color: #f1f5f9; }
        .ss2-btn.daw-teal { background: #0f766e; border-color: #2dd4bf; color: #ecfeff; }
        .ss2-btn.daw-cyan { background: #0e7490; border-color: #22d3ee; color: #ecfeff; }
        .ss2-btn.daw-indigo { background: #4338ca; border-color: #818cf8; color: #eef2ff; }
        .ss2-btn.daw-amber { background: #b45309; border-color: #fbbf24; color: #fffbeb; }
        .ss2-btn.daw-green { background: #047857; border-color: #34d399; color: #ecfdf5; }
        .ss2-btn.daw-pink { background: #be185d; border-color: #f472b6; color: #fdf2f8; }
        .ss2-btn.daw-orange { background: #c2410c; border-color: #fb923c; color: #fff7ed; }
        .ss2-btn.daw-violet { background: #6d28d9; border-color: #a78bfa; color: #f5f3ff; }
        .ss2-btn.daw-sky { background: #0369a1; border-color: #38bdf8; color: #f0f9ff; }
        .ss2-btn.daw-ins { background: #0284c7; border-color: #38bdf8; color: #fff; }
        .ss2-btn.daw-chords { background: #d97706; border-color: #fbbf24; color: #fff; }
        .ss2-btn.daw-vocal { background: #db2777; border-color: #f472b6; color: #fff; }
        .ss2-btn.daw-blue:hover, .ss2-btn.daw-slate:hover, .ss2-btn.daw-teal:hover,
        .ss2-btn.daw-cyan:hover, .ss2-btn.daw-indigo:hover, .ss2-btn.daw-amber:hover,
        .ss2-btn.daw-green:hover, .ss2-btn.daw-pink:hover, .ss2-btn.daw-orange:hover,
        .ss2-btn.daw-violet:hover, .ss2-btn.daw-sky:hover, .ss2-btn.daw-ins:hover,
        .ss2-btn.daw-chords:hover, .ss2-btn.daw-vocal:hover { filter: brightness(1.14); }
        .ss2-btn.inst-on { background: #059669; border-color: #10b981; color: #fff; font-weight: 600; }
        .ss2-btn.inst-on:hover { background: #047857; }
        .ss2-btn.inst-only-on { background: #0284c7; border-color: #38bdf8; color: #fff; font-weight: 600; box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.45); }
        .ss2-btn.inst-only-on:hover { background: #0369a1; }
        .ss2-btn.chords-only-on { background: #d97706; border-color: #fbbf24; color: #fff; font-weight: 600; box-shadow: 0 0 0 1px rgba(251, 191, 36, 0.45); }
        .ss2-btn.chords-only-on:hover { background: #b45309; }
        .ss2-btn.vocal-only-on { background: #db2777; border-color: #f472b6; color: #fff; font-weight: 600; box-shadow: 0 0 0 1px rgba(244, 114, 182, 0.45); }
        .ss2-btn.vocal-only-on:hover { background: #be185d; }
        .ss2-instrlock-group-body {
            display: flex;
            align-items: flex-end;
            gap: 10px;
            flex-wrap: wrap;
        }
        .ss2-instrlock-group-body > .ss2-param-subgrid {
            flex: 1 1 420px;
            min-width: 0;
        }
        .ss2-instrlock-buttons {
            display: flex;
            flex-wrap: nowrap;
            align-items: center;
            gap: 4px 6px;
            margin-top: 2px;
        }
        .ss2-instrlock-parse-row {
            margin-bottom: 4px;
        }
        .ss2-instrlock-lyrics-field .ss2-btn {
            width: 100%;
            justify-content: center;
            white-space: nowrap;
        }
        .ss2-instrlock-lyrics-btn {
            flex-shrink: 0;
            white-space: nowrap;
        }
        .ss2-notemerge-row {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px 6px;
            padding: 2px 0;
        }
        .ss2-notemerge-row-lbl {
            color: #fed7aa;
            font-weight: 700;
            font-size: 10px;
            white-space: nowrap;
            margin-right: 2px;
        }
        .ss2-instrlock-note {
            margin-top: 5px;
            padding: 3px 6px;
            background: #10241f;
            border: 1px solid #1f4d3e;
            border-radius: 5px;
            color: #86efac;
            font-size: 9.5px;
            line-height: 1.35;
        }
        .ss2-instrlock-note.vocal-on {
            background: #2a1220;
            border-color: #9d174d;
            color: #f9a8d4;
        }
        .ss2-instrlock-note.chords-on {
            background: #2a2110;
            border-color: #92400e;
            color: #fcd34d;
        }
        .ss2-instrlock-note.merge-on {
            background: #2a1a0c;
            border-color: #c2410c;
            color: #fdba74;
        }
        .ss2-btn.playing { background: #dc2626; border-color: #ef4444; color: #fff; }
        .ss2-btn.tiny { padding: 1px 5px; font-size: 10px; }
        .ss2-tl-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
        .ss2-daw-inline-actions {
            flex-direction: column;
            flex-wrap: nowrap;
            align-items: stretch;
            gap: 4px;
            padding: 4px 6px;
        }
        .ss2-daw-actions-line {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px 7px;
            min-width: 0;
        }
        .ss2-daw-order-row {
            flex-wrap: nowrap;
            overflow-x: auto;
            padding-bottom: 1px;
        }
        .ss2-daw-order-row .ss2-daw-action-group {
            flex-wrap: nowrap;
            flex-shrink: 0;
        }
        .ss2-daw-inline-lbl {
            color: #a3e635;
            font-weight: 600;
            white-space: nowrap;
            margin-right: 2px;
        }
        .ss2-daw-action-group {
            display: inline-flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 4px;
            padding-left: 7px;
            border-left: 1px solid #334155;
        }
        .ss2-daw-cat-lbl {
            font-size: 9.5px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.35px;
            white-space: nowrap;
            margin-right: 1px;
        }
        .ss2-daw-rules-wrap {
            display: inline-flex;
            align-items: center;
            gap: 3px;
            font-size: 9.5px;
            font-weight: 700;
            color: #fca5a5;
            white-space: nowrap;
        }
        .ss2-daw-rules-wrap .ss2-select {
            width: auto;
            font-size: 9.5px;
            padding: 1px 4px;
        }

        /* Lyrics-input section picker modal (Order % titles → Lyrics input) */
        .ss2-lyrics-modal-overlay {
            position: fixed;
            inset: 0;
            background: rgba(8, 10, 15, 0.78);
            backdrop-filter: blur(3px);
            z-index: 10070;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 18px;
            font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
            color: #e2e8f0;
        }
        .ss2-lyrics-modal {
            width: min(520px, 94vw);
            max-height: min(620px, 86vh);
            display: flex;
            flex-direction: column;
            gap: 8px;
            background: #141720;
            border: 1px solid #4b5563;
            border-left: 3px solid #f472b6;
            border-radius: 8px;
            padding: 12px;
            box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6);
            font-size: 12px;
        }
        .ss2-lyrics-modal-title { font-weight: 700; color: #f9a8d4; }
        .ss2-lyrics-modal-hint { color: #94a3b8; font-size: 11px; line-height: 1.35; }
        .ss2-lyrics-modal-list {
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 4px;
            padding: 6px;
            background: #0f1218;
            border: 1px solid #2c3448;
            border-radius: 5px;
            min-height: 60px;
        }
        .ss2-lyrics-modal-row {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 2px 4px;
            border-radius: 4px;
            cursor: pointer;
        }
        .ss2-lyrics-modal-row:hover { background: #1b2130; }
        .ss2-lyrics-modal-row span { color: #f1f5f9; font-family: ui-monospace, monospace; font-size: 11px; }
        .ss2-lyrics-modal-status { font-size: 11px; font-weight: 600; }
        .ss2-lyrics-modal-footer {
            display: flex;
            justify-content: flex-end;
            gap: 6px;
            margin-top: 2px;
        }

        /* Import / Export ABC + Import MIDI modals */
        .ss2-import-modal {
            width: min(720px, 96vw);
            border-left-color: #38bdf8;
        }
        .ss2-import-modal .ss2-lyrics-modal-title { color: #7dd3fc; }
        .ss2-import-section {
            display: flex;
            flex-direction: column;
            gap: 5px;
            padding: 6px;
            background: #0f1218;
            border: 1px solid #2c3448;
            border-radius: 5px;
        }
        .ss2-import-section-title {
            font-size: 10px;
            font-weight: 700;
            color: #93c5fd;
            text-transform: uppercase;
            letter-spacing: 0.3px;
        }
        .ss2-import-check {
            display: flex;
            align-items: center;
            gap: 5px;
            cursor: pointer;
            color: #e2e8f0;
            font-size: 11px;
        }
        .ss2-import-radio-row {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            align-items: center;
        }
        .ss2-import-radio-row label {
            display: flex;
            align-items: center;
            gap: 4px;
            cursor: pointer;
            color: #cbd5e1;
            font-size: 11px;
        }
        .ss2-import-radio-note {
            color: #94a3b8;
            font-size: 10px;
        }
        .ss2-import-mode-opt {
            display: flex;
            align-items: flex-start;
            gap: 5px;
            cursor: pointer;
            color: #cbd5e1;
            font-size: 11px;
            line-height: 1.35;
        }
        .ss2-import-mode-opt strong { color: #e2e8f0; }
        .ss2-midi-track-list {
            display: flex;
            flex-direction: column;
            gap: 3px;
            max-height: 240px;
            overflow-y: auto;
            padding: 4px;
            background: #0b0e14;
            border: 1px solid #2c3448;
            border-radius: 5px;
        }
        .ss2-midi-track-row {
            display: grid;
            grid-template-columns: 18px minmax(110px, 1fr) minmax(150px, 1.25fr) 115px;
            gap: 6px;
            align-items: center;
            padding: 3px 4px;
            border-radius: 4px;
            font-size: 11px;
        }
        .ss2-midi-track-row:hover { background: #1b2130; }
        .ss2-midi-track-name {
            color: #f1f5f9;
            font-weight: 600;
            overflow-wrap: anywhere;
        }
        .ss2-midi-track-meta {
            color: #94a3b8;
            font-size: 10px;
            line-height: 1.25;
            overflow-wrap: anywhere;
        }
        .ss2-midi-track-row .ss2-select {
            width: 100%;
            font-size: 10px;
            padding: 1px 3px;
        }
        .ss2-split-editor {
            display: flex;
            flex-direction: column;
            gap: 5px;
            padding-top: 4px;
            border-top: 1px dashed #2c3448;
        }
        .ss2-split-palette {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
        }
        .ss2-split-pal-btn {
            background: #1a202e;
            border: 1px solid #3a4154;
            border-radius: 999px;
            color: #e2e8f0;
            font-size: 10px;
            font-weight: 600;
            padding: 1px 7px;
            cursor: pointer;
        }
        .ss2-split-pal-btn:hover { background: #263047; }
        .ss2-split-seq {
            display: flex;
            flex-direction: column;
            gap: 3px;
            max-height: 170px;
            overflow-y: auto;
            padding: 4px;
            background: #0b0e14;
            border: 1px solid #2c3448;
            border-radius: 5px;
        }
        .ss2-split-seq-row {
            display: flex;
            align-items: center;
            gap: 4px;
            font-size: 11px;
            color: #f1f5f9;
        }
        .ss2-split-seq-idx {
            color: #64748b;
            width: 18px;
            text-align: right;
            font-variant-numeric: tabular-nums;
        }
        .ss2-split-seq-chip {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 1px 6px;
            border-radius: 999px;
            border: 1px solid #3a4154;
            background: #151b27;
        }
        .ss2-split-seq-chip .dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            display: inline-block;
        }
        .ss2-split-mini-btn {
            background: #1a202e;
            border: 1px solid #3a4154;
            color: #cbd5e1;
            border-radius: 3px;
            padding: 0 4px;
            font-size: 10px;
            cursor: pointer;
        }
        .ss2-split-mini-btn:hover { background: #263047; }
        .ss2-split-mini-btn:disabled { opacity: 0.35; cursor: default; }
        .ss2-export-name {
            font-family: ui-monospace, monospace;
            color: #7dd3fc;
            font-size: 11px;
            overflow-wrap: anywhere;
        }

        /* Parameters panel */
        .ss2-param-groups {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 6px;
            margin-top: 3px;
        }
        .ss2-param-group {
            background: #141720;
            border: 1px solid #2a3040;
            border-left-width: 3px;
            border-radius: 5px;
            padding: 5px 6px;
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        .ss2-param-group-title {
            font-size: 10px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.4px;
            margin-bottom: 1px;
        }
        .ss2-param-subgrid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
            gap: 4px;
        }
        .ss2-field { display: flex; flex-direction: column; gap: 2px; }
        .ss2-field label {
            font-size: 10px;
            color: #94a3b8;
            display: flex;
            align-items: center;
            justify-content: space-between;
        }
        .ss2-help { color: #60a5fa; cursor: help; font-weight: 700; }

        /* Inputs & textareas */
        .ss2-input, .ss2-select {
            background: #111318;
            color: #f1f5f9;
            border: 1px solid #33394b;
            border-radius: 4px;
            padding: 2px 5px;
            font-size: 11px;
            width: 100%;
        }
        .ss2-input, .ss2-textarea {
            user-select: text;
            -webkit-user-select: text;
            -moz-user-select: text;
        }
        .ss2-textarea {
            width: 100%;
            min-height: 96px;
            background: #0d0f14;
            color: #a5f3fc;
            border: 1px solid #2d3240;
            border-radius: 4px;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 10px;
            padding: 5px 6px;
            resize: vertical;
        }
        .ss2-main-abc-textarea {
            min-height: 150px;
            height: 170px;
            max-height: 380px;
        }
        .ss2-append-abc-textarea {
            min-height: 96px;
            height: 120px;
            max-height: 320px;
        }
        .ss2-abc-source-block + .ss2-abc-source-block {
            margin-top: 6px;
            padding-top: 6px;
            border-top: 1px dashed #2d3240;
        }
        .ss2-abc-source-title {
            font-size: 10px;
            font-weight: 700;
            color: #fbbf24;
            margin: 1px 0 3px;
            letter-spacing: 0.2px;
        }
        .ss2-abc-main-actions {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 6px;
            margin-top: 5px;
        }
        .ss2-abc-main-status {
            font-size: 10px;
            color: #94a3b8;
            line-height: 1.35;
            flex: 1 1 180px;
            min-width: 0;
        }

        /* Global Seed for Remix % row */
        .ss2-seed-row { align-items: center; }
        .ss2-seed-lbl {
            color: #fde047;
            font-weight: 600;
            white-space: nowrap;
        }
        .ss2-seed-input {
            width: 170px;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11px;
        }
        .ss2-seed-mode-select {
            width: auto;
            min-width: 96px;
        }
        .ss2-seed-dice {
            height: 20px;
            padding: 1px 6px;
            font-size: 12px;
            line-height: 16px;
        }

        /* Cache for audio_abc_main drawer */
        .ss2-cache-options {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
        }
        .ss2-cache-opt {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 3px 8px;
            background: #141722;
            border: 1px solid #282f42;
            border-radius: 5px;
            font-size: 10px;
            color: #cbd5e1;
            cursor: pointer;
        }
        .ss2-cache-opt input[type="radio"] {
            accent-color: #2dd4bf;
            margin: 0;
            cursor: pointer;
        }
        .ss2-cache-opt:has(input:checked) {
            border-color: #14b8a6;
            background: #0f2a2a;
            color: #99f6e4;
        }
        .ss2-cache-hint {
            margin-top: 4px;
            font-size: 9.5px;
            color: #64748b;
            line-height: 1.35;
        }
        .ss2-cache-footer {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            margin-top: 5px;
        }
        .ss2-cache-count {
            font-size: 10px;
            color: #94a3b8;
        }
        /* Source Sections Pool */
        .ss2-daw-poolbox {
            padding: 5px 7px;
            margin-bottom: 6px;
            background: #151824;
            border: 1px solid #2a3042;
            border-radius: 5px;
        }
        .ss2-pool { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
        .ss2-pool-chip {
            border: 1px solid #343b4e;
            border-left-width: 4px;
            border-radius: 5px;
            padding: 2px 6px;
            display: flex;
            align-items: center;
            gap: 5px;
            font-size: 10px;
            color: #f1f5f9;
        }
        .ss2-src-tag {
            font-weight: 700;
            font-size: 9px;
            padding: 1px 4px;
            border-radius: 3px;
            background: rgba(15, 23, 42, 0.72);
            color: #e2e8f0;
            text-transform: uppercase;
        }

        .ss2-timeline {
            display: flex;
            flex-wrap: wrap;
            gap: 7px;
            min-height: 92px;
            align-items: flex-start;
        }
        .ss2-clip {
            width: 230px;
            background: #1f2430;
            border: 1px solid #363e52;
            border-top-width: 4px;
            border-radius: 6px;
            padding: 6px;
            display: flex;
            flex-direction: column;
            gap: 5px;
            transition: transform 0.1s ease, box-shadow 0.1s ease;
        }
        .ss2-clip.selected-clip { border-color: #38bdf8; background: #1d2638; }
        .ss2-clip.active-play { box-shadow: 0 0 0 2px #4ade80; }
        .ss2-clip.drag-over { box-shadow: 0 0 0 2px #38bdf8; }
        .ss2-clip-top { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
        .ss2-clip-check { cursor: pointer; accent-color: #38bdf8; margin: 0; }
        .ss2-sel-order {
            background: #0284c7;
            color: #fff;
            border-radius: 3px;
            padding: 0 4px;
            font-size: 9px;
            font-weight: 700;
            line-height: 15px;
            flex-shrink: 0;
        }
        .ss2-clip-meta {
            font-size: 10px;
            color: #94a3b8;
            display: flex;
            justify-content: space-between;
        }
        .ss2-pianoroll {
            width: 100%;
            height: 46px;
            background: #0f1219;
            border: 1px solid #2b3142;
            border-radius: 4px;
            display: block;
            cursor: pointer;
        }
        .ss2-pianoroll:hover { border-color: #8b5cf6; }
        .ss2-chords-strip {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 10px;
            color: #cbd5e1;
            background: #151821;
            border-radius: 4px;
            padding: 3px 5px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .ss2-clip-controls { display: flex; flex-wrap: wrap; gap: 3px; align-items: center; }
        .ss2-clip-sliders {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 4px;
            font-size: 10px;
            color: #94a3b8;
        }
        .ss2-split-box {
            background: #12151d;
            border: 1px dashed #475569;
            border-radius: 4px;
            padding: 4px;
            display: flex;
            flex-wrap: wrap;
            gap: 3px;
            align-items: center;
        }
        .ss2-split-bar { background: #1e293b; padding: 2px 4px; border-radius: 3px; font-size: 9px; color: #cbd5e1; }
        .ss2-split-cut {
            background: #334155;
            color: #f8fafc;
            border: none;
            border-radius: 3px;
            padding: 1px 4px;
            font-size: 9px;
            cursor: pointer;
        }
        .ss2-split-cut:hover { background: #ef4444; }
    `;
    document.head.appendChild(style);
}