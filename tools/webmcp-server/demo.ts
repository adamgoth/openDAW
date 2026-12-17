import {stat} from "node:fs/promises"
import {resolve} from "node:path"
import {Client} from "@modelcontextprotocol/sdk/client/index.js"
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js"

// End-to-end smoke test: an MCP client talks to server.ts over stdio, writes a phrase and renders it to disk.
type Content = { type: string, text?: string }

const client = new Client({name: "opendaw-webmcp-demo", version: "0.0.0"})
await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ["--experimental-strip-types", resolve(import.meta.dirname, "server.ts")],
    stderr: "inherit"
}))

const call = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const {content} = await client.callTool({name, arguments: args}, undefined, {timeout: 300_000})
    const result = JSON.parse((content as Array<Content>)[0].text ?? "null")
    console.log(`\n${name} ->`, JSON.stringify(result, null, 1))
    return result
}

const {tools} = await client.listTools(undefined, {timeout: 300_000})
console.log("tools:", tools.map(tool => tool.name).join(", "))
await call("add_notes", {
    track: "Piano", bar: 2,
    notes: ["C4", "E4", "G4", "C5"].map((pitch, index) => ({pitch, start: index, duration: 1}))
})
await call("add_notes", {track: "Bass", bar: 3, notes: [{pitch: "C2", start: 0, duration: 4}]})
const {renders} = await call("render_to_file", {stems: true, name: "demo", ...(process.argv[2] ? {outDir: process.argv[2]} : {})})
for (const {file} of renders as Array<{ file: string }>) {
    console.log(file, (await stat(file)).size, "bytes")
}
await client.close()
