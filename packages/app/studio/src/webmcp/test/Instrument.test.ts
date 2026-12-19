import {describe, expect, it} from "vitest"
import {panic} from "@opendaw/lib-std"
import {ApiImpl, Project, ScriptHostProtocol} from "@opendaw/studio-scripting"
import {GetInstrument} from "../tools/GetInstrument"
import {SetInstrument, SetInstrumentInput} from "../tools/SetInstrument"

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
    const project = new ApiImpl(unusedHost).newProject("Test")
    project.addInstrumentUnit("Vaporisateur", {label: "Flutter"})
    return project
}
const set = (project: Project, args: Record<string, unknown>) => SetInstrument.apply(project, SetInstrumentInput.parse(args))

describe("get_instrument", () => {
    it("lists every setting by path", () => {
        const {instrument, settings} = GetInstrument.read(newProject(), {track: "flutter"})
        expect(instrument).toBe("Vaporisateur")
        expect(settings).toMatchObject({"lfo.rate": 1, "lfo.targetVolume": 0, release: 0.5, "oscillators.1.waveform": expect.any(Number)})
    })
    it("rejects unknown tracks", () => {
        expect(() => GetInstrument.read(newProject(), {track: "Nope"})).toThrow(/No instrument unit/)
    })
})

describe("set_instrument", () => {
    it("sets nested settings and reports the stored values", () => {
        const project = newProject()
        const result = set(project, {track: "Flutter", settings: {"lfo.rate": 8.13, "lfo.targetVolume": 0.8, "lfo.waveform": 1, release: 0.1}})
        expect(result).toMatchObject({instrument: "Vaporisateur", swapped: false})
        expect(result.changed["lfo.rate"]).toBeCloseTo(8.13, 5)
        expect(result.changed["lfo.targetVolume"]).toBeCloseTo(0.8, 5)
        expect(result.changed["release"]).toBeCloseTo(0.1, 5)
        expect(result.changed["lfo.waveform"]).toBe(1)
        expect(GetInstrument.read(project, {track: "Flutter"}).settings["lfo.rate"]).toBeCloseTo(8.13, 5)
    })
    it("clamps out of range values", () => {
        const result = set(newProject(), {track: "Flutter", settings: {"lfo.targetVolume": 5, release: 100}})
        expect(result.changed["lfo.targetVolume"]).toBe(1)
        expect(result.changed["release"]).toBeLessThanOrEqual(5)
    })
    it("rejects unknown paths before changing anything", () => {
        const project = newProject()
        expect(() => set(project, {track: "Flutter", settings: {release: 0.2, "lfo.speed": 3}})).toThrow(/Unknown setting lfo.speed/)
        expect(GetInstrument.read(project, {track: "Flutter"}).settings["release"]).toBe(0.5)
    })
    it("swaps the instrument and keeps the label", () => {
        const project = newProject()
        const result = set(project, {track: "Flutter", instrument: "Neon", settings: {}})
        expect(result).toMatchObject({track: "Flutter", instrument: "Neon", swapped: true})
        expect(project.instrumentUnits).toHaveLength(1)
        expect(project.instrumentUnits[0].instrument.key).toBe("Neon")
        expect(() => set(project, {track: "Flutter", instrument: "Korpus"})).toThrow()
    })
    it("needs instrument or settings", () => {
        expect(() => set(newProject(), {track: "Flutter"})).toThrow(/Pass instrument/)
    })
})
