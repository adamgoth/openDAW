import {z} from "zod"
import {isDefined, panic} from "@opendaw/lib-std"
import type {AnyAudioUnit, Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {Summary, UnitSummary} from "../Summary"

export const SetUnitInput = z.object({
    track: z.string().min(1).describe("Unit label or id"),
    volumeDb: z.number().min(-96).max(12).optional().describe("Fader level in dB, 0 = unity"),
    panning: z.number().min(-1).max(1).optional().describe("-1 = left, 0 = center, 1 = right"),
    mute: z.boolean().optional(),
    solo: z.boolean().optional()
})

export type SetUnitArgs = z.infer<typeof SetUnitInput>

export namespace SetUnit {
    const findUnit = (project: Project, track: string): AnyAudioUnit =>
        project.audioUnits.find(unit => unit.uuid === track)
        ?? project.audioUnits.find(unit => unit.label.toLowerCase() === track.toLowerCase())
        ?? panic(`No unit '${track}'. Call get_project_state for labels and ids.`)

    export const apply = (project: Project, {track, volumeDb, panning, mute, solo}: SetUnitArgs): UnitSummary => {
        if (![volumeDb, panning, mute, solo].some(isDefined)) {return panic("Pass at least one of volumeDb, panning, mute, solo")}
        const unit = findUnit(project, track)
        if (isDefined(volumeDb)) {unit.volume = volumeDb}
        if (isDefined(panning)) {unit.panning = panning}
        if (isDefined(mute)) {unit.mute = mute}
        if (isDefined(solo)) {unit.solo = solo}
        return Summary.ofUnit(unit, project.timeSignature)
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "set_unit",
        description: "Mix a unit (track): set its fader volume in dB, panning, mute or solo. Use render to check levels afterwards. One call is one undo step.",
        readOnly: false,
        input: SetUnitInput,
        run: (args: SetUnitArgs) => host.edit(project => apply(project, args))
    })
}
