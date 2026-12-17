import {z} from "zod"
import {Promises} from "@opendaw/lib-runtime"

export type McpContent = { type: "text", text: string }
export type McpResponse = { content: ReadonlyArray<McpContent>, isError?: boolean }

export type McpToolDefinition<S extends z.ZodType> = {
    readonly name: string
    readonly description: string
    readonly readOnly: boolean
    readonly input: S
    readonly run: (args: z.infer<S>) => Promise<unknown>
}

export type McpTool = {
    readonly name: string
    readonly description: string
    readonly readOnly: boolean
    readonly inputSchema: Record<string, unknown>
    readonly execute: (input: unknown) => Promise<McpResponse>
}

export namespace McpTool {
    export const ok = (value: unknown): McpResponse => ({content: [{type: "text", text: JSON.stringify(value)}]})
    export const fail = (message: string): McpResponse =>
        ({content: [{type: "text", text: JSON.stringify({error: message})}], isError: true})
    export const define = <S extends z.ZodType>({name, description, readOnly, input, run}: McpToolDefinition<S>): McpTool => {
        const inputSchema = Object.fromEntries(Object.entries(z.toJSONSchema(input, {io: "input"}))
            .filter(([key]) => key !== "$schema"))
        return {
            name, description, readOnly, inputSchema,
            execute: async (raw: unknown): Promise<McpResponse> => {
                const parsed = input.safeParse(raw ?? {})
                if (!parsed.success) {return fail(`Invalid arguments: ${z.prettifyError(parsed.error)}`)}
                const {status, value, error} = await Promises.tryCatch(run(parsed.data))
                if (status === "rejected") {
                    console.warn(`[webmcp] ${name} failed`, error)
                    return fail(error instanceof Error ? error.message : String(error))
                }
                return ok(value)
            }
        }
    }
}
