import {z} from "zod"
import {int, isDefined, Nullable, panic} from "@opendaw/lib-std"
import type {InstrumentAudioUnit, Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {DrumKit} from "../DrumKit"
import {RegionSummary, Summary} from "../Summary"
import {Units} from "../Units"

export const AddDrumsInput = z.object({
    track: z.string().min(1).default("Drums")
        .describe("Drum unit label or id. A Playfield drum machine with the stock 808/909 kit is created if no unit matches"),
    bar: z.int().min(1).default(1).describe("Bar (1-based) where the region starts"),
    bars: z.int().min(1).max(512).default(1).describe("Region length in bars. The pattern repeats to fill it"),
    stepsPerBar: z.int().min(1).max(64).default(16).describe("Grid resolution: 16 = sixteenth notes in 4/4, 12 = triplet eighths"),
    lanes: z.record(z.string(), z.string().regex(/^[xX.\-|\s]+$/)).describe(
        `Pad name or MIDI note -> step string, one character per step: x = hit, X = accent, . or - = rest; | and spaces are ignored. ` +
        `A string longer than one bar makes a multi-bar pattern. Pads: ${DrumKit.PadNames.join(", ")}. ` +
        `Example: {"kick": "x...x...x...x...", "hatClosed": "x.x.x.x.x.x.x.x."}`),
    velocity: z.number().min(0).max(127).default(0.75).describe("Velocity of x hits: 0..1 or 1..127. X is always full velocity"),
    replace: z.boolean().default(false).describe("Delete the unit's existing regions that overlap the new one first")
})

export type AddDrumsArgs = z.infer<typeof AddDrumsInput>

export type AddDrumsResult = {
    unit: { id: string, label: string, created: boolean }, region: RegionSummary, patternBars: number, hits: number
}

export namespace AddDrums {
    const findUnit = (project: Project, track: string): Nullable<InstrumentAudioUnit> =>
        project.instrumentUnits.find(unit => unit.uuid === track)
        ?? project.instrumentUnits.find(unit => unit.label.toLowerCase() === track.toLowerCase())
        ?? null

    const resolveNote = (lane: string): int => {
        const pad = DrumKit.Pads.find(pad => pad.name.toLowerCase() === lane.toLowerCase())
        if (isDefined(pad)) {return pad.note}
        if (/^\d+$/.test(lane) && Number(lane) <= 127) {return Number(lane)}
        return panic(`Unknown pad '${lane}'. Use one of ${DrumKit.PadNames.join(", ")} or a MIDI note`)
    }

    export const apply = (project: Project, args: AddDrumsArgs): AddDrumsResult => {
        const signature = project.timeSignature
        const barLength = Units.barLength(signature)
        const lanes = Object.entries(args.lanes).map(([lane, steps]) => ({note: resolveNote(lane), steps: steps.replace(/[|\s]/g, "")}))
        if (lanes.length === 0) {return panic("'lanes' needs at least one pad")}
        const patternSteps = Math.max(...lanes.map(lane => lane.steps.length))
        const patternBars = Math.ceil(patternSteps / args.stepsPerBar)
        const stepLength = barLength / args.stepsPerBar
        const existing = findUnit(project, args.track)
        if (isDefined(existing) && existing.instrument.key !== "Playfield") {
            return panic(`'${existing.label}' is a ${existing.instrument.key}, not a Playfield drum machine`)
        }
        if (!isDefined(existing) && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(args.track)) {return panic(`No unit with id ${args.track}`)}
        const unit = existing ?? (() => {
            const created = project.addInstrumentUnit("Playfield", {label: args.track})
            if (created.instrument.key !== "Playfield") {return panic("Could not create a Playfield")}
            const playfield = created.instrument
            DrumKit.Pads.forEach(({note, sample, exclude}) => playfield.addSample(sample, {note, exclude}))
            return created
        })()
        const position = Units.barToPulses(args.bar, signature)
        const duration = args.bars * barLength
        const track = unit.noteTracks[0] ?? unit.addNoteTrack()
        if (args.replace) {
            track.regions.filter(region => region.position < position + duration && region.complete > position)
                .forEach(region => region.remove())
        }
        const region = track.addRegion({position, duration, loopDuration: Math.min(duration, patternBars * barLength)})
        const velocity = Units.toVelocity(args.velocity)
        const events = lanes.flatMap(({note, steps}) => [...steps].flatMap((step, index) =>
            step === "x" || step === "X"
                ? [{pitch: note, position: Math.round(index * stepLength), duration: Math.max(1, Math.round(stepLength)), velocity: step === "X" ? 1.0 : velocity}]
                : []))
        region.addEvents(events)
        return {
            unit: {id: unit.uuid, label: unit.label, created: !isDefined(existing)},
            region: Summary.ofNoteRegion(region, signature), patternBars, hits: events.length
        }
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "add_drums",
        description: "Write a step-sequenced drum pattern onto a drum machine track (creates a Playfield with a stock 808/909 kit if needed). " +
            "Each lane is a pad and a step string; the pattern loops to fill `bars`. " +
            "Fails if the region would overlap one on the track, unless `replace` is set. One call is one undo step.",
        readOnly: false,
        input: AddDrumsInput,
        run: (args: AddDrumsArgs) => host.edit(project => apply(project, args))
    })
}
