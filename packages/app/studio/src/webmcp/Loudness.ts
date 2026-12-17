import {int} from "@opendaw/lib-std"
import {AudioData} from "@opendaw/lib-dsp"

export type LoudnessStats = { peakDb: number, rmsDb: number, rmsDbPerBar: ReadonlyArray<number>, durationSeconds: number }

export namespace Loudness {
    export const SilenceDb = -120.0
    export const toDb = (gain: number): number =>
        gain <= 0.0 ? SilenceDb : Math.max(SilenceDb, Math.round(20.0 * Math.log10(gain) * 10.0) / 10.0)
    export const secondsPerBar = (bpm: number, numerator: int, denominator: int): number =>
        numerator * 4.0 / denominator * 60.0 / bpm
    export const slice = (audio: AudioData, startSeconds: number, endSeconds: number): AudioData => {
        const {sampleRate, numberOfFrames, numberOfChannels, frames} = audio
        const start = Math.min(numberOfFrames, Math.max(0, Math.round(startSeconds * sampleRate)))
        const end = Math.min(numberOfFrames, Math.max(start, Math.round(endSeconds * sampleRate)))
        const result = AudioData.create(sampleRate, end - start, numberOfChannels)
        result.frames.forEach((target, channel) => target.set(frames[channel].subarray(start, end)))
        return result
    }
    export const analyze = ({sampleRate, numberOfFrames, frames}: AudioData, barSeconds: number): LoudnessStats => {
        const framesPerBar = barSeconds * sampleRate
        const numBars = Math.ceil(numberOfFrames / framesPerBar - 1e-6)
        const rmsDbPerBar: Array<number> = []
        let peak = 0.0
        let total = 0.0
        for (let bar = 0; bar < numBars; bar++) {
            const start = Math.round(bar * framesPerBar)
            const end = Math.min(numberOfFrames, Math.round((bar + 1) * framesPerBar))
            let sum = 0.0
            for (const channel of frames) {
                for (let index = start; index < end; index++) {
                    const sample = channel[index]
                    const abs = Math.abs(sample)
                    if (abs > peak) {peak = abs}
                    sum += sample * sample
                }
            }
            total += sum
            rmsDbPerBar.push(toDb(Math.sqrt(sum / Math.max(1, (end - start) * frames.length))))
        }
        return {
            peakDb: toDb(peak),
            rmsDb: toDb(Math.sqrt(total / Math.max(1, numberOfFrames * frames.length))),
            rmsDbPerBar,
            durationSeconds: Math.round(numberOfFrames / sampleRate * 1000) / 1000
        }
    }
}
