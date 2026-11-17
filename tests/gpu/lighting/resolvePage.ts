/**
 * The lit passes' lists on the GPU: each scene's lights go through the engine's light store
 * and buffer, its view through the deferred view uniform, its shadows through the deferred pass's
 * own stand-ins (`createDeferredPlaceholders`); each cell record is bound as the pass's tile
 * lists, and the sums the shipped light terms write (`resolveHarness.ts`) are read back as f32 bits.
 *
 * The bindings are the local lights' pass's layout (`localLayoutEntries`) seen by a compute stage, minus
 * what the harness never reads; each is given the resource the pass binds there when a
 * frame has none of its own (`lighting/deferred/litProgram.ts`). A binding the layout gains and this
 * page does not know fails by its number, never as a drifted copy.
 */
import { clearValueOf } from '../../../packages/sdk-core/src/world/math/packedColour.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import type { SceneLight } from '../../../packages/sdk-core/src/scene/light/contracts.ts'
import {
  createSceneLightContractBuffer,
  uploadSceneLights,
} from '../../../packages/sdk-browser/src/frame/backend/state/lightBuffer.ts'
import { createWebgpuLightState } from '../../../packages/sdk-browser/src/frame/backend/state/lights.ts'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { createDeferredPlaceholders } from '../../../packages/sdk-browser/src/lighting/deferred/setup.ts'
import { localLayoutEntries } from '../../../packages/sdk-browser/src/lighting/deferred/layoutEntries.ts'
import {
  ZERO_DIRECT,
  createDeferredView,
} from '../../../packages/sdk-browser/src/lighting/deferred/view.ts'
import { DEFERRED_BINDINGS } from '../../../packages/sdk-browser/src/lighting/deferred/bindings.ts'
import { CONTRACT_SHADOW_BINDINGS } from '../../../packages/sdk-browser/src/lighting/direct/shadowBindings.ts'
import { UNREAD } from './resolveUnread.ts'
import { SAMPLE_FLOATS, SAMPLES_BINDING, SUMS_BINDING, resolveHarness } from './resolveHarness.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { computeBufferEntry } from '../../../packages/sdk-browser/src/gpu/core/computeBindings.ts'
import { bufferHolding } from '../../kit/device/computeReadback.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'

/** A cell record — its count, the shadow flag in its high bit, where its list starts in the pool —
 *  and the resolve reading it: `contractLighting`, with `perLight` its surface taken per light
 *  (`resolveHarness`); `name` its sums' key. */
type ResolveRecord = {
  name: string
  narrow: boolean
  words: number[]
  perLight?: boolean
  /** Through the program with no shadow code (#1249). */
  unshadowed?: boolean
  /** Through the program with no rectangle code (#1369). */
  rectless?: boolean
  /** Through the program with the lobes (`resolveHarness`), at this entry. */
  lobes?: 'main' | 'zeroLobes' | 'isoAniso' | 'exactZero' | 'exactAniso'
}
/** A scene; `slots` the shadow slot of some lights by their index. */
export type ResolveScene = {
  lights: SceneLight[]
  samples: number[]
  records: ResolveRecord[]
  slots?: [number, number][]
}

