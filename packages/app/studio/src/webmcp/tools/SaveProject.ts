import {z} from "zod"
import {isDefined, panic} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {ProjectMeta} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {McpTool} from "../McpTool"

export const SaveProjectInput = z.object({
    name: z.string().trim().min(1).optional().describe("Name for a project that was never saved. Ignored once the project has been saved")
})

export type SaveProjectArgs = z.infer<typeof SaveProjectInput>

export type SaveProjectResult = { name: string, firstSave: boolean, hadUnsavedChanges: boolean }

export namespace SaveProject {
    export const tool = (service: StudioService): McpTool => McpTool.define({
        name: "save_project",
        description: "Save the open project to the browser's project storage, like Cmd+S. A project that was never saved needs a " +
            "`name`. Not an undo step. Save before anything that reloads the studio page, or unsaved work is lost.",
        readOnly: false,
        input: SaveProjectInput,
        run: async ({name}: SaveProjectArgs): Promise<SaveProjectResult> => {
            const profile = service.projectProfileService.getValue().unwrap("No project open in the studio")
            const hadUnsavedChanges = profile.hasUnsavedChanges()
            const firstSave = !profile.saved()
            if (firstSave && !isDefined(name)) {return panic("This project was never saved. Pass a name to save it.")}
            const named = (meta: ProjectMeta): ProjectMeta => Object.assign(ProjectMeta.copy(meta), {name: name ?? meta.name})
            const result = await Promises.tryCatch(firstSave ? profile.saveAs(named(profile.meta)).then(() => {}) : profile.save())
            if (result.status === "rejected") {return panic(`Could not save the project: ${String(result.error)}`)}
            return {name: profile.meta.name, firstSave, hadUnsavedChanges}
        }
    })
}
