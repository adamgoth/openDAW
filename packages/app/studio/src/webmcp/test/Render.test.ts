import {describe, expect, it} from "vitest"
import {AudioData, WavFile} from "@opendaw/lib-dsp"
import {Loudness} from "../Loudness"
import {Render, RenderInput} from "../tools/Render"

const sampleRate = 48_000
const timing = {bpm: 120, numerator: 4, denominator: 4}

// 3 bars at 120 bpm in 4/4 (2 s each): silence, a full scale square, a half scale square. Plus a 1 s silent tail.
const createAudio = (): AudioData => {
    const audio = AudioData.create(sampleRate, sampleRate * 7, 2)
    for (const channel of audio.frames) {
        channel.fill(1.0, sampleRate * 2, sampleRate * 4)
        channel.fill(-0.5, sampleRate * 4, sampleRate * 6)
    }
    return audio
}

describe("Loudness", () => {
    it("converts gain to dB with a silence floor", () => {
        expect(Loudness.toDb(1.0)).toBe(0)
        expect(Loudness.toDb(0.5)).toBe(-6)
        expect(Loudness.toDb(0.0)).toBe(Loudness.SilenceDb)
        expect(Loudness.toDb(1e-9)).toBe(Loudness.SilenceDb)
    })
    it("computes the bar length from tempo and signature", () => {
        expect(Loudness.secondsPerBar(120, 4, 4)).toBe(2)
        expect(Loudness.secondsPerBar(120, 3, 4)).toBe(1.5)
        expect(Loudness.secondsPerBar(90, 6, 8)).toBe(2)
    })
    it("measures peak and rms per bar, with the tail as a partial bar", () => {
        const stats = Render.measure(createAudio(), timing)
        expect(stats.durationSeconds).toBe(7)
        expect(stats.peakDb).toBe(0)
        expect(stats.rmsDbPerBar).toEqual([Loudness.SilenceDb, 0, -6, Loudness.SilenceDb])
        expect(stats.rmsDb).toBeCloseTo(Loudness.toDb(Math.sqrt((2 + 0.5) / 7)), 5)
    })
    it("does not report a phantom bar when the audio ends on a bar line", () => {
        const stats = Loudness.analyze(Loudness.slice(createAudio(), 0, 6), 2)
        expect(stats.rmsDbPerBar).toHaveLength(3)
    })
    it("reports silence for empty audio", () => {
        const stats = Loudness.analyze(AudioData.create(sampleRate, 0, 2), 2)
        expect(stats).toEqual({peakDb: Loudness.SilenceDb, rmsDb: Loudness.SilenceDb, rmsDbPerBar: [], durationSeconds: 0})
    })
})

describe("render", () => {
    it("crops to a bar range", () => {
        const audio = Render.crop(createAudio(), timing, RenderInput.parse({fromBar: 2, bars: 1}))
        expect(audio.numberOfFrames).toBe(sampleRate * 2)
        expect(Render.measure(audio, timing)).toMatchObject({peakDb: 0, rmsDbPerBar: [0], durationSeconds: 2})
    })
    it("runs to the end when bars is omitted and clamps past the end", () => {
        expect(Render.crop(createAudio(), timing, RenderInput.parse({fromBar: 3})).numberOfFrames).toBe(sampleRate * 3)
        expect(Render.crop(createAudio(), timing, RenderInput.parse({fromBar: 9, bars: 2})).numberOfFrames).toBe(0)
    })
    it("names stems safely for file names", () => {
        expect(Render.stemName(0, "Piano")).toBe("stem-1-Piano")
        expect(Render.stemName(2, " Bass / Sub ")).toBe("stem-3-Bass_Sub")
        expect(Render.stemName(1, "///")).toBe("stem-2-_")
    })
    it("encodes a 16 bit stereo wav", () => {
        const audio = Render.crop(createAudio(), timing, RenderInput.parse({fromBar: 2, bars: 1}))
        const wav = WavFile.encodeInts16(audio)
        const view = new DataView(wav)
        const text = (offset: number) => String.fromCharCode(...new Uint8Array(wav, offset, 4))
        const dataSize = sampleRate * 2 * 2 * 2
        expect(wav.byteLength).toBe(44 + dataSize)
        expect(text(0)).toBe("RIFF")
        expect(view.getUint32(4, true)).toBe(36 + dataSize)
        expect(text(8)).toBe("WAVE")
        expect(text(12)).toBe("fmt ")
        expect(view.getUint16(20, true)).toBe(1)
        expect(view.getUint16(22, true)).toBe(2)
        expect(view.getUint32(24, true)).toBe(sampleRate)
        expect(view.getUint32(28, true)).toBe(sampleRate * 4)
        expect(view.getUint16(32, true)).toBe(4)
        expect(view.getUint16(34, true)).toBe(16)
        expect(text(36)).toBe("data")
        expect(view.getUint32(40, true)).toBe(dataSize)
        expect(view.getInt16(44, true)).toBe(32767)
        const decoded = WavFile.decodeFloats(wav)
        expect(decoded.numberOfFrames).toBe(audio.numberOfFrames)
        expect(decoded.sampleRate).toBe(sampleRate)
    })
})
