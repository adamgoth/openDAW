import {spawn, type ChildProcess} from "node:child_process"
import {mkdir, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join, resolve} from "node:path"
import {setTimeout as sleep} from "node:timers/promises"
import {chromium, type Browser, type Page} from "playwright"
import {Server} from "@modelcontextprotocol/sdk/server/index.js"
import {StdioServerTransport} from "@modelcontextprotocol/sdk/server/stdio.js"
import {CallToolRequestSchema, ListToolsRequestSchema} from "@modelcontextprotocol/sdk/types.js"

type JsonObject = Record<string, unknown>
type ToolContent = { type: "text", text: string }
type ToolResponse = { content: Array<ToolContent>, isError?: boolean }
type ToolInfo = { name: string, description: string, inputSchema: JsonObject, annotations?: { readOnlyHint?: boolean } }
type PageTool = { name: string, description: string, inputSchema: unknown, annotations?: { readOnlyHint?: boolean } }
type RenderEntry = JsonObject & { name: string }

declare global {
    interface Document {
        modelContext?: {
            getTools(): Promise<Array<PageTool>>
            executeTool(tool: PageTool, input: unknown): Promise<string>
        }
    }

    interface Window {
        openDAWWebMcpRender?: (name?: string) => ArrayBuffer | undefined
    }
}

const RepoRoot = resolve(import.meta.dirname, "../..")
const StudioUrl = process.env.OPENDAW_URL ?? "http://localhost:8080"
const RenderDir = process.env.OPENDAW_RENDER_DIR ?? join(tmpdir(), "opendaw-renders")
const StartDevServer = process.env.OPENDAW_DEV_SERVER !== "off"
const BrowserChannel = process.env.OPENDAW_BROWSER_CHANNEL
const RenderTool = "render"
const RenderToFileTool = "render_to_file"

const log = (...values: ReadonlyArray<unknown>): void => console.error("[opendaw-webmcp]", ...values)
const messageOf = (reason: unknown): string => reason instanceof Error ? reason.message.split("\n")[0] : String(reason)
const isObject = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown): ToolResponse => ({content: [{type: "text", text: JSON.stringify(value)}]})
const fail = (message: string): ToolResponse => ({...text({error: message}), isError: true})
const reachable = (): Promise<boolean> =>
    fetch(StudioUrl, {signal: AbortSignal.timeout(2000)}).then(response => response.ok, () => false)

let devServer: ChildProcess | undefined
let browser: Browser | undefined

const ensureDevServer = async (): Promise<void> => {
    if (await reachable()) {return}
    if (!StartDevServer) {throw new Error(`${StudioUrl} is not reachable. Run 'npm run dev:studio' in ${RepoRoot} first.`)}
    log(`${StudioUrl} is not reachable, starting 'npm run dev:studio'`)
    const child = spawn("npm", ["run", "dev:studio"], {cwd: RepoRoot, detached: true, stdio: ["ignore", "ignore", "inherit"]})
    devServer = child
    const deadline = Date.now() + 240_000
    while (Date.now() < deadline) {
        if (child.exitCode !== null) {throw new Error(`'npm run dev:studio' exited with code ${child.exitCode}`)}
        if (await reachable()) {return}
        await sleep(1000)
    }
    throw new Error(`${StudioUrl} did not come up within 4 minutes`)
}

const launchBrowser = (): Promise<Browser> => BrowserChannel !== undefined
    ? chromium.launch({headless: true, channel: BrowserChannel})
    : chromium.launch({headless: true}).catch(reason => {
        log(`bundled Chromium is unavailable (${messageOf(reason)}), using installed Chrome`)
        return chromium.launch({headless: true, channel: "chrome"})
    })

const openStudio = async (): Promise<Page> => {
    await ensureDevServer()
    const launched = await launchBrowser()
    browser = launched
    const page = await launched.newPage()
    page.on("pageerror", error => log("page error:", error.message))
    page.on("console", message => {if (message.type() === "error") {log("page console:", message.text())}})
    await page.addInitScript(() => localStorage.setItem("opendaw-webmcp-relay", "off"))
    await page.goto(StudioUrl, {waitUntil: "load", timeout: 120_000})
    const deadline = Date.now() + 120_000
    while (Date.now() < deadline) {
        const ready = await page.evaluate(async name =>
            (await document.modelContext?.getTools())?.some(tool => tool.name === name) ?? false, RenderTool)
        if (ready) {
            log(`studio ready at ${StudioUrl}`)
            return page
        }
        await sleep(500)
    }
    throw new Error("The studio page did not register its WebMCP tools. Is it a dev build with src/webmcp?")
}

const studio: Promise<Page> = openStudio()
studio.catch(reason => log("startup failed:", messageOf(reason)))

let queue: Promise<unknown> = Promise.resolve()
const exclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task, task)
    queue = result.catch(() => undefined)
    return result
}

