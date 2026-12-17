import {z} from "zod"
import {isDefined, Nullable, panic} from "@opendaw/lib-std"
import type {InstrumentAudioUnit, NoteRegion, NoteTrack, Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {Units} from "../Units"

export const NoteInstruments = ["Vaporisateur", "Tubular", "Neon"] as const

const Note = z.object({
    pitch: z.union([z.int().min(0).max(127), z.string().regex(/^[A-Ga-g][#b]?-?\d$/)])
        .describe("MIDI note number (60 = middle C) or a note name like C4, F#3, Bb2"),
    start: z.number().min(0).describe("Start in beats (quarter notes) from the region start"),
    duration: z.number().positive().describe("Length in beats (quarter notes)"),
    velocity: z.number().min(0).max(127).default(0.8).describe("0..1, or 1..127 MIDI style")
})

export const AddNotesInput = z.object({
    track: z.string().min(1).describe("Instrument unit label or id. A new unit with this label is created if no unit matches"),
    instrument: z.enum(NoteInstruments).default("Vaporisateur")
        .describe("Instrument for a newly created unit: Vaporisateur = subtractive synth, Tubular = 6-op FM (keys, bells), Neon = CZ-style synth"),
    region: z.string().optional().describe("Id of an existing note region to write into. Omit to create a new region at `bar`"),
    bar: z.int().min(1).default(1).describe("Bar (1-based) where a new region starts"),
    lengthBars: z.number().min(0.25).optional().describe("Length of a new region in bars. Default: fits the notes, rounded up to whole bars"),
    replace: z.boolean().default(false).describe("Remove the region's existing notes first"),
    notes: z.array(Note).min(1).max(2048)
})

export type AddNotesArgs = z.infer<typeof AddNotesInput>

export type AddNotesResult = {
    unit: { id: string, label: string, created: boolean }
    region: { id: string, bar: number, bars: number, created: boolean }
    notesAdded: number
    warnings: ReadonlyArray<string>
}

export namespace AddNotes {
    const findUnit = (project: Project, track: string): Nullable<InstrumentAudioUnit> =>
        project.instrumentUnits.find(unit => unit.uuid === track)
        ?? project.instrumentUnits.find(unit => unit.label.toLowerCase() === track.toLowerCase())
        ?? null
    const findRegion = (unit: InstrumentAudioUnit, id: string): Nullable<NoteRegion> =>
        unit.noteTracks.flatMap(track => track.regions).find(region => region.uuid === id) ?? null
    const isFree = (track: NoteTrack, from: number, to: number): boolean =>
        track.regions.every(region => region.complete <= from || region.position >= to)

    export const apply = (project: Project, args: AddNotesArgs): AddNotesResult => {
        const signature = project.timeSignature
        const warnings: Array<string> = []
        const existing = findUnit(project, args.track)
        if (!isDefined(existing) && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(args.track)) {return panic(`No instrument unit with id ${args.track}`)}
        const unit = existing ?? project.addInstrumentUnit(args.instrument, {label: args.track})
        if (unit.noteTracks.length === 0) {return panic(`'${unit.label}' (${unit.instrument.key}) does not play notes`)}
        const events = args.notes.map(note => ({
            pitch: Units.toPitch(note.pitch),
            position: Units.beatsToPulses(note.start),
            duration: Math.max(1, Units.beatsToPulses(note.duration)),
            velocity: Units.toVelocity(note.velocity)
        }))
        const end = Math.max(...events.map(event => event.position + event.duration))
        const region: NoteRegion = (() => {
            if (isDefined(args.region)) {
                return findRegion(unit, args.region) ?? panic(`No note region ${args.region} on '${unit.label}'`)
            }
            const barLength = Units.barLength(signature)
            const position = Units.barToPulses(args.bar, signature)
            const duration = isDefined(args.lengthBars)
                ? Math.round(args.lengthBars * barLength)
                : Math.max(1, Math.ceil(end / barLength)) * barLength
            const track = unit.noteTracks.find(track => isFree(track, position, position + duration)) ?? unit.addNoteTrack()
            return track.addRegion({position, duration})
        })()
        if (args.replace) {region.clearEvents()}
        region.addEvents(events)
        const beyond = events.filter(event => event.position >= region.loopDuration).length
        if (beyond > 0) {warnings.push(`${beyond} note(s) start after the region's loop length and will not play`)}
        return {
            unit: {id: unit.uuid, label: unit.label, created: !isDefined(existing)},
            region: {
                id: region.uuid, bar: Units.pulsesToBar(region.position, signature),
                bars: Units.pulsesToBars(region.duration, signature), created: !isDefined(args.region)
            },
            notesAdded: events.length,
            warnings
        }
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "add_notes",
        description: "Write notes into a note region of an instrument unit (a track in the arrangement). " +
            "Creates the unit (by label) and the region if needed. Times are in beats (quarter notes) relative to the region start. " +
            "One call is one undo step. Returns the unit and region ids for follow-up calls.",
        readOnly: false,
        input: AddNotesInput,
        run: (args: AddNotesArgs) => host.edit(project => apply(project, args))
    })
}
