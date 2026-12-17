import type {AnyAudioUnit, AnyTrack, NoteRegion, Project, TimeSignature} from "@opendaw/studio-scripting"
import {Units} from "./Units"

export type RegionSummary = {
    id: string, bar: number, bars: number, loopBars: number, notes?: number, range?: string, label: string, mute: boolean
}
export type TrackSummary = { id: string, type: AnyTrack["type"], regions: ReadonlyArray<RegionSummary> }
export type UnitSummary = {
    id: string, kind: AnyAudioUnit["kind"], label: string, instrument?: string,
    volumeDb: number, mute: boolean, solo: boolean, tracks: ReadonlyArray<TrackSummary>
}
export type ProjectSummary = {
    bpm: number, signature: string, lengthBars: number,
    loop: { enabled: boolean, fromBar: number, bars: number },
    units: ReadonlyArray<UnitSummary>
}

export namespace Summary {
    export const ofNoteRegion = (region: NoteRegion, signature: TimeSignature): RegionSummary => {
        const pitches = region.events.map(event => event.pitch)
        return {
            id: region.uuid, bar: Units.pulsesToBar(region.position, signature),
            bars: Units.pulsesToBars(region.duration, signature),
            loopBars: Units.pulsesToBars(region.loopDuration, signature),
            notes: region.events.length,
            range: pitches.length === 0 ? "" : `${Units.toNoteName(Math.min(...pitches))}-${Units.toNoteName(Math.max(...pitches))}`,
            label: region.label, mute: region.mute
        }
    }
    export const ofTrack = (track: AnyTrack, signature: TimeSignature): TrackSummary => ({
        id: track.uuid, type: track.type,
        regions: track.type === "notes"
            ? track.regions.map(region => ofNoteRegion(region, signature))
            : track.regions.map(region => ({
                id: region.uuid, bar: Units.pulsesToBar(region.position, signature),
                bars: Units.pulsesToBars(region.duration, signature),
                loopBars: Units.pulsesToBars(region.loopDuration, signature),
                label: region.label, mute: region.mute
            }))
    })
    export const ofUnit = (unit: AnyAudioUnit, signature: TimeSignature): UnitSummary => ({
        id: unit.uuid, kind: unit.kind, label: unit.label,
        instrument: unit.kind === "instrument" ? unit.instrument.key : undefined,
        volumeDb: Units.round(unit.volume), mute: unit.mute, solo: unit.solo,
        tracks: unit.tracks.map(track => ofTrack(track, signature))
    })
    export const of = (project: Project): ProjectSummary => {
        const {timeSignature: signature, loop} = project
        return {
            bpm: project.bpm, signature: `${signature.numerator}/${signature.denominator}`,
            lengthBars: Units.pulsesToBars(project.duration, signature),
            loop: {enabled: loop.enabled, fromBar: Units.pulsesToBar(loop.from, signature), bars: Units.pulsesToBars(loop.to - loop.from, signature)},
            units: project.audioUnits.filter(unit => unit.kind !== "output").map(unit => ofUnit(unit, signature))
        }
    }
}
