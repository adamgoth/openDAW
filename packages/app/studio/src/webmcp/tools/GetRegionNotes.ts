import {z} from "zod"
import type {Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {Lookup} from "../Lookup"
import {Units} from "../Units"

export const GetRegionNotesInput = z.object({
    region: z.string().min(1).describe("Note region id from get_project_state or add_notes")
})

export type GetRegionNotesArgs = z.infer<typeof GetRegionNotesInput>

export type NoteTuple = readonly [pitch: number, startBeat: number, durationBeats: number, velocity: number]

export type RegionNotes = {
    region: string, unit: string, bar: number, bars: number, loopBars: number, format: string, notes: ReadonlyArray<NoteTuple>
}

export namespace GetRegionNotes {
    export const Format = "[pitch, startBeat, durationBeats, velocity]"

    export const read = (project: Project, args: GetRegionNotesArgs): RegionNotes => {
        const signature = project.timeSignature
        const {unit, region} = Lookup.noteRegion(project, args.region)
        return {
            region: region.uuid, unit: unit.label,
            bar: Units.pulsesToBar(region.position, signature),
            bars: Units.pulsesToBars(region.duration, signature),
            loopBars: Units.pulsesToBars(region.loopDuration, signature),
            format: Format,
            notes: region.events.map(event => [
                event.pitch, Units.pulsesToBeats(event.position), Units.pulsesToBeats(event.duration), Units.round(event.velocity)
            ])
        }
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "get_region_notes",
        description: "List every note of a note region as [pitch, startBeat, durationBeats, velocity] tuples, sorted by start. " +
            "Pitch is a MIDI number (60 = C4), beats are quarter notes from the region start, velocity is 0..1.",
        readOnly: true,
        input: GetRegionNotesInput,
        run: (args: GetRegionNotesArgs) => host.read(project => read(project, args))
    })
}
