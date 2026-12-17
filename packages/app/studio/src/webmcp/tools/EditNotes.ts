import {z} from "zod"
import {clamp, isDefined, Optional, panic} from "@opendaw/lib-std"
import type {NoteEvent, Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {Lookup} from "../Lookup"
import {Units} from "../Units"

export const EditNotesInput = z.object({
    region: z.string().min(1).describe("Note region id from get_project_state or add_notes"),
    action: z.enum(["remove", "transpose", "shift", "quantize", "velocity", "length"]).describe(
        "remove = delete the notes, transpose = move pitch by `semitones`, shift = move in time by `beats`, " +
        "quantize = snap starts to `grid`, velocity / length = `set` a value or multiply by `scale`"),
    pitch: z.union([z.int().min(0).max(127), z.string().regex(/^[A-Ga-g][#b]?-?\d$/)]).optional()
        .describe("Filter: only notes with this pitch (MIDI number or name like C4)"),
    fromBeat: z.number().min(0).optional().describe("Filter: only notes starting at or after this beat"),
    toBeat: z.number().min(0).optional().describe("Filter: only notes starting before this beat"),
    semitones: z.int().min(-127).max(127).optional().describe("For transpose"),
    beats: z.number().optional().describe("For shift: beats to move by, negative = earlier"),
    grid: z.number().positive().optional().describe("For quantize: grid size in beats (0.25 = sixteenth note)"),
    set: z.number().min(0).optional().describe("For velocity: 0..1 or 1..127. For length: beats"),
    scale: z.number().positive().optional().describe("For velocity and length: multiplier")
})

export type EditNotesArgs = z.infer<typeof EditNotesInput>

export type EditNotesResult = {
    region: string, action: EditNotesArgs["action"], matched: number, changed: number, notes: number, warnings: ReadonlyArray<string>
}

export namespace EditNotes {
    type Edit = (event: NoteEvent) => boolean

    const required = <T>(value: Optional<T>, action: string, name: string): T =>
        isDefined(value) ? value : panic(`action '${action}' needs '${name}'`)

    const setOrScale = ({action, set, scale}: EditNotesArgs): { set: Optional<number>, scale: number } =>
        isDefined(set) || isDefined(scale) ? {set, scale: scale ?? 1.0} : panic(`action '${action}' needs 'set' or 'scale'`)

    const createEdit = (args: EditNotesArgs, warnings: Array<string>): Edit => {
        const {action} = args
        if (action === "remove") {
            return event => {
                event.remove()
                return true
            }
        }
        if (action === "transpose") {
            const semitones = required(args.semitones, action, "semitones")
            let skipped = 0
            return event => {
                const pitch = event.pitch + semitones
                if (pitch < 0 || pitch > 127) {
                    if (skipped++ === 0) {warnings.push("Some notes would leave the MIDI range and were left unchanged")}
                    return false
                }
                event.pitch = pitch
                return true
            }
        }
        if (action === "shift") {
            const pulses = Units.beatsToPulses(required(args.beats, action, "beats"))
            let clamped = 0
            return event => {
                const position = event.position + pulses
                if (position < 0 && clamped++ === 0) {warnings.push("Some notes would start before the region and were moved to beat 0")}
                event.position = Math.max(0, position)
                return true
            }
        }
        if (action === "quantize") {
            const grid = Math.max(1, Units.beatsToPulses(required(args.grid, action, "grid")))
            return event => {
                const position = Math.round(event.position / grid) * grid
                if (position === event.position) {return false}
                event.position = position
                return true
            }
        }
        const {set, scale} = setOrScale(args)
        if (action === "velocity") {
            return event => {
                event.velocity = clamp((isDefined(set) ? Units.toVelocity(set) : event.velocity) * scale, 0.0, 1.0)
                return true
            }
        }
        return event => {
            event.duration = Math.max(1, Math.round((isDefined(set) ? Units.beatsToPulses(set) : event.duration) * scale))
            return true
        }
    }

    export const apply = (project: Project, args: EditNotesArgs): EditNotesResult => {
        const {region} = Lookup.noteRegion(project, args.region)
        const warnings: Array<string> = []
        const pitch = isDefined(args.pitch) ? Units.toPitch(args.pitch) : undefined
        const from = isDefined(args.fromBeat) ? Units.beatsToPulses(args.fromBeat) : 0
        const to = isDefined(args.toBeat) ? Units.beatsToPulses(args.toBeat) : Number.POSITIVE_INFINITY
        const matched = region.events
            .filter(event => (!isDefined(pitch) || event.pitch === pitch) && event.position >= from && event.position < to)
        const edit = createEdit(args, warnings)
        const changed = matched.filter(event => edit(event)).length
        if (matched.length === 0) {warnings.push("No note matched the filter")}
        const beyond = region.events.filter(event => event.position >= region.loopDuration).length
        if (beyond > 0) {warnings.push(`${beyond} note(s) start after the region's loop length and will not play`)}
        return {region: region.uuid, action: args.action, matched: matched.length, changed, notes: region.events.length, warnings}
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "edit_notes",
        description: "Change or delete existing notes of a note region. Pick the notes with the optional filters " +
            "(pitch, fromBeat, toBeat; no filter = every note), then remove, transpose, shift, quantize, or change velocity or length. " +
            "Beats are quarter notes from the region start. One call is one undo step.",
        readOnly: false,
        input: EditNotesInput,
        run: (args: EditNotesArgs) => host.edit(project => apply(project, args))
    })
}
