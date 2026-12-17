import {z} from "zod"
import {StudioService} from "@/service/StudioService"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {Summary} from "../Summary"
import {Transport} from "./Transport"

export namespace GetProjectState {
    export const tool = (service: StudioService, host: McpHost): McpTool => McpTool.define({
        name: "get_project_state",
        description: "Compact summary of the open openDAW project: tempo, time signature, loop, every unit with its " +
            "instrument, tracks and regions (position and length in bars, note count, pitch range), plus the transport state. " +
            "Ids in the result are accepted by the other tools.",
        readOnly: true,
        input: z.object({}),
        run: async () => {
            if (service.optProject.isEmpty()) {return {project: null, transport: Transport.state(service)}}
            return {project: await host.read(Summary.of), transport: Transport.state(service)}
        }
    })
}
