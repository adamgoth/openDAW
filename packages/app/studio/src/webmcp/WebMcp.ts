import {isDefined, Nullable, Terminable} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {McpResponse, McpTool} from "./McpTool"
import {McpHost} from "./McpHost"
import {AddDrums} from "./tools/AddDrums"
import {AddNotes} from "./tools/AddNotes"
import {EditNotes} from "./tools/EditNotes"
import {EditRegion} from "./tools/EditRegion"
import {GetRegionNotes} from "./tools/GetRegionNotes"
import {History} from "./tools/History"
import {ImportMidi} from "./tools/ImportMidi"
import {GetProjectState} from "./tools/GetProjectState"
import {Transport} from "./tools/Transport"
import {Render} from "./tools/Render"
import {SetTempo} from "./tools/SetTempo"
import {SetUnit} from "./tools/SetUnit"
import {GetInstrument} from "./tools/GetInstrument"
import {SetInstrument} from "./tools/SetInstrument"
import {ExportMidi} from "./tools/ExportMidi"
import {SaveProject} from "./tools/SaveProject"

type ModelContextTool = {
    name: string
    description: string
    inputSchema: Record<string, unknown>
    annotations: { readOnlyHint: boolean }
    execute: (input: unknown) => Promise<McpResponse>
}

interface ModelContext {
    registerTool(tool: ModelContextTool, options: { signal: AbortSignal }): unknown
}

const isModelContext = (value: unknown): value is ModelContext =>
    typeof value === "object" && value !== null && typeof Reflect.get(value, "registerTool") === "function"

const RelayEmbedUrl = new URL("../../../../../node_modules/@mcp-b/webmcp-local-relay/dist/browser/embed.js", import.meta.url)

export namespace WebMcp {
    export const install = async (service: StudioService): Promise<Terminable> => {
        await import("@mcp-b/global")
        const context: Nullable<unknown> = Reflect.get(document, "modelContext") ?? null
        if (!isModelContext(context)) {
            console.warn("[webmcp] document.modelContext is unavailable")
            return Terminable.Empty
        }
        const host = new McpHost(service)
        const tools: ReadonlyArray<McpTool> = [
            GetProjectState.tool(service, host),
            GetRegionNotes.tool(host),
            SetTempo.tool(host),
            AddNotes.tool(host),
            AddDrums.tool(host),
            ImportMidi.tool(host),
            EditNotes.tool(host),
            EditRegion.tool(host),
            SetUnit.tool(host),
            GetInstrument.tool(host),
            SetInstrument.tool(host),
            History.tool(service),
            SaveProject.tool(service),
            Transport.tool(service),
            Render.tool(host),
            ExportMidi.tool(host)
        ]
        const controller = new AbortController()
        for (const {name, description, readOnly, inputSchema, execute} of tools) {
            await context.registerTool({name, description, inputSchema, annotations: {readOnlyHint: readOnly}, execute},
                {signal: controller.signal})
        }
        const relay = installRelay()
        console.debug(`[webmcp] registered ${tools.map(tool => tool.name).join(", ")}`)
        return Terminable.create(() => {
            controller.abort()
            relay?.remove()
        })
    }

    const installRelay = (): Nullable<HTMLScriptElement> => {
        if (localStorage.getItem("opendaw-webmcp-relay") === "off") {return null}
        const existing = document.querySelector<HTMLScriptElement>("script[data-webmcp-relay-embed]")
        if (isDefined(existing)) {return existing}
        const script = document.createElement("script")
        script.src = RelayEmbedUrl.href
        script.dataset.webmcpRelayEmbed = ""
        document.body.appendChild(script)
        return script
    }
}
