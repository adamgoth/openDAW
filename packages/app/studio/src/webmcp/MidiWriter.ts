import {int} from "@opendaw/lib-std"

export type MidiNote = { tick: int, length: int, pitch: int, velocity: int }
export type MidiTrackData = { name: string, channel: int, notes: ReadonlyArray<MidiNote> }
export type MidiSong = {
    name: string, ticksPerQuarter: int, bpm: number, numerator: int, denominator: int, tracks: ReadonlyArray<MidiTrackData>
}

type TimedBytes = { tick: int, order: int, bytes: ReadonlyArray<int> }

export namespace MidiWriter {
    const varLen = (value: int): Array<int> => {
        const bytes = [value & 0x7F]
        for (let rest = value >> 7; rest > 0; rest >>= 7) {bytes.unshift((rest & 0x7F) | 0x80)}
        return bytes
    }

    const uint = (value: int, size: int): Array<int> =>
        Array.from({length: size}, (_, index) => (value >> (8 * (size - 1 - index))) & 0xFF)

    const meta = (type: int, data: ReadonlyArray<int>): TimedBytes =>
        ({tick: 0, order: -1, bytes: [0xFF, type, ...varLen(data.length), ...data]})

    const text = (value: string): Array<int> => Array.from(new TextEncoder().encode(value))

    const chunk = (id: string, data: ReadonlyArray<int>): Array<int> => [...text(id), ...uint(data.length, 4), ...data]

    const trackChunk = (events: ReadonlyArray<TimedBytes>): Array<int> => {
        const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order)
        const data: Array<int> = []
        sorted.reduce((previous, {tick, bytes}) => {
            data.push(...varLen(tick - previous), ...bytes)
            return tick
        }, 0)
        data.push(0x00, 0xFF, 0x2F, 0x00)
        return chunk("MTrk", data)
    }

    const noteEvents = ({channel, notes}: MidiTrackData): Array<TimedBytes> => notes.flatMap(({tick, length, pitch, velocity}) => [
        {tick, order: 1, bytes: [0x90 | channel, pitch, velocity]},
        {tick: tick + Math.max(1, length), order: 0, bytes: [0x80 | channel, pitch, 0]}
    ])

    export const encode = ({name, ticksPerQuarter, bpm, numerator, denominator, tracks}: MidiSong): Uint8Array => {
        const conductor = trackChunk([
            meta(0x03, text(name)),
            meta(0x51, uint(Math.round(60_000_000 / bpm), 3)),
            meta(0x58, [numerator, Math.round(Math.log2(denominator)), 24, 8])
        ])
        const header = chunk("MThd", [...uint(1, 2), ...uint(tracks.length + 1, 2), ...uint(ticksPerQuarter, 2)])
        const body = tracks.flatMap(track => trackChunk([meta(0x03, text(track.name)), ...noteEvents(track)]))
        return new Uint8Array([...header, ...conductor, ...body])
    }
}
