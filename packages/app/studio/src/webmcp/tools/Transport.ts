import {z} from "zod"
import {isDefined} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {StudioService} from "@/service/StudioService"
import {McpTool} from "../McpTool"
import {Units} from "../Units"

export const TransportInput = z.object({
    action: z.enum(["play", "stop", "seek", "state"]),
    bar: z.number().min(1).optional().describe("For play and seek: the bar (1-based) to start from")
})

export type TransportState = { playing: boolean, positionBar: number, audioContext: AudioContextState, hint?: string }

export namespace Transport {
    const barLength = (service: StudioService): number => service.optProject
        .map(({timelineBox: {signature}}) => PPQN.fromSignature(signature.nominator.getValue(), signature.denominator.getValue()))
        .unwrapOrElse(PPQN.Bar)

    const settle = (service: StudioService, playing: boolean): Promise<void> => new Promise(resolve => {
        const {isPlaying} = service.engine
        if (isPlaying.getValue() === playing) {return resolve()}
        const subscription = isPlaying.subscribe(owner => {
            if (owner.getValue() !== playing) {return}
            clearTimeout(timeout)
            subscription.terminate()
            resolve()
        })
        const timeout = setTimeout(() => {
            subscription.terminate()
            resolve()
        }, 1000)
    })

    export const state = (service: StudioService): TransportState => {
        const {engine, audioContext} = service
        const audioState = audioContext.state
        return {
            playing: engine.isPlaying.getValue(),
            positionBar: Units.round(engine.position.getValue() / barLength(service) + 1),
            audioContext: audioState,
            hint: audioState === "running" ? undefined : "Audio is suspended by the browser. Ask the user to click anywhere in the openDAW page once."
        }
    }

    export const tool = (service: StudioService): McpTool => McpTool.define({
        name: "transport",
        description: "Control playback of the open project: play (optionally from a bar), stop, seek to a bar, or read the state.",
        readOnly: false,
        input: TransportInput,
        run: async ({action, bar}: z.infer<typeof TransportInput>) => {
            if (service.optProject.isEmpty()) {return {error: "No project open"}}
            const {engine} = service
            if (isDefined(bar) && (action === "play" || action === "seek")) {
                engine.setPosition(Math.round((bar - 1) * barLength(service)))
            }
            if (action === "play") {
                engine.play()
                await settle(service, true)
            } else if (action === "stop") {
                engine.stop()
                await settle(service, false)
            }
            return state(service)
        }
    })
}
