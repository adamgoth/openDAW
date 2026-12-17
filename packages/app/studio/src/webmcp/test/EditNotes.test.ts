import {describe, expect, it} from "vitest"
import {panic} from "@opendaw/lib-std"
import {ApiImpl, Project, ScriptHostProtocol} from "@opendaw/studio-scripting"
import {AddNotes, AddNotesInput} from "../tools/AddNotes"
import {EditNotes, EditNotesInput} from "../tools/EditNotes"
import {GetRegionNotes} from "../tools/GetRegionNotes"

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

// C4 E4 G4 C5 on beats 0..3, one beat each, velocity 0.8
const setup = (): { project: Project, region: string } => {
    const project = new ApiImpl(unusedHost).newProject("Test")
    const result = AddNotes.apply(project, AddNotesInput.parse({
        track: "Piano",
        notes: ["C4", "E4", "G4", "C5"].map((pitch, index) => ({pitch, start: index, duration: 1}))
    }))
    return {project, region: result.region.id}
}

const notes = (project: Project, region: string) => GetRegionNotes.read(project, {region}).notes
const edit = (project: Project, args: Record<string, unknown>) => EditNotes.apply(project, EditNotesInput.parse(args))

describe("get_region_notes", () => {
    it("returns tuples in beats", () => {
        const {project, region} = setup()
        const result = GetRegionNotes.read(project, {region})
        expect(result).toMatchObject({region, unit: "Piano", bar: 1, bars: 1})
        expect(result.notes).toEqual([[60, 0, 1, 0.8], [64, 1, 1, 0.8], [67, 2, 1, 0.8], [72, 3, 1, 0.8]])
    })
    it("rejects an unknown region", () => {
        expect(() => GetRegionNotes.read(setup().project, {region: "nope"})).toThrow(/No note region/)
    })
})

describe("edit_notes", () => {
    it("removes notes by pitch", () => {
        const {project, region} = setup()
        const result = edit(project, {region, action: "remove", pitch: "E4"})
        expect(result).toMatchObject({matched: 1, changed: 1, notes: 3, warnings: []})
        expect(notes(project, region).map(([pitch]) => pitch)).toEqual([60, 67, 72])
    })
    it("removes notes by beat range, end exclusive", () => {
        const {project, region} = setup()
        edit(project, {region, action: "remove", fromBeat: 1, toBeat: 3})
        expect(notes(project, region).map(([pitch]) => pitch)).toEqual([60, 72])
    })
    it("transposes every note without a filter", () => {
        const {project, region} = setup()
        edit(project, {region, action: "transpose", semitones: -12})
        expect(notes(project, region).map(([pitch]) => pitch)).toEqual([48, 52, 55, 60])
    })
    it("leaves notes that would leave the MIDI range", () => {
        const {project, region} = setup()
        const result = edit(project, {region, action: "transpose", semitones: 60})
        expect(result).toMatchObject({matched: 4, changed: 3})
        expect(result.warnings).toHaveLength(1)
        expect(notes(project, region).map(([pitch]) => pitch)).toEqual([120, 124, 127, 72])
    })
    it("shifts in time, clamps at the region start and keeps the order", () => {
        const {project, region} = setup()
        const result = edit(project, {region, action: "shift", beats: -1.5})
        expect(result.warnings).toHaveLength(1)
        expect(notes(project, region).map(([pitch, start]) => [pitch, start])).toEqual([[60, 0], [64, 0], [67, 0.5], [72, 1.5]])
    })
    it("warns when shifted notes leave the loop", () => {
        const {project, region} = setup()
        const result = edit(project, {region, action: "shift", beats: 2})
        expect(result.warnings).toEqual(["2 note(s) start after the region's loop length and will not play"])
    })
    it("quantizes to a grid", () => {
        const {project, region} = setup()
        edit(project, {region, action: "shift", beats: 0.1})
        const result = edit(project, {region, action: "quantize", grid: 0.25})
        expect(result.changed).toBe(4)
        expect(notes(project, region).map(([, start]) => start)).toEqual([0, 1, 2, 3])
        expect(edit(project, {region, action: "quantize", grid: 0.25}).changed).toBe(0)
    })
    it("sets and scales velocity", () => {
        const {project, region} = setup()
        edit(project, {region, action: "velocity", set: 127, pitch: 60})
        edit(project, {region, action: "velocity", scale: 0.5, fromBeat: 1})
        expect(notes(project, region).map(([, , , velocity]) => velocity)).toEqual([1, 0.4, 0.4, 0.4])
    })
    it("sets and scales length", () => {
        const {project, region} = setup()
        edit(project, {region, action: "length", set: 0.5, toBeat: 2})
        edit(project, {region, action: "length", scale: 2, fromBeat: 2})
        expect(notes(project, region).map(([, , duration]) => duration)).toEqual([0.5, 0.5, 2, 2])
    })
    it("reports an empty match as a warning", () => {
        const {project, region} = setup()
        expect(edit(project, {region, action: "remove", pitch: 10})).toMatchObject({matched: 0, changed: 0, notes: 4})
    })
    it("names the missing argument", () => {
        const {project, region} = setup()
        expect(() => edit(project, {region, action: "transpose"})).toThrow(/semitones/)
        expect(() => edit(project, {region, action: "velocity"})).toThrow(/'set' or 'scale'/)
    })
})
