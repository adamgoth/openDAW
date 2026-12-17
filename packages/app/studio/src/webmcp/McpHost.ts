import {Arrays, DefaultObservableValue, Func, Option, panic} from "@opendaw/lib-std"
import {AudioData} from "@opendaw/lib-dsp"
import {applyUpdateTasks, UpdateTask} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {ProjectSkeleton, Sample} from "@opendaw/studio-adapters"
import {Promises} from "@opendaw/lib-runtime"
import {ApiImpl, MixdownOptions, Project, ScriptHostProtocol} from "@opendaw/studio-scripting"
import {AudioContexts, OfflineEngineRenderer, Project as StudioProject} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"

export class McpHost implements ScriptHostProtocol {
    readonly #service: StudioService
    readonly #api: ApiImpl

    constructor(service: StudioService) {
        this.#service = service
        this.#api = new ApiImpl(this)
    }

    async read<R>(procedure: Func<Project, R>): Promise<R> {
        return procedure(await this.#api.getProject())
    }

    async edit<R>(procedure: Func<Project, R>): Promise<R> {
        if (this.#service.optProject.isEmpty()) {await this.#service.newProject()}
        const project = await this.#api.getProject()
        const result = procedure(project)
        project.openInStudio()
        return result
    }

    openProject(): void {panic("webmcp tools edit the open project only")}

    applyUpdates(updates: ReadonlyArray<UpdateTask<BoxIO.TypeMap>>, checksum: Int8Array): void {
        if (updates.length === 0) {return}
        const project = this.#service.optProject.unwrap("No project open in the studio")
        if (!Arrays.equals(project.boxGraph.checksum(), checksum)) {
            return panic("The project changed while the tool ran. Call the tool again.")
        }
        project.editing.modify(() => applyUpdateTasks(project.boxGraph, updates))
    }

    async hasProject(): Promise<boolean> {return this.#service.optProject.nonEmpty()}

    async fetchProject(): Promise<{ buffer: ArrayBuffer, name: string }> {
        return this.#service.projectProfileService.getValue().match({
            none: () => panic("No project open in the studio"),
            some: ({project, meta}) => ({buffer: ProjectSkeleton.encode(project.boxGraph) as ArrayBuffer, name: meta.name})
        })
    }

    async showInfo(): Promise<void> {}
    async addSample(): Promise<Sample> {return panic("addSample is not available to webmcp tools")}
    async listSamples(): Promise<ReadonlyArray<Sample>> {return this.#service.sampleService.list()}
    async renderMixdown(buffer: ArrayBufferLike, {sampleRate}: MixdownOptions): Promise<AudioData> {
        const {audioContext} = this.#service
        const project = StudioProject.load(this.#service, buffer as ArrayBuffer)
        const wasRunning = audioContext.state === "running"
        if (wasRunning) {await audioContext.suspend()}
        const result = await Promises.tryCatch(OfflineEngineRenderer
            .start(project, Option.None, new DefaultObservableValue(0.0), undefined, sampleRate))
        project.terminate()
        if (wasRunning) {AudioContexts.resume(audioContext).then()}
        if (result.status === "rejected") {return Promise.reject(result.error)}
        return result.value
    }
    async saveFile(): Promise<void> {return panic("saveFile is not available to webmcp tools")}
}
