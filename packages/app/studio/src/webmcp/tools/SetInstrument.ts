import {z} from "zod"
import {isDefined, panic} from "@opendaw/lib-std"
import {Fields, Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {GetInstrument, SettingValue} from "./GetInstrument"

export const SwappableInstruments = ["Vaporisateur", "Neon", "Tubular", "Cubed"] as const

export const SetInstrumentInput = z.object({
    track: z.string().min(1).describe("Unit label or id"),
    instrument: z.enum(SwappableInstruments).optional()
        .describe("Swap the unit to this instrument first (notes, effects and mix stay; the new instrument starts at its defaults)"),
    settings: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).optional()
        .describe("Setting paths from get_instrument with their new values, e.g. {\"lfo.rate\": 8.13, \"lfo.targetVolume\": 0.8, \"release\": 0.1}")
})

export type SetInstrumentArgs = z.infer<typeof SetInstrumentInput>

export type SetInstrumentResult = { track: string, instrument: string, swapped: boolean, changed: Record<string, SettingValue> }

export namespace SetInstrument {
    const assign = (target: object, path: string, value: SettingValue): void => {
        const segments = path.split(".")
        const owner = segments.slice(0, -1).reduce<object>((node, segment) => {
            const next: unknown = Reflect.get(node, segment)
            return typeof next === "object" && isDefined(next) ? next : panic(`Cannot reach '${path}'`)
        }, target)
        Reflect.set(owner, segments[segments.length - 1], value)
    }

    export const apply = (project: Project, {track, instrument, settings}: SetInstrumentArgs): SetInstrumentResult => {
        if (!isDefined(instrument) && !isDefined(settings)) {return panic("Pass instrument and/or settings")}
        const unit = GetInstrument.findUnit(project, track)
        const swapped = isDefined(instrument) && instrument !== unit.instrument.key
        if (swapped) {unit.setInstrument(instrument)}
        const entries = Object.entries(settings ?? {})
        const known = Fields.paths(unit.instrument)
        const unknown = entries.map(([path]) => path).filter(path => !known.includes(path))
        if (unknown.length > 0) {
            return panic(`Unknown setting ${unknown.join(", ")} on ${unit.instrument.key}. Known: ${known.join(", ")}`)
        }
        entries.forEach(([path, value]) => assign(unit.instrument, path, value))
        const after = GetInstrument.settingsOf(unit)
        const changed = Object.fromEntries(entries.map(([path]) => [path, after.settings[path]]))
        return {track: after.track, instrument: after.instrument, swapped, changed}
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "set_instrument",
        description: "Change a unit's instrument settings by path (see get_instrument), and optionally swap the instrument " +
            "itself first. Values are clamped to each setting's range; the result shows what was stored. One call is one undo step.",
        readOnly: false,
        input: SetInstrumentInput,
        run: (args: SetInstrumentArgs) => host.edit(project => apply(project, args))
    })
}
