import {describe, expect, it} from "vitest"
import {panic} from "@opendaw/lib-std"
import {ApiImpl, Project, ScriptHostProtocol} from "@opendaw/studio-scripting"
import {AddDrums, AddDrumsInput} from "../tools/AddDrums"
import {GetRegionNotes} from "../tools/GetRegionNotes"
import {SetTempo} from "../tools/SetTempo"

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

const newProject = (): Project => new ApiImpl(unusedHost).newProject("Test")
const drums = (project: Project, args: Record<string, unknown>) => AddDrums.apply(project, AddDrumsInput.parse(args))

describe("add_drums", () => {
    it("creates a Playfield with the stock kit and loops a one bar pattern", () => {
        const project = newProject()
        const result = drums(project, {bars: 16, lanes: {kick: "x.....x.x.......", snare: "....X.......X...", hatClosed: "x.x.x.x.x.x.x.x."}})
        expect(result).toMatchObject({unit: {label: "Drums", created: true}, patternBars: 1, hits: 13, region: {bar: 1, bars: 16, loopBars: 1}})
        const unit = project.instrumentUnits[0]
        expect(unit.instrument.key).toBe("Playfield")
        if (unit.instrument.key === "Playfield") {expect(unit.instrument.slots).toHaveLength(16)}
        const kicks = GetRegionNotes.read(project, {region: result.region.id}).notes.filter(([pitch]) => pitch === 60)
        expect(kicks.map(([, start]) => start)).toEqual([0, 1.5, 2])
        const snares = GetRegionNotes.read(project, {region: result.region.id}).notes.filter(([pitch]) => pitch === 62)
        expect(snares.map(([, , , velocity]) => velocity)).toEqual([1, 1])
    })
    it("reuses the unit, accepts MIDI notes and multi-bar patterns", () => {
        const project = newProject()
        drums(project, {lanes: {kick: "x"}})
        const result = drums(project, {bar: 2, bars: 4, lanes: {"53": "x...|....|....|....|x...|....|....|...."}, stepsPerBar: 16})
        expect(result).toMatchObject({unit: {created: false}, patternBars: 2, region: {bar: 2, bars: 4, loopBars: 2}})
        expect(project.instrumentUnits).toHaveLength(1)
    })
    it("refuses an overlap unless replace is set", () => {
        const project = newProject()
        drums(project, {bars: 4, lanes: {kick: "x"}})
        expect(() => drums(project, {bar: 3, lanes: {kick: "x"}})).toThrow(/overlaps/)
        drums(project, {bars: 4, replace: true, lanes: {snare: "x"}})
        expect(project.instrumentUnits[0].noteTracks[0].regions).toHaveLength(1)
    })
    it("rejects unknown pads and non drum units", () => {
        const project = newProject()
        expect(() => drums(project, {lanes: {cymbal: "x"}})).toThrow(/Unknown pad/)
        project.addInstrumentUnit("Vaporisateur", {label: "Synth"})
        expect(() => drums(project, {track: "Synth", lanes: {kick: "x"}})).toThrow(/not a Playfield/)
    })
})

describe("set_tempo", () => {
    it("sets bpm and signature", () => {
        const project = newProject()
        expect(SetTempo.apply(project, {bpm: 105, timeSignature: "12/8"})).toEqual({bpm: 105, signature: "12/8"})
        expect(() => SetTempo.apply(project, {})).toThrow()
    })
})

describe("set_unit", () => {
    it("sets volume, pan and mute by label", async () => {
        const {SetUnit} = await import("../tools/SetUnit")
        const project = newProject()
        project.addInstrumentUnit("Vaporisateur", {label: "Bass"})
        expect(SetUnit.apply(project, {track: "bass", volumeDb: -6, mute: true})).toMatchObject({label: "Bass", volumeDb: -6, mute: true})
        SetUnit.apply(project, {track: "Bass", panning: -0.5})
        expect(project.instrumentUnits[0].panning).toBe(-0.5)
        expect(() => SetUnit.apply(project, {track: "Bass"})).toThrow(/at least one/)
        expect(() => SetUnit.apply(project, {track: "Nope", mute: true})).toThrow(/No unit/)
    })
})
