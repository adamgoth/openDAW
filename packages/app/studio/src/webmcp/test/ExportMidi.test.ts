import {describe, expect, it} from "vitest"
import {panic} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {ControlType, MetaType, MidiFile} from "@opendaw/lib-midi"
import {ApiImpl, Project, ScriptHostProtocol} from "@opendaw/studio-scripting"
import {AddDrums, AddDrumsInput} from "../tools/AddDrums"
import {ExportMidi, ExportMidiInput} from "../tools/ExportMidi"

// Only newProject() is used, which never calls back into the host.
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

const newProject = (): Project => {
    const project = new ApiImpl(unusedHost).newProject("Song")
    project.bpm = 122
    const bass = project.addInstrumentUnit("Vaporisateur", {label: "Bass"})
    // A 2 bar region looping a 1 bar pattern, starting at bar 2
    bass.noteTracks[0].addRegion({position: PPQN.Bar, duration: PPQN.Bar * 2, loopDuration: PPQN.Bar}).addEvents([
        {position: 0, duration: PPQN.Quarter, pitch: 40, velocity: 1.0},
        {position: PPQN.Quarter * 2, duration: PPQN.Quarter * 4, pitch: 47, velocity: 0.5}
    ])
    project.addInstrumentUnit("Vaporisateur", {label: "Pad", mute: true}).noteTracks[0]
        .addRegion({duration: PPQN.Bar}).addEvents([{position: 0, duration: PPQN.Bar, pitch: 60}])
    AddDrums.apply(project, AddDrumsInput.parse({lanes: {kick: "x...", hatClosed: "..x."}}))
    return project
}

const decode = (bytes: Uint8Array) => MidiFile.decoder(bytes.slice().buffer).decode()

const notesOf = (bytes: Uint8Array, trackIndex: number) => Array.from(decode(bytes).tracks[trackIndex].controlEvents.keys())
    .flatMap(channel => decode(bytes).tracks[trackIndex].controlEvents.get(channel)
        .filter(event => event.type === ControlType.NOTE_ON)
        .map(event => ({channel, tick: event.ticks, pitch: event.param0, velocity: event.param1})))

describe("export_midi", () => {
    it("writes a conductor track with tempo, signature and name, then one track per unit", () => {
        const {bytes, tracks, bpm, signature, fileName} = ExportMidi.build(newProject(), ExportMidiInput.parse({}))
        expect({bpm, signature, fileName}).toEqual({bpm: 122, signature: "4/4", fileName: "Song.mid"})
        expect(tracks).toEqual([
            {name: "Bass", channel: 1, notes: 4, muted: false},
            {name: "Pad", channel: 2, notes: 1, muted: true},
            {name: "Drums", channel: 10, notes: 2, muted: false}
        ])
        const file = decode(bytes)
        expect(file.formatType).toBe(1)
        expect(file.timeDivision).toBe(960)
        expect(file.tracks).toHaveLength(4)
        expect(file.tracks[0].metaEvents.map(event => event.type))
            .toEqual([MetaType.SET_TEMPO, MetaType.TIME_SIGNATURE, MetaType.END_OF_TRACK])
        // The lib-midi decoder skips track names, so look for them in the raw bytes
        const raw = new TextDecoder("latin1").decode(bytes)
        expect(["\u0003\u0004Song", "\u0003\u0004Bass", "\u0003\u0003Pad", "\u0003\u0005Drums"].every(name => raw.includes(name))).toBe(true)
    })
    it("writes loops out, truncates notes at the region end and scales velocity", () => {
        const {bytes} = ExportMidi.build(newProject(), ExportMidiInput.parse({}))
        expect(notesOf(bytes, 1)).toEqual([
            {channel: 0, tick: 3840, pitch: 40, velocity: 127},
            {channel: 0, tick: 5760, pitch: 47, velocity: 64},
            {channel: 0, tick: 7680, pitch: 40, velocity: 127},
            {channel: 0, tick: 9600, pitch: 47, velocity: 64}
        ])
        const offs = decode(bytes).tracks[1].controlEvents.get(0).filter(event => event.type === ControlType.NOTE_OFF)
        expect(Math.max(...offs.map(event => event.ticks))).toBe(11520)
    })
    it("maps Playfield pads to General MIDI on channel 10 unless drums is keep", () => {
        const gm = ExportMidi.build(newProject(), ExportMidiInput.parse({}))
        expect(notesOf(gm.bytes, 3).map(({channel, pitch}) => [channel, pitch])).toEqual([[9, 36], [9, 42]])
        const keep = ExportMidi.build(newProject(), ExportMidiInput.parse({drums: "keep"}))
        expect(notesOf(keep.bytes, 3).map(({pitch}) => pitch)).toEqual([60, 66])
    })
    it("can leave muted units out", () => {
        const {tracks} = ExportMidi.build(newProject(), ExportMidiInput.parse({includeMuted: false, fileName: "x.mid"}))
        expect(tracks.map(track => track.name)).toEqual(["Bass", "Drums"])
    })
})
