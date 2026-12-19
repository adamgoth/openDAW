import {describe, expect, it} from "vitest"
import {panic} from "@opendaw/lib-std"
import {ApiImpl, ScriptHostProtocol} from "@opendaw/studio-scripting"
import {ImportMidi, ImportMidiInput} from "../tools/ImportMidi"

const unusedHost: ScriptHostProtocol = {
    openProject: () => panic("unused"),
    applyUpdates: () => panic("unused"),
    hasProject: async () => false,
    fetchProject: async () => panic("unused"),
    showInfo: async () => {},
    addSample: async () => panic("unused"),
    listSamples: async () => [],
    renderMixdown: async () => panic("unused"),
    saveFile: async () => panic("unused")
}

// format 0, 480 ticks per quarter, tempo 123 bpm, C4 for a quarter then E4 (note-on velocity 0 as off) for a half
const file = (): ArrayBuffer => {
    const tempo = Math.round(60_000_000 / 123)
    const body = [
        0x00, 0xff, 0x51, 0x03, (tempo >> 16) & 0xff, (tempo >> 8) & 0xff, tempo & 0xff,
        0x00, 0x90, 60, 100,
        0x83, 0x60, 0x80, 60, 0,
        0x00, 0x90, 64, 64,
        0x87, 0x40, 0x90, 64, 0,
        0x00, 0xff, 0x2f, 0x00
    ]
    const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0]
    const track = [0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body]
    return new Uint8Array([...header, ...track]).buffer
}

describe("import_midi", () => {
    it("decodes notes and tempo", () => {
        const midi = ImportMidi.decode(file())
        expect(midi.bpm).toBeCloseTo(123, 1)
        expect(midi.notes).toEqual([
            {pitch: 60, position: 0, duration: 960, velocity: 100 / 127},
            {pitch: 64, position: 960, duration: 1920, velocity: 64 / 127}
        ])
    })
    it("imports into a new unit and sets the tempo", () => {
        const project = new ApiImpl(unusedHost).newProject("Test")
        const args = ImportMidiInput.parse({url: "http://localhost:9000/bass.mid", track: "Bass", bar: 3, setTempo: true})
        const result = ImportMidi.apply(project, args, ImportMidi.decode(file()))
        expect(result).toMatchObject({unit: {label: "Bass", created: true}, notes: 2, region: {bar: 3, bars: 1, notes: 2}})
        expect(project.bpm).toBeCloseTo(123, 1)
    })
})
