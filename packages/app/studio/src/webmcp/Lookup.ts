import {panic} from "@opendaw/lib-std"
import type {InstrumentAudioUnit, NoteRegion, Project} from "@opendaw/studio-scripting"

export type NoteRegionMatch = { unit: InstrumentAudioUnit, region: NoteRegion }

export namespace Lookup {
    export const noteRegion = (project: Project, id: string): NoteRegionMatch => {
        for (const unit of project.instrumentUnits) {
            for (const track of unit.noteTracks) {
                for (const region of track.regions) {
                    if (region.uuid === id) {return {unit, region}}
                }
            }
        }
        return panic(`No note region with id ${id}. Call get_project_state for the current ids.`)
    }
}