const listPageTools = async (): Promise<Array<ToolInfo>> => {
    const page = await studio
    const tools = await page.evaluate(async () => (await document.modelContext?.getTools() ?? [])
        .map(({name, description, inputSchema, annotations}) =>
            ({name, description, inputSchema, readOnlyHint: annotations?.readOnlyHint === true})))
    return tools.map(({name, description, inputSchema, readOnlyHint}) => ({
        name, description, annotations: {readOnlyHint},
        inputSchema: isObject(inputSchema) ? inputSchema : {type: "object", properties: {}}
    }))
}

const callPageTool = async (name: string, input: JsonObject): Promise<ToolResponse> => {
    const page = await studio
    const raw = await page.evaluate(async ({name, input}) => {
        const context = document.modelContext
        const tool = (await context?.getTools())?.find(tool => tool.name === name)
        return context === undefined || tool === undefined ? null : context.executeTool(tool, input)
    }, {name, input})
    if (raw === null) {return fail(`Unknown tool '${name}'`)}
    const parsed: unknown = JSON.parse(raw)
    return isObject(parsed) && Array.isArray(parsed.content) ? parsed as ToolResponse : text(parsed)
}

const fetchWav = async (name: string): Promise<Buffer | undefined> => {
    const page = await studio
    const base64 = await page.evaluate(async name => {
        const bytes = window.openDAWWebMcpRender?.(name)
        if (bytes === undefined) {return null}
        const url = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(new Blob([bytes]))
        })
        return url.slice(url.indexOf(",") + 1)
    }, name)
    return base64 === null ? undefined : Buffer.from(base64, "base64")
}

const timestamp = (): string => new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)
const safeFileName = (value: string): string => value.replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^\.+/, "")

const renderToFile = async ({outDir, name, ...renderArgs}: JsonObject): Promise<ToolResponse> => {
    const response = await callPageTool(RenderTool, renderArgs)
    if (response.isError === true) {return response}
    const result: unknown = JSON.parse(response.content[0].text)
    if (!isObject(result) || !Array.isArray(result.renders)) {return response}
    const directory = resolve(typeof outDir === "string" && outDir.length > 0 ? outDir : RenderDir)
    const prefix = safeFileName(typeof name === "string" && name.length > 0 ? name : `render-${timestamp()}`)
    await mkdir(directory, {recursive: true})
    const renders: Array<JsonObject> = []
    for (const entry of result.renders as Array<RenderEntry>) {
        const bytes = await fetchWav(entry.name)
        if (bytes === undefined) {return fail(`The page holds no audio for render '${entry.name}'`)}
        const file = join(directory, `${prefix}-${safeFileName(entry.name)}.wav`)
        await writeFile(file, bytes)
        renders.push({...entry, file, bytes: bytes.byteLength})
    }
    return text({...result, format: "WAV, 16 bit PCM, stereo", renders})
}

const renderToFileInfo = (tools: ReadonlyArray<ToolInfo>): ToolInfo => {
    const render = tools.find(tool => tool.name === RenderTool)
    const properties = isObject(render?.inputSchema.properties) ? render.inputSchema.properties : {}
    return {
        name: RenderToFileTool,
        description: "Render the open project offline and write the audio to disk as WAV files: the mixdown, plus one file per " +
            "instrument unit with stems. Returns the absolute path of every file next to the same loudness numbers as render " +
            "(peak dB, RMS dB overall and per bar, duration in seconds). Use render instead when only the numbers are needed.",
        annotations: {readOnlyHint: false},
        inputSchema: {
            type: "object",
            properties: {
                ...properties,
                outDir: {type: "string", description: `Directory for the files, created if missing. Default: ${RenderDir}`},
                name: {type: "string", description: "File name prefix. Default: render-<UTC timestamp>"}
            }
        }
    }
}

const server = new Server({name: "opendaw-webmcp", version: "0.0.0"}, {
    capabilities: {tools: {}},
    instructions: "Tools of a headless openDAW studio page. Compose with add_notes and the edit tools, check with render, " +
        "and get audio files with render_to_file. The project lives in the page and is lost when this server stops."
})

server.setRequestHandler(ListToolsRequestSchema, async () => {
    const tools = await listPageTools()
    return {tools: [...tools, renderToFileInfo(tools)]}
})

server.setRequestHandler(CallToolRequestSchema, ({params: {name, arguments: input = {}}}) =>
    exclusive(() => name === RenderToFileTool ? renderToFile(input) : callPageTool(name, input))
        .catch(reason => fail(messageOf(reason))))

let closing = false
const shutdown = async (): Promise<void> => {
    if (closing) {return}
    closing = true
    await browser?.close().catch(() => undefined)
    if (devServer?.pid !== undefined && devServer.exitCode === null) {process.kill(-devServer.pid, "SIGTERM")}
    process.exit(0)
}

process.stdin.on("close", shutdown)
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)

await server.connect(new StdioServerTransport())
