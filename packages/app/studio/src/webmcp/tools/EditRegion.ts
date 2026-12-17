import {z} from "zod"
import {isDefined, Optional, panic} from "@opendaw/lib-std"
import type {NoteRegion, Project, TimeSignature} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {Lookup} from "../Lookup"
import {RegionSummary, Summary} from "../Summary"
import {Units} from "../Units"

export const EditRegionInput = z.object({
    region: z.string().min(1).describe("Note region id from get_project_state or add_notes"),
    action: z.enum(["move", "resize", "duplicate", "set", "delete"]).describe(
        "move = start at `bar`, resize = make it `bars` long (its notes repeat every `loopBars`), " +
        "duplicate = place `count` copies back to back from `bar`, set = change `mute` or `label`, delete = remove the region"),
    bar: z.number().min(1).optional().describe("For move: new start bar (1-based). For duplicate: start of the first copy, default right after the region"),
    bars: z.number().positive().optional().describe("For resize: new length in bars"),
    loopBars: z.number().positive().optional().describe("For resize: length in bars of the note content that repeats. Default: unchanged"),
    count: z.int().min(1).max(64).default(1).describe("For duplicate: number of copies"),
    linked: z.boolean().default(false).describe("For duplicate: copies share the original's notes, so editing one edits all"),
    mute: z.boolean().optional().describe("For set"),
    label: z.string().optional().describe("For set")
})

export type EditRegionArgs = z.infer<typeof EditRegionInput>

export type EditRegionResult = {
    action: EditRegionArgs["action"], region?: RegionSummary, copies?: ReadonlyArray<RegionSummary>, deleted?: string
}

export namespace EditRegion {
    const required = <T>(value: Optional<T>, action: string, name: string): T =>
        isDefined(value) ? value : panic(`action '${action}' needs '${name}'`)

    const assertFree = (region: NoteRegion, from: number, to: number, signature: TimeSignature): void => {
        const blocker = region.track.regions
            .find(other => other.uuid !== region.uuid && other.position < to && other.complete > from)
        if (isDefined(blocker)) {
            return panic(`Bar ${Units.pulsesToBar(from, signature)} to ${Units.pulsesToBar(to, signature)} overlaps region ${blocker.uuid} ` +
                `(bar ${Units.pulsesToBar(blocker.position, signature)}, ${Units.pulsesToBars(blocker.duration, signature)} bars) on the same track. Nothing was changed.`)
        }
    }

    const duplicate = (region: NoteRegion, position: number, linked: boolean): NoteRegion => {
        const {duration, loopDuration, loopOffset, mute, label, hue, groove} = region
        const props = {position, duration, loopDuration, loopOffset, mute, label, hue}
        const copy = region.track.addRegion(linked ? {...props, mirror: region} : props)
        copy.groove = groove
        if (!linked) {
            copy.addEvents(region.events.map(({position, duration, pitch, velocity, cents, playCount, playCurve, chance}) =>
                ({position, duration, pitch, velocity, cents, playCount, playCurve, chance})))
        }
        return copy
    }

    export const apply = (project: Project, args: EditRegionArgs): EditRegionResult => {
        const signature = project.timeSignature
        const barLength = Units.barLength(signature)
        const {region} = Lookup.noteRegion(project, args.region)
        const {action} = args
        if (action === "delete") {
            region.remove()
            return {action, deleted: args.region}
        }
        if (action === "duplicate") {
            const start = isDefined(args.bar) ? Units.barToPulses(args.bar, signature) : region.complete
            assertFree(region, start, start + region.duration * args.count, signature)
            const copies = Array.from({length: args.count}, (_, index) => duplicate(region, start + index * region.duration, args.linked))
            return {action, region: Summary.ofNoteRegion(region, signature), copies: copies.map(copy => Summary.ofNoteRegion(copy, signature))}
        }
        if (action === "move") {
            const position = Units.barToPulses(required(args.bar, action, "bar"), signature)
            assertFree(region, position, position + region.duration, signature)
            region.position = position
        } else if (action === "resize") {
            const duration = Math.max(1, Math.round(required(args.bars, action, "bars") * barLength))
            assertFree(region, region.position, region.position + duration, signature)
            region.duration = duration
            if (isDefined(args.loopBars)) {region.loopDuration = Math.max(1, Math.round(args.loopBars * barLength))}
        } else {
            if (!isDefined(args.mute) && !isDefined(args.label)) {return panic("action 'set' needs 'mute' or 'label'")}
            if (isDefined(args.mute)) {region.mute = args.mute}
            if (isDefined(args.label)) {region.label = args.label}
        }
        return {action, region: Summary.ofNoteRegion(region, signature)}
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "edit_region",
        description: "Arrange an existing note region: move it, resize it, duplicate it along the timeline, mute or label it, or delete it. " +
            "Positions and lengths are in bars. A region longer than its loop length repeats its notes. " +
            "A move, resize or duplicate that would overlap another region on the same track fails without changing anything. One call is one undo step.",
        readOnly: false,
        input: EditRegionInput,
        run: (args: EditRegionArgs) => host.edit(project => apply(project, args))
    })
}
