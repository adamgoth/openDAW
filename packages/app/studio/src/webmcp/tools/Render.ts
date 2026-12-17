import {z} from "zod"
import {isDefined, Optional} from "@opendaw/lib-std"
import {AudioData, WavFile} from "@opendaw/lib-dsp"
import type {Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {Loudness, LoudnessStats} from "../Loudness"

export const RenderInput = z.object({
    fromBar: z.number().int().min(1).default(1).describe("First bar (1-based) of the returned range"),
    bars: z.number().int().min(1).optional().describe("Number of bars; omit to run to the end of the song including its tail"),
    stems: z.boolean().default(false).describe("Also render every instrument unit on its own (one extra render per unit)")
})

export type RenderArgs = z.infer<typeof RenderInput>
export type RenderTiming = { bpm: number, numerator: number, denominator: number }
export type RenderEntry = LoudnessStats & { name: string, unit?: string }
export type RenderResult = {
    sampleRate: number, bpm: number, signature: string, fromBar: number, silenceDb: number, renders: ReadonlyArray<RenderEntry>
}

declare global {
    interface Window {
        openDAWWebMcpRender?: (name?: string) => Optional<ArrayBuffer>
    }
}

export namespace Render {
    export const Mixdown = "mixdown"

    export const stemName = (index: number, label: string): string =>
        `stem-${index + 1}-${label.trim().replace(/[^A-Za-z0-9_-]+/g, "_") || "unit"}`

    export const crop = (audio: AudioData, {bpm, numerator, denominator}: RenderTiming, {fromBar, bars}: RenderArgs): AudioData => {
        const barSeconds = Loudness.secondsPerBar(bpm, numerator, denominator)
        const start = (fromBar - 1) * barSeconds
        return Loudness.slice(audio, start, isDefined(bars) ? start + bars * barSeconds : Number.POSITIVE_INFINITY)
    }

    export const measure = (audio: AudioData, {bpm, numerator, denominator}: RenderTiming): LoudnessStats =>
        Loudness.analyze(audio, Loudness.secondsPerBar(bpm, numerator, denominator))

    export const run = async (project: Project, args: RenderArgs, store: Map<string, ArrayBuffer>): Promise<RenderResult> => {
        const {bpm, timeSignature: {numerator, denominator}} = project
        const timing: RenderTiming = {bpm, numerator, denominator}
        const renders: Array<RenderEntry> = []
        let sampleRate = 0
        const capture = async (name: string, unit?: string): Promise<void> => {
            const audio = crop(await project.mixdown(), timing, args)
            sampleRate = audio.sampleRate
            store.set(name, WavFile.encodeInts16(audio))
            renders.push({name, unit, ...measure(audio, timing)})
        }
        store.clear()
        await capture(Mixdown)
        if (args.stems) {
            const units = project.instrumentUnits
                .filter(unit => unit.tracks.some(track => track.regions.length > 0 || track.clips.length > 0))
            for (const [index, unit] of units.entries()) {
                project.audioUnits.forEach(other => other.solo = other === unit)
                await capture(stemName(index, unit.label), unit.label)
            }
        }
        return {
            sampleRate, bpm, signature: `${numerator}/${denominator}`, fromBar: args.fromBar,
            silenceDb: Loudness.SilenceDb, renders
        }
    }

    export const tool = (host: McpHost): McpTool => {
        const store = new Map<string, ArrayBuffer>()
        if (typeof window !== "undefined") {
            window.openDAWWebMcpRender = (name?: string) => store.get(name ?? Mixdown)
        }
        return McpTool.define({
            name: "render",
            description: "Render the open project offline (no playback needed) and return loudness numbers, not audio: " +
                "per render the peak dB, overall RMS dB, RMS dB per bar (first entry is fromBar) and duration in seconds. " +
                `${Loudness.SilenceDb} dB means digital silence, so a silent bar where notes exist points at a broken instrument. ` +
                "The last entries cover the tail after the final region. Takes a few seconds.",
            readOnly: true,
            input: RenderInput,
            run: (args: RenderArgs) => host.read(project => run(project, args, store))
        })
    }
}
