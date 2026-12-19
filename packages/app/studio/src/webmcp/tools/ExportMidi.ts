import {z} from "zod"
import {int, isDefined, panic} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {PPQN, ppqn} from "@opendaw/lib-dsp"
import type {InstrumentAudioUnit, NoteRegion, Project} from "@opendaw/studio-scripting"
import {McpTool} from "../McpTool"
import {McpHost} from "../McpHost"
import {DrumKit} from "../DrumKit"
import {MidiNote, MidiTrackData, MidiWriter} from "../MidiWriter"
import {Units} from "../Units"

export const ExportMidiInput = z.object({
    fileName: z.string().min(1).optional().describe("Download name. Default: the project name with .mid"),
    includeMuted: z.boolean().default(true).describe("Also export muted units (they are not muted in the file)"),
    drums: z.enum(["gm", "keep"]).default("gm")
        .describe("gm = map Playfield pads to General MIDI drum notes (kick 36, snare 38, closed hat 42...) on channel 10, keep = openDAW pad notes"),
    uploadUrl: z.url().optional()
        .describe("PUT the file to this address instead of downloading it, e.g. a local server with CORS that writes it to disk. " +
            "Use it when the browser blocks downloads that no click started")
})

export type ExportMidiArgs = z.infer<typeof ExportMidiInput>

export type ExportedTrack = { name: string, channel: int, notes: int, muted: boolean }

export type MidiExport = { fileName: string, bpm: number, signature: string, tracks: ReadonlyArray<ExportedTrack>, bytes: Uint8Array }

export namespace ExportMidi {
    export const TicksPerQuarter = 960
    const DrumChannel = 9
    const GeneralMidiDrums: Record<string, int> = {
        kick: 36, kick909: 35, snare: 38, clap: 39, rim: 37, tomLow: 45, hatClosed: 42, tomMid: 47,
        maracas: 70, tomHigh: 50, hatOpen: 46, congaLow: 64, congaMid: 63, crash: 49, cowbell: 56, ride: 51
    }
    const PadToGeneralMidi = new Map<int, int>(DrumKit.Pads.map(pad => [pad.note, GeneralMidiDrums[pad.name] ?? pad.note]))

    const toTicks = (pulses: ppqn): int => Math.round(pulses / PPQN.Quarter * TicksPerQuarter)

    const regionNotes = (region: NoteRegion): Array<{ start: ppqn, end: ppqn, pitch: int, velocity: number }> => {
        const {position, duration, loopOffset, loopDuration} = region
        const complete = position + duration
        if (region.mute || !(loopDuration > 0)) {return []}
        const offset = position - loopOffset
        const cycleStarts: Array<ppqn> = []
        for (let start = offset + Math.floor(loopOffset / loopDuration) * loopDuration; start < complete; start += loopDuration) {
            cycleStarts.push(start)
        }
        return cycleStarts.flatMap(cycleStart => region.events
            .filter(event => event.position < loopDuration)
            .map(event => ({start: cycleStart + event.position, event}))
            .filter(({start}) => start >= position && start < complete)
            .map(({start, event}) => ({start, end: Math.min(start + event.duration, complete), pitch: event.pitch, velocity: event.velocity})))
    }

    const isDrums = (unit: InstrumentAudioUnit): boolean => unit.instrument.key === "Playfield"

    const channels = (units: ReadonlyArray<InstrumentAudioUnit>): Array<int> => {
        const melodic = Array.from({length: 16}, (_, index) => index).filter(channel => channel !== DrumChannel)
        let next = 0
        return units.map(unit => isDrums(unit) ? DrumChannel : melodic[next++ % melodic.length])
    }

    export const build = (project: Project, {fileName, includeMuted, drums}: ExportMidiArgs): MidiExport => {
        const units = project.instrumentUnits.filter(unit => includeMuted || !unit.mute)
        const unitChannels = channels(units)
        const tracks: Array<MidiTrackData> = units.map((unit, index) => {
            const mapPitch = (pitch: int): int => isDrums(unit) && drums === "gm" ? PadToGeneralMidi.get(pitch) ?? pitch : pitch
            const notes: Array<MidiNote> = unit.noteTracks.flatMap(track => track.regions).flatMap(regionNotes)
                .map(({start, end, pitch, velocity}) => ({
                    tick: toTicks(start), length: toTicks(end) - toTicks(start), pitch: mapPitch(pitch),
                    velocity: Math.min(127, Math.max(1, Math.round(velocity * 127)))
                }))
                .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch)
            return {name: unit.label, channel: unitChannels[index], notes}
        })
        const {bpm, timeSignature: {numerator, denominator}} = project
        const name = project.name.trim().length > 0 ? project.name.trim() : "openDAW"
        const bytes = MidiWriter.encode({name, ticksPerQuarter: TicksPerQuarter, bpm, numerator, denominator, tracks})
        return {
            fileName: fileName ?? `${name.replace(/[\\/:*?"<>|]/g, "-")}.mid`,
            bpm: Units.round(bpm), signature: `${numerator}/${denominator}`,
            tracks: tracks.map((track, index) => ({name: track.name, channel: track.channel + 1, notes: track.notes.length, muted: units[index].mute})),
            bytes
        }
    }

    const toBlob = (bytes: Uint8Array): Blob => {
        const copy = new Uint8Array(bytes.length)
        copy.set(bytes)
        return new Blob([copy], {type: "audio/midi"})
    }

    const upload = async (bytes: Uint8Array, url: string): Promise<void> => {
        const result = await Promises.tryCatch(fetch(url, {method: "PUT", body: toBlob(bytes)}))
        if (result.status === "rejected") {return panic(`Uploading to ${url} failed: ${String(result.error)}`)}
        if (!result.value.ok) {return panic(`Uploading to ${url} failed: ${result.value.status} ${result.value.statusText}`)}
    }

    const download = (bytes: Uint8Array, fileName: string): void => {
        const url = URL.createObjectURL(toBlob(bytes))
        const anchor = document.createElement("a")
        anchor.href = url
        anchor.download = fileName
        anchor.click()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }

    export const tool = (host: McpHost): McpTool => McpTool.define({
        name: "export_midi",
        description: "Export every instrument unit of the open project as one multitrack Standard MIDI File (format 1, 960 ticks " +
            "per quarter) with the project tempo, time signature and track names. The browser downloads it, or it is PUT to `uploadUrl`. " +
            "Loops are written out, muted regions are skipped. Drum units go on channel 10. Returns the track list, not the file.",
        readOnly: true,
        input: ExportMidiInput,
        run: async (args: ExportMidiArgs) => {
            const {bytes, ...summary} = await host.read(project => build(project, args))
            if (isDefined(args.uploadUrl)) {await upload(bytes, args.uploadUrl)} else {download(bytes, summary.fileName)}
            return {...summary, bytes: bytes.length, delivered: isDefined(args.uploadUrl) ? `PUT ${args.uploadUrl}` : "browser download"}
        }
    })
}
