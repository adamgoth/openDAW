import {int} from "@opendaw/lib-std"
import type {Sample} from "@opendaw/studio-scripting"

export type DrumPad = { name: string, note: int, sample: Sample, exclude: boolean }

const stock = (label: string, uuid: string, duration: number): Sample => ({uuid, name: label, duration, bpm: 0, sample_rate: 44100})

export namespace DrumKit {
    export const Pads: ReadonlyArray<DrumPad> = [
        {name: "kick", note: 60, sample: stock("TR-808 Bass Drum", "b50f6f4f-d933-400c-a63a-83b3c2f6c8b2", 3.0), exclude: false},
        {name: "kick909", note: 61, sample: stock("909 Bassdrum", "8bb2c6e8-9a6d-4d32-b7ec-1263594ef367", 0.509), exclude: false},
        {name: "snare", note: 62, sample: stock("TR-808 Snare Drum", "0378e25e-6d3f-4db3-a54f-4ae795ca0ff7", 0.5), exclude: false},
        {name: "clap", note: 63, sample: stock("909 Clap", "32a6f36f-06eb-4b84-bb57-5f51103eb9e6", 0.507), exclude: false},
        {name: "rim", note: 64, sample: stock("TR-808 Rim Shot", "5dd8103f-d6a2-4604-8464-320f9e1c2f1e", 0.25), exclude: false},
        {name: "tomLow", note: 65, sample: stock("TR-808 Low Tom", "e82935b9-c17f-4348-9e8f-5b18c25da355", 1.0), exclude: false},
        {name: "hatClosed", note: 66, sample: stock("909 Closed Hat", "e0ac4b39-23fb-4a56-841d-c9e0ff440cab", 0.154), exclude: true},
        {name: "tomMid", note: 67, sample: stock("TR-808 Mid Tom", "3026d15b-2b29-4c14-b1f1-bdd1521fb982", 1.0), exclude: false},
        {name: "maracas", note: 68, sample: stock("TR-808 Maracas", "ac1bb797-a90a-4782-8a08-7b249ef18b42", 0.25), exclude: false},
        {name: "tomHigh", note: 69, sample: stock("TR-808 Hi Tom", "74426997-2554-4511-8030-92fd4b3e02bb", 1.0), exclude: false},
        {name: "hatOpen", note: 70, sample: stock("909 Open Hat", "51c5eea4-391c-4743-896a-859692ec1105", 0.502), exclude: true},
        {name: "congaLow", note: 71, sample: stock("TR-808 Low Conga", "5170fed0-42dd-4e27-ad8e-c6f28f7a385f", 0.5), exclude: false},
        {name: "congaMid", note: 72, sample: stock("TR-808 Mid Conga", "50da4fe7-f2e5-4173-930a-6c3bd18ebe03", 0.5), exclude: false},
        {name: "crash", note: 73, sample: stock("909 Crash", "42a56ff6-89b6-4f2e-8a66-5a41d316f4cb", 1.055), exclude: false},
        {name: "cowbell", note: 74, sample: stock("TR-808 Cowbell", "bc034fa6-0ac5-40d2-96a4-e04165922294", 1.5), exclude: false},
        {name: "ride", note: 75, sample: stock("909 Ride", "87cde966-b799-4efc-a994-069e703478d3", 1.72), exclude: false}
    ]
    export const PadNames: ReadonlyArray<string> = Pads.map(pad => pad.name)
}
