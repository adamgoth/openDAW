import {describe, expect, it} from "vitest"
import {panic} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {ApiImpl, Project, ScriptHostProtocol} from "@opendaw/studio-scripting"
import {AddNotes, AddNotesInput} from "../tools/AddNotes"
import {Summary} from "../Summary"
import {Units} from "../Units"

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

const arpeggio = AddNotesInput.parse({
    track: "Piano",
    notes: ["C4", "E4", "G4", "C5"].map((pitch, index) => ({pitch, start: index, duration: 1}))
})

describe("Units", () => {
    it("parses note names", () => {
        expect(Units.toPitch("C4")).toBe(60)
        expect(Units.toPitch("A4")).toBe(69)
        expect(Units.toPitch("F#3")).toBe(54)
        expect(Units.toPitch("Bb2")).toBe(46)
        expect(Units.toPitch("C-1")).toBe(0)
        expect(Units.toPitch(64)).toBe(64)
        expect(() => Units.toPitch("H2")).toThrow()
        expect(Units.toNoteName(61)).toBe("C#4")
    })
    it("normalizes velocity", () => {
        expect(Units.toVelocity(0.5)).toBe(0.5)
        expect(Units.toVelocity(127)).toBe(1.0)
        expect(Units.toVelocity(64)).toBeCloseTo(0.504, 3)
    })
    it("converts bars in other signatures", () => {
        const waltz = {numerator: 3, denominator: 4}
        expect(Units.barToPulses(2, waltz)).toBe(PPQN.Quarter * 3)
        expect(Units.pulsesToBar(PPQN.Quarter * 6, waltz)).toBe(3)
    })
})

describe("add_notes", () => {
    it("creates a unit and a one bar region holding the notes", () => {
        const project = newProject()
        const result = AddNotes.apply(project, arpeggio)
        expect(result.unit.created).toBe(true)
        expect(result.region).toMatchObject({bar: 1, bars: 1, created: true})
        expect(result.notesAdded).toBe(4)
        expect(result.warnings).toEqual([])
        const unit = project.findAudioUnit("Piano")
        expect(unit?.kind).toBe("instrument")
        const [region] = project.instrumentUnits[0].noteTracks[0].regions
        expect(region.events.map(event => [event.pitch, event.position, event.duration]))
            .toEqual([[60, 0, 960], [64, 960, 960], [67, 1920, 960], [72, 2880, 960]])
    })
    it("reuses the unit by label and places a second region at the given bar", () => {
        const project = newProject()
        AddNotes.apply(project, arpeggio)
        const second = AddNotes.apply(project, {...arpeggio, track: "piano", bar: 3, lengthBars: 2})
        expect(second.unit.created).toBe(false)
        expect(second.region).toMatchObject({bar: 3, bars: 2})
        expect(project.instrumentUnits).toHaveLength(1)
        expect(project.instrumentUnits[0].noteTracks[0].regions).toHaveLength(2)
    })
    it("adds a lane instead of failing when the bar is taken", () => {
        const project = newProject()
        AddNotes.apply(project, arpeggio)
        AddNotes.apply(project, arpeggio)
        expect(project.instrumentUnits[0].noteTracks).toHaveLength(2)
    })
    it("writes into an existing region and can replace its notes", () => {
        const project = newProject()
        const first = AddNotes.apply(project, arpeggio)
        AddNotes.apply(project, AddNotesInput.parse({
            track: first.unit.id, region: first.region.id, replace: true,
            notes: [{pitch: 48, start: 0, duration: 4, velocity: 100}]
        }))
        const [region] = project.instrumentUnits[0].noteTracks[0].regions
        expect(region.events).toHaveLength(1)
        expect(region.events[0].velocity).toBeCloseTo(100 / 127, 3)
    })
    it("warns about notes past the region end", () => {
        const project = newProject()
        const result = AddNotes.apply(project, AddNotesInput.parse({
            track: "Piano", lengthBars: 1, notes: [{pitch: 60, start: 5, duration: 1}]
        }))
        expect(result.warnings).toHaveLength(1)
    })
    it("rejects an unknown unit id", () => {
        expect(() => AddNotes.apply(newProject(), {...arpeggio, track: "0f8fad5b-d9cb-469f-a165-70867728950e"})).toThrow()
    })
    it("summarizes the project in bars", () => {
        const project = newProject()
        project.bpm = 96
        AddNotes.apply(project, {...arpeggio, bar: 2})
        const summary = Summary.of(project)
        expect(summary).toMatchObject({bpm: 96, signature: "4/4"})
        expect(summary.units).toHaveLength(1)
        expect(summary.units[0]).toMatchObject({label: "Piano", instrument: "Vaporisateur"})
        expect(summary.units[0].tracks[0].regions[0]).toMatchObject({bar: 2, bars: 1, notes: 4, range: "C4-C5"})
    })
})
