import {int, isDefined, panic} from "@opendaw/lib-std"
import {PPQN, ppqn} from "@opendaw/lib-dsp"
import type {TimeSignature} from "@opendaw/studio-scripting"

const NoteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
const Semitones: Record<string, int> = {C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11}

export namespace Units {
    export const barLength = ({numerator, denominator}: TimeSignature): ppqn => PPQN.fromSignature(numerator, denominator)
    export const barToPulses = (bar: number, signature: TimeSignature): ppqn => Math.round((bar - 1) * barLength(signature))
    export const pulsesToBar = (pulses: ppqn, signature: TimeSignature): number => round(pulses / barLength(signature) + 1)
    export const pulsesToBars = (pulses: ppqn, signature: TimeSignature): number => round(pulses / barLength(signature))
    export const beatsToPulses = (beats: number): ppqn => Math.round(beats * PPQN.Quarter)
    export const pulsesToBeats = (pulses: ppqn): number => round(pulses / PPQN.Quarter)
    export const toPitch = (value: int | string): int => {
        if (typeof value === "number") {return value}
        const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(value.trim())
        if (!isDefined(match)) {return panic(`Invalid note name '${value}', expected e.g. C4, F#3, Bb2`)}
        const [, letter, accidental, octave] = match
        const pitch = (Number(octave) + 1) * 12 + Semitones[letter.toUpperCase()] + (accidental === "#" ? 1 : accidental === "b" ? -1 : 0)
        if (pitch < 0 || pitch > 127) {return panic(`Note '${value}' is outside the MIDI range`)}
        return pitch
    }
    export const toNoteName = (pitch: int): string => `${NoteNames[pitch % 12]}${Math.floor(pitch / 12) - 1}`
    export const toVelocity = (value: number): number => value > 1.0 ? Math.min(value / 127.0, 1.0) : Math.max(value, 0.0)
    export const round = (value: number): number => Math.round(value * 1000) / 1000
}