export async function run(scenes: ResolveScene[]) {
  const opened = await openGpuDevice()
  if (!opened) return { unavailable: 'no WebGPU adapter' } as const
  const { device } = opened
  const storage = (data: Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer>, read = false) =>
    bufferHolding(device, data, GPUBufferUsage.STORAGE | (read ? GPUBufferUsage.COPY_SRC : 0), 16)
  const placeholders = createDeferredPlaceholders(device)
  const view = createDeferredView(device)
  const resolveEntries = localLayoutEntries(false)
    .filter(({ binding }) => binding >= 5 && !UNREAD.has(binding))
    .map((entry) => ({ ...entry, visibility: GPUShaderStage.COMPUTE }))
  const layout = device.createBindGroupLayout({
    entries: [
      ...resolveEntries,
      computeBufferEntry(SAMPLES_BINDING, 'read-only-storage'),
      computeBufferEntry(SUMS_BINDING, 'storage'),
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const compilation: string[] = []
  /** A record's program, compiled once a record asks for it, and its pipelines by entry point. */
  const programs = new Map<string, Promise<Record<string, GPUComputePipeline> | undefined>>()
  const programOf = (r: ResolveRecord) => {
    const key = `${r.narrow}/${!!r.unshadowed}/${!!r.rectless}/${!!r.lobes}/${!!r.perLight}`
    if (!programs.has(key))
      programs.set(
        key,
        opened
          .compile(resolveHarness(r.narrow, !r.unshadowed, !r.rectless, !!r.lobes, r.perLight))
          .then(({ module, compilation: errors }) => {
            appendAll(
              compilation,
              errors.map((error) => `${key}: ${error}`),
            )
            if (errors.length) return undefined
            const pipeline = (entryPoint: string) =>
              device.createComputePipeline({
                layout: pipelineLayout,
                compute: { module, entryPoint },
              })
            const names = [
              'main',
              ...(r.lobes ? ['zeroLobes', 'isoAniso', 'exactZero', 'exactAniso'] : []),
            ]
            return Object.fromEntries(names.map((name) => [name, pipeline(name)]))
          }),
      )
    return programs.get(key)!
  }
  // What the deferred program binds where a frame brings nothing of its own.
  const standIns = new Map<number, GPUBindingResource>([
    [5, { buffer: view.buffer }],
    [CONTRACT_SHADOW_BINDINGS.pagedShadowMask, placeholders.pagedShadowMask],
    [DEFERRED_BINDINGS.pagedShadowSunMask, placeholders.pagedShadowSunMask],
    [DEFERRED_BINDINGS.pagedShadowUniforms, { buffer: placeholders.pagedShadowUniforms }],
    [DEFERRED_BINDINGS.pagedShadowPageTable, { buffer: placeholders.pagedShadowPageTable }],
    [
      DEFERRED_BINDINGS.pagedShadowProjectionData,
      { buffer: placeholders.pagedShadowProjectionData },
    ],
    [DEFERRED_BINDINGS.pagedShadowPool, { buffer: placeholders.pagedShadowPool }],
    [DEFERRED_BINDINGS.pagedShadowView, { buffer: placeholders.pagedShadowProjectionView }],
    [DEFERRED_BINDINGS.pagedShadowLightGrid, { buffer: placeholders.pagedShadowLightGrid }],
    [DEFERRED_BINDINGS.lightPatternAtlas, placeholders.lightPattern],
    [DEFERRED_BINDINGS.ambientOcclusion, placeholders.ambientOcclusion],
    [DEFERRED_BINDINGS.toonTables, { buffer: placeholders.toonTables }],
  ])
  const runs: Record<string, number[]>[] = []
  for (const scene of scenes) {
    const store = createSceneLightStore()
    for (const light of scene.lights) store.add(light)
    for (const [slot, slice] of scene.slots ?? []) store.assignSlice(slot, slice)
    const lights = createWebgpuLightState(store)
    lights.buffer = createSceneLightContractBuffer(device, store)
    uploadSceneLights(device, lights)
    // One tile: the view is one tile wide and high, every sample at its pixel.
    const direct = [scene.lights.length, 1, 1, ...ZERO_DIRECT.slice(3)]
    view.write(new Float32Array(16), [0, 0, 0, 1], 16, 16, clearValueOf(0), false, direct)
    const samples = storage(new Float32Array(scene.samples))
    const count = scene.samples.length / SAMPLE_FLOATS
    const sums: Record<string, number[]> = {}
    for (const record of scene.records) {
      const pipeline = (await programOf(record))?.[record.lobes ?? 'main']
      if (!pipeline) continue
      const tiles = storage(new Uint32Array(record.words))
      const output = storage(new Uint32Array(count * 4), true)
      const own = new Map<number, GPUBindingResource>([
        [6, { buffer: lights.buffer }],
        [7, { buffer: tiles }],
        [SAMPLES_BINDING, { buffer: samples }],
        [SUMS_BINDING, { buffer: output }],
      ])
      const entries = [
        ...resolveEntries.map(({ binding }) => binding),
        SAMPLES_BINDING,
        SUMS_BINDING,
      ].map((binding) => {
        const resource = own.get(binding) ?? standIns.get(binding)
        if (!resource) throw new Error(`the resolve's binding ${binding} has no resource here`)
        return { binding, resource }
      })
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, device.createBindGroup({ layout, entries }))
      pass.dispatchWorkgroups(ceilDiv(count, 64))
      pass.end()
      device.queue.submit([encoder.finish()])
      const bits = (await readGpuBuffer(device, output, output.size))!
      sums[record.name] = [...bits.subarray(0, count * 4)]
      tiles.destroy()
      output.destroy()
    }
    runs.push(sums)
    samples.destroy()
    lights.buffer.destroy()
  }
  placeholders.dispose()
  view.dispose()
  const adapter = (await opened.fermer()).court
  return { adapter, errors: [...opened.errors, ...compilation], runs }
}
