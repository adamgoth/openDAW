# WebMCP tools

Tools that let an agent read and edit the project open in the studio. They are registered on `document.modelContext`
in the dev build only (`boot.ts` installs `WebMcp` when `import.meta.env.DEV`). An agent reaches them through the
WebMCP relay with a visible tab, or through the headless server in `tools/webmcp-server`.

Prototype. Every tool is listed below; keep this file in step with `WebMcp.ts`.

## Conventions

- **Tracks** are instrument units, found by label (case-insensitive) or id. `get_project_state` lists both.
- **Positions**: bars are 1-based. Note times are in beats (quarter notes) from the region start.
- **Velocity**: 0..1, or 1..127 MIDI style. **Pitch**: MIDI number (60 = C4) or a name like `F#3`.
- **Undo**: every editing call is one undo step, applied through `@opendaw/studio-scripting` (`McpHost.edit`). Reading
  tools use `McpHost.read` and change nothing.
- **Errors** come back as a message naming what is wrong and what to call instead.

## Tools

### Reading

| Tool | What it does | Inputs |
|---|---|---|
| `get_project_state` | Tempo, signature, loop, every unit with instrument, volume, mute and solo, its tracks and regions (bar, length, loop length, note count, pitch range), transport state | none |
| `get_region_notes` | Every note of a region as `[pitch, startBeat, durationBeats, velocity]`, sorted by start | `region` |
| `get_instrument` | Every setting of a unit's instrument as path → value, e.g. `lfo.rate`, `release`, `oscillators.0.waveform` | `track` |
| `render` | Offline render of the project. Returns peak dB, RMS dB and RMS dB per bar, never audio. −120 dB is silence | `fromBar`, `bars`, `stems` |

### Writing notes and regions

| Tool | What it does | Inputs |
|---|---|---|
| `add_notes` | Writes notes into a region, creating the unit (Vaporisateur, Tubular or Neon) and the region if needed | `track`, `notes[]`, `instrument`, `region`, `bar`, `lengthBars`, `replace` |
| `add_drums` | Step-sequenced pattern on a Playfield with the stock 808/909 kit. One string per pad (`x` hit, `X` accent, `.` rest), looped to fill `bars` | `lanes`, `track`, `bar`, `bars`, `stepsPerBar`, `velocity`, `replace` |
| `import_midi` | Fetches a `.mid` from a URL (CORS needed) and imports all its notes as one region | `url`, `track`, `instrument`, `bar`, `setTempo` |
| `edit_notes` | Remove, transpose, shift, quantize, or change velocity or length of the notes matching `pitch` / `fromBeat` / `toBeat` | `region`, `action`, filters, `semitones`, `beats`, `grid`, `set`, `scale` |
| `edit_region` | Move, resize (with loop length), duplicate (optionally linked), mute, label or delete a region. Refuses overlaps | `region`, `action`, `bar`, `bars`, `loopBars`, `count`, `linked`, `mute`, `label` |

### Sound and mix

| Tool | What it does | Inputs |
|---|---|---|
| `set_instrument` | Sets instrument settings by path (see `get_instrument`), clamped to each range, and can swap the instrument (Vaporisateur, Neon, Tubular, Cubed) first | `track`, `settings`, `instrument` |
| `set_unit` | Fader volume in dB, panning, mute, solo | `track`, `volumeDb`, `panning`, `mute`, `solo` |
| `set_tempo` | Project bpm and time signature | `bpm`, `timeSignature` |

Instrument notes: waveforms are 0 sine, 1 triangle, 2 saw, 3 square. On Vaporisateur `lfo.targetVolume` is tremolo,
`lfo.targetTune` vibrato and `lfo.targetCutoff` filter modulation. Its LFO rate is in Hz and restarts on every note, so
16th notes are bpm / 15 Hz; `lfo.sync` is stored but has no effect. Korpus cannot be scripted yet, so it cannot be
swapped to.

### Project, playback and files

| Tool | What it does | Inputs |
|---|---|---|
| `history` | Undo or redo steps, or read whether either is possible. Shared with the user's own edits | `action`, `steps` |
| `save_project` | Saves to the browser's project storage, like Cmd+S. A never-saved project needs `name`. Not an undo step | `name` |
| `transport` | Play (optionally from a bar), stop, seek, or read the state | `action`, `bar` |
| `export_midi` | Writes every unit as one multitrack MIDI file (format 1, 960 ticks per beat, lossless) with tempo, signature and track names. Loops are written out, muted regions skipped, muted units kept unless `includeMuted: false`. Playfield drums go to channel 10 with General MIDI notes unless `drums: "keep"` | `fileName`, `includeMuted`, `drums`, `uploadUrl` |

`export_midi` downloads through the browser by default. Some browsers drop downloads that no click started, so an agent
should pass `uploadUrl`: the page `PUT`s the file there, e.g. to a local server with CORS that writes it to disk.

The headless server adds `render_to_file`, which writes the mixdown and stems as WAV files (see
`tools/webmcp-server/README.md`).

## Working with a visible tab

- Editing any module imported by `WebMcp.ts` hot-reloads the page and closes the project. Call `save_project` first,
  then reopen the project from the start page. New files that nothing imports yet do not reload.
- The first call right after a reload can still answer "no project open". Call again.

## Adding a tool

1. Write `tools/<Name>.ts` with a zod input and `McpTool.define`. Edit through `host.edit`, read through `host.read`.
2. Test it in `test/<Name>.test.ts` against a facade project from `ApiImpl.newProject`.
3. Run `npx vitest run src/webmcp/test` and `npx tsc --noEmit -p .` in `packages/app/studio`.
4. Save the project, then register the tool in `WebMcp.ts`.
5. Add it to this README.
