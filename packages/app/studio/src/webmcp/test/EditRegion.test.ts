import {describe, expect, it} from "vitest"
import {panic} from "@opendaw/lib-std"
import {ApiImpl, Project, ScriptHostProtocol} from "@opendaw/studio-scripting"
import {AddNotes, AddNotesInput} from "../tools/AddNotes"
import {EditNotes, EditNotesInput} from "../tools/EditNotes"
import {EditRegion, EditRegionInput} from "../tools/EditRegion"
import {GetRegionNotes} from "../tools/GetRegionNotes"
import {Summary} from "../Summary"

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

// one bar region at bar 1 with C4 E4 G4 C5
const setup = (): { project: Project, region: string } => {
    const project = new ApiImpl(unusedHost).newProject("Test")
    const result = AddNotes.apply(project, AddNotesInput.parse({
        track: "Piano",
        notes: ["C4", "E4", "G4", "C5"].map((pitch, index) => ({pitch, start: index, duration: 1}))
    }))
    return {project, region: result.region.id}
}

const edit = (project: Project, args: Record<string, unknown>) => EditRegion.apply(project, EditRegionInput.parse(args))
const layout = (project: Project) => Summary.of(project).units[0].tracks[0].regions.map(({bar, bars}) => [bar, bars])
const pitches = (project: Project, region: string) => GetRegionNotes.read(project, {region}).notes.map(([pitch]) => pitch)

describe("edit_region", () => {
    it("moves a region", () => {
        const {project, region} = setup()
        expect(edit(project, {region, action: "move", bar: 5}).region).toMatchObject({id: region, bar: 5, bars: 1, notes: 4})
        expect(layout(project)).toEqual([[5, 1]])
    })
    it("resizes and keeps the loop length, so the notes repeat", () => {
        const {project, region} = setup()
        expect(edit(project, {region, action: "resize", bars: 4}).region).toMatchObject({bars: 4, loopBars: 1})
        expect(edit(project, {region, action: "resize", bars: 4, loopBars: 2}).region).toMatchObject({bars: 4, loopBars: 2})
    })
    it("duplicates back to back as independent copies", () => {
        const {project, region} = setup()
        const {copies} = edit(project, {region, action: "duplicate", count: 3})
        expect(layout(project)).toEqual([[1, 1], [2, 1], [3, 1], [4, 1]])
        expect(copies).toHaveLength(3)
        const [first] = copies ?? []
        EditNotes.apply(project, EditNotesInput.parse({region: first.id, action: "transpose", semitones: 12}))
        expect(pitches(project, first.id)).toEqual([72, 76, 79, 84])
        expect(pitches(project, region)).toEqual([60, 64, 67, 72])
    })
    it("duplicates as linked copies that share notes", () => {
        const {project, region} = setup()
        const {copies} = edit(project, {region, action: "duplicate", bar: 9, linked: true})
        const [copy] = copies ?? []
        expect(copy).toMatchObject({bar: 9, notes: 4})
        EditNotes.apply(project, EditNotesInput.parse({region, action: "remove", pitch: 60}))
        expect(pitches(project, copy.id)).toEqual([64, 67, 72])
    })
    it("refuses overlaps and changes nothing", () => {
        const {project, region} = setup()
        const {copies} = edit(project, {region, action: "duplicate", bar: 3})
        const [other] = copies ?? []
        expect(() => edit(project, {region, action: "move", bar: 3})).toThrow(/overlaps region/)
        expect(() => edit(project, {region, action: "resize", bars: 3})).toThrow(/overlaps region/)
        expect(() => edit(project, {region, action: "duplicate", count: 2})).toThrow(/overlaps region/)
        expect(() => edit(project, {region: other.id, action: "move", bar: 1.5})).toThrow(/overlaps region/)
        expect(layout(project)).toEqual([[1, 1], [3, 1]])
        expect(edit(project, {region, action: "resize", bars: 2}).region).toMatchObject({bars: 2})
    })
    it("mutes and labels", () => {
        const {project, region} = setup()
        expect(edit(project, {region, action: "set", mute: true, label: "Verse"}).region).toMatchObject({mute: true, label: "Verse"})
        expect(() => edit(project, {region, action: "set"})).toThrow(/'mute' or 'label'/)
    })
    it("deletes", () => {
        const {project, region} = setup()
        expect(edit(project, {region, action: "delete"})).toEqual({action: "delete", deleted: region})
        expect(layout(project)).toEqual([])
        expect(() => edit(project, {region, action: "delete"})).toThrow(/No note region/)
    })
    it("names the missing argument", () => {
        const {project, region} = setup()
        expect(() => edit(project, {region, action: "move"})).toThrow(/'bar'/)
        expect(() => edit(project, {region, action: "resize"})).toThrow(/'bars'/)
    })
})
