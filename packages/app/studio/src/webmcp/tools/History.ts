import {z} from "zod"
import {StudioService} from "@/service/StudioService"
import {McpTool} from "../McpTool"

export const HistoryInput = z.object({
    action: z.enum(["undo", "redo", "state"]),
    steps: z.int().min(1).max(20).default(1).describe("How many steps to undo or redo")
})

export type HistoryArgs = z.infer<typeof HistoryInput>

export type HistoryResult = { action: HistoryArgs["action"], steps: number, canUndo: boolean, canRedo: boolean }

export namespace History {
    export const tool = (service: StudioService): McpTool => McpTool.define({
        name: "history",
        description: "Undo or redo edits of the open project, or read whether undo and redo are possible. " +
            "Each mutating tool call is one step. The history is shared with the user, so undo also reverts their manual edits.",
        readOnly: false,
        input: HistoryInput,
        run: async ({action, steps}: HistoryArgs): Promise<HistoryResult> => {
            const {editing} = service.optProject.unwrap("No project open")
            let done = 0
            if (action !== "state") {
                while (done < steps && (action === "undo" ? editing.undo() : editing.redo())) {done++}
            }
            return {action, steps: done, canUndo: editing.canUndo(), canRedo: editing.canRedo()}
        }
    })
}
