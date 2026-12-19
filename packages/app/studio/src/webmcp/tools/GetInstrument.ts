import {z} from "zod"
import {isDefined, panic} from "@opendaw/lib-std"
import {Fields, InstrumentAudioUnit, Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"

export const GetInstrumentInput = z.object({
    track: z.string().min(1).describe("Unit label or id")
})

export type GetInstrumentArgs = z.infer<typeof GetInstrumentInput>

export type SettingValue = number | boolean | string

export type InstrumentSettings = { track: string, instrument: string, settings: Record<string, SettingValue> }

export namespace GetInstrument {
    const isSetting = (value: unknown): value is SettingValue =>
        typeof value === "number" || typeof value === "boolean" || typeof value === "string"

    export const findUnit = (project: Project, track: string): InstrumentAudioUnit =>
        project.instrumentUnits.find(unit => unit.uuid === track)
        ?? project.instrumentUnits.find(unit => unit.label.toLowerCase() === track.toLowerCase())
        ?? panic(`No instrument unit '${track}'. Call get_project_state for labels and ids.`)

    export const settingsOf = (unit: InstrumentAudioUnit): InstrumentSettings => {
        const {instrument} = unit
        const settings: Record<string, SettingValue> = {}
        Fields.paths(instrument).forEach(path => Fields.resolve(instrument, path).ifSome(field => {
            const value = field.getValue()
            if (isDefined(value) && isSetting(value)) {settings[path] = value}
        }))
        return {track: unit.label, instrument: instrument.key, settings}
    }

    export const read = (project: Project, {track}: GetInstrumentArgs): InstrumentSettings =>
        settingsOf(findUnit(project, track))

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "get_instrument",
        description: "Read every setting of a unit's instrument as path → value, e.g. \"lfo.rate\", \"release\", " +
            "\"oscillators.0.waveform\". Change them with set_instrument. Waveforms are 0 sine, 1 triangle, 2 saw, 3 square. " +
            "Vaporisateur: lfo.targetVolume is the Tremolo knob, lfo.targetTune Vibrato, lfo.targetCutoff the cutoff modulation; " +
            "its LFO runs in Hz and restarts with every note, so 16th notes are bpm / 15 Hz.",
        readOnly: true,
        input: GetInstrumentInput,
        run: (args: GetInstrumentArgs) => host.read(project => read(project, args))
    })
}
