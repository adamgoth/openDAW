import {z} from "zod"
import {int, isDefined, Nullable, panic} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {ControlType, MidiFile} from "@opendaw/lib-midi"
import type {InstrumentAudioUnit, NoteEventProps, Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {NoteInstruments} from "./AddNotes"
import {RegionSummary, Summary} from "../Summary"
import {Units} from "../Units"

export const ImportMidiInput = z.object({
    url: z.url().describe("Address the page can fetch the .mid file from, e.g. a local server with CORS enabled"),
    track: z.string().min(1).describe("Label of the instrument unit to import into. Created if missing"),
    instrument: z.enum(NoteInstruments).default("Vaporisateur").describe("Instrument for a newly created unit"),
    bar: z.int().min(1).default(1).describe("Bar (1-based) where the file's time zero lands"),
    setTempo: z.boolean().default(false).describe("Set the project tempo to the file's first tempo")
})

export type ImportMidiArgs = z.infer<typeof ImportMidiInput>

export type MidiNotes = { notes: ReadonlyArray<NoteEventProps>, end: number, bpm: Nullable<number> }

export type ImportMidiResult = {
    unit: { id: string, label: string, created: boolean }, region: RegionSummary, notes: number, fileBpm: Nullable<number>, projectBpm: number
}

export namespace ImportMidi {
    // MetaType.SET_TEMPO, a const enum that isolatedModules cannot read
    const SetTempo = 0x51

    export const decode = (buffer: ArrayBuffer): MidiNotes => {
        const format = MidiFile.decoder(buffer).decode()
        const toPulses = (ticks: int) => Math.round(ticks / format.timeDivision * PPQN.Quarter)
        const notes: Array<NoteEventProps> = []
        let bpm: Nullable<number> = null
        let end = 0
        for (const track of format.tracks) {
            const tempo = track.metaEvents.find(event => Number(event.type) === SetTempo)
            if (!isDefined(bpm) && isDefined(tempo) && typeof tempo.value === "number") {bpm = tempo.value}
            track.controlEvents.forEach((_, events) => {
                const open = new Map<int, { position: number, velocity: number }>()
                for (const event of events) {
                    const position = toPulses(event.ticks)
                    const isOn = event.type === ControlType.NOTE_ON && event.param1 > 0
                    const isOff = event.type === ControlType.NOTE_OFF || (event.type === ControlType.NOTE_ON && event.param1 === 0)
                    if (isOn) {
                        open.set(event.param0, {position, velocity: event.param1 / 127.0})
                    } else if (isOff) {
                        const started = open.get(event.param0)
                        if (!isDefined(started)) {continue}
                        open.delete(event.param0)
                        const duration = Math.max(1, position - started.position)
                        notes.push({pitch: event.param0, position: started.position, duration, velocity: started.velocity})
                        end = Math.max(end, started.position + duration)
                    }
                }
            })
        }
        return {notes, end, bpm}
    }

    const findUnit = (project: Project, track: string): Nullable<InstrumentAudioUnit> =>
        project.instrumentUnits.find(unit => unit.uuid === track)
        ?? project.instrumentUnits.find(unit => unit.label.toLowerCase() === track.toLowerCase())
        ?? null

    export const apply = (project: Project, args: ImportMidiArgs, {notes, end, bpm}: MidiNotes): ImportMidiResult => {
        if (notes.length === 0) {return panic("The MIDI file holds no notes")}
        if (args.setTempo && isDefined(bpm)) {project.bpm = bpm}
        const signature = project.timeSignature
        const barLength = Units.barLength(signature)
        const existing = findUnit(project, args.track)
        const unit = existing ?? project.addInstrumentUnit(args.instrument, {label: args.track})
        if (unit.noteTracks.length === 0) {return panic(`'${unit.label}' (${unit.instrument.key}) does not play notes`)}
        const position = Units.barToPulses(args.bar, signature)
        const duration = Math.max(1, Math.ceil(end / barLength)) * barLength
        const track = unit.noteTracks.find(lane => lane.regions.every(region => region.complete <= position || region.position >= position + duration))
            ?? unit.addNoteTrack()
        const region = track.addRegion({position, duration})
        region.addEvents(notes)
        return {
            unit: {id: unit.uuid, label: unit.label, created: !isDefined(existing)},
            region: Summary.ofNoteRegion(region, signature), notes: notes.length, fileBpm: bpm, projectBpm: project.bpm
        }
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "import_midi",
        description: "Fetch a standard MIDI file from a URL and import all of its notes as one region on an instrument unit. " +
            "Positions follow the file's beats, so set the project tempo to the file's tempo (setTempo) to keep the original timing. " +
            "One call is one undo step.",
        readOnly: false,
        input: ImportMidiInput,
        run: async (args: ImportMidiArgs) => {
            const response = await fetch(args.url)
            if (!response.ok) {return panic(`Fetching ${args.url} failed: ${response.status} ${response.statusText}`)}
            const midi = decode(await response.arrayBuffer())
            return host.edit(project => apply(project, args, midi))
        }
    })
}
