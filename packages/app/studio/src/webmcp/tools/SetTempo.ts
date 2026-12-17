import {z} from "zod"
import {isDefined, panic} from "@opendaw/lib-std"
import type {Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"

export const SetTempoInput = z.object({
    bpm: z.number().min(30).max(1000).optional(),
    timeSignature: z.string().regex(/^\d{1,2}\/\d{1,2}$/).optional().describe("e.g. 4/4, 3/4, 12/8")
})

export type SetTempoArgs = z.infer<typeof SetTempoInput>

export namespace SetTempo {
    export const apply = (project: Project, {bpm, timeSignature}: SetTempoArgs): { bpm: number, signature: string } => {
        if (!isDefined(bpm) && !isDefined(timeSignature)) {return panic("Pass 'bpm' or 'timeSignature'")}
        if (isDefined(bpm)) {project.bpm = bpm}
        if (isDefined(timeSignature)) {
            const [numerator, denominator] = timeSignature.split("/").map(Number)
            project.timeSignature = {numerator, denominator}
        }
        const {numerator, denominator} = project.timeSignature
        return {bpm: project.bpm, signature: `${numerator}/${denominator}`}
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "set_tempo",
        description: "Set the project tempo (bpm) and/or time signature. Positions in bars follow the new signature. One call is one undo step.",
        readOnly: false,
        input: SetTempoInput,
        run: (args: SetTempoArgs) => host.edit(project => apply(project, args))
    })
}
