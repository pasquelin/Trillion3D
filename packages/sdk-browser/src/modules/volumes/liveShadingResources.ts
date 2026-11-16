import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { HeterogeneousVolumeField } from '../../../../sdk-core/src/contracts/heterogeneousVolumeOptions.ts'
import type { ResolvedHeterogeneousVolume } from '../../../../sdk-core/src/scene/heterogeneousVolume/contracts.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { letGoAll } from '../../../../math/src/sequence/lists.ts'
import { fogGraphMaps } from '../../frame/render/fogGraphMaps.ts'
import { heldLightingCache, lightingCacheResolution, volumeResolutionOf } from './liveShadingGpu.ts'
import { lodFactorOfLevel, type LodValue } from './volumeLod.ts'
import { HV_MAX_SPARSE, type HvVariant } from './liveShadingProgram.ts'
import {
  compiledOf,
  programOf,
  uploadOf,
  bufferOf,
  type Program,
  type State,
} from './liveShadingState.ts'
import { packedUniforms, type SparseVolumeFrameGpu } from './sparseVolumeGpu.ts'
import type { SparseVolumeEntry, SparseVolumeFrame } from './file/sparseVolumeFile.ts'
import type { SparseVolumes } from './file/sparseVolumeLoad.ts'
import type { CompiledGraph } from '../../materials/graph/compile.ts'

/**
 * THE RESOURCES OF A VOLUME FOR AN IMAGE (`volumeResourcesOf`), written in place: each volume of a
 * view holds one record (`Held`) its images rewrite — the answer they read, the sparse volumes'
 * slots, the lists and the words they are written from, the keys of its buffers and its cache —, so
 * an image that draws it makes nothing once its program, its frames and its cache stand. The
 * passes read the answer within the image that asked it, before the next ask rewrites it.
 */

/** The values each compiled graph's volumes are written from (`Slots.fill`), made once a program:
 *  copied to the device as they are written (`writeBuffer`), so the volumes that wear it share
 *  them, and the word views kept over them (`wordViews`) are made once. */
const heldValues = new WeakMap<CompiledGraph, ArrayBuffer>()

/** The values of `compiled`'s volumes (`heldValues`). */
function valuesOf(compiled: CompiledGraph) {
  let held = heldValues.get(compiled)
  if (!held)
    heldValues.set(compiled, (held = new ArrayBuffer(Math.max(compiled.slots.bytes, 16))))
  return held
}

/** A sparse volume the graph reads, uploaded: the frame it shows and its rank, its volume, and its
 *  resources on the GPU. */
interface SlotRead {
  frame: SparseVolumeFrame
  at: number
  entry: SparseVolumeEntry
  gpu: SparseVolumeFrameGpu
}
type SlotGpu = SlotRead | undefined

/** The colour atlas's resources a textured graph binds (`fogGraphMaps`). */
type Atlas = ReturnType<ReturnType<typeof fogGraphMaps>['atlas']>

/** What the passes of a volume read of this image (`volumeResourcesOf`). */
export interface VolumeResources {
  program: Program
  cachePipeline: GPUComputePipeline
  marchPipeline: GPUComputePipeline
  aoPipeline: GPUComputePipeline | undefined
  /** The sparse volumes the graph reads, by slot: none where its node cites no volume. */
  readonly slotsGpu: SlotGpu[]
  readonly resolution: [number, number, number]
  readonly cacheSize: [number, number, number]
  cache: GPUTexture
  atlas: Atlas
  valuesBuffer: GPUBuffer
  slotsBuffer: GPUBuffer
  /** The key the volume's occlusion is held by, and its label (`ambientOcclusionOf`). */
  readonly aoKey: string
  readonly aoLabel: string
}

/** What a view holds of one volume, made at its first image: the answer, the record of each slot
 *  its graph reads, the scene nodes those slots read and the textures of its graph, the words of
 *  the slots' uniform, and the names its buffers, its cache and its uploads are held by. */
interface Held {
  readonly answer: VolumeResources
  /** The record of each slot that reads a volume, none where it reads none: cut with the slots. */
  readonly reads: SlotGpu[]
  readonly nodes: number[]
  readonly textures: Texture[]
  readonly words: Uint32Array<ArrayBuffer>
  readonly owners: string[]
  readonly values: string
  readonly slots: string
  readonly cacheKey: string
  readonly cacheLabel: string
}

/** The volumes' records of each view (`Held`), by volume id. */
const helds = new WeakMap<State, Map<string, Held>>()

/** The record of the volume `id` in the view `state`, made at its first ask. */
function heldOf(state: State, id: string) {
  let byId = helds.get(state)
  if (!byId) helds.set(state, (byId = new Map()))
  let held = byId.get(id)
  if (!held) {
    const owners: string[] = []
    for (let k = 0; k < HV_MAX_SPARSE; k++) owners.push(`${id}:${k}`)
    held = {
      answer: {
        program: undefined as unknown as Program,
        cachePipeline: undefined as unknown as GPUComputePipeline,
        marchPipeline: undefined as unknown as GPUComputePipeline,
        aoPipeline: undefined,
        slotsGpu: [],
        resolution: [0, 0, 0],
        cacheSize: [0, 0, 0],
        cache: undefined as unknown as GPUTexture,
        atlas: undefined,
        valuesBuffer: undefined as unknown as GPUBuffer,
        slotsBuffer: undefined as unknown as GPUBuffer,
        aoKey: `ao:${id}:`,
        aoLabel: `${id} occlusion`,
      },
      reads: [],
      nodes: [],
      textures: [],
      words: new Uint32Array(4 + 4 * 2 * HV_MAX_SPARSE),
      owners,
      values: `${id} values`,
      slots: `${id} slots`,
      cacheKey: `${id}:`,
      cacheLabel: `${id} cache`,
    }
    byId.set(id, held)
  }
  return held
}

/** The sparse volumes the graph reads, uploaded, into `held.answer.slotsGpu`: the one the volume
 *  names plays its animation (`index`), the others show their first frame. */
function uploadSlots(
  state: State,
  device: GPUDevice,
  sparse: SparseVolumes,
  volume: ResolvedHeterogeneousVolume,
  held: Held,
  index: number,
) {
  const { nodes, reads } = held
  // Written in place by index, never emptied by `length = 0`, which gives the list's store back.
  const slots = held.answer.slotsGpu
  if (slots.length !== nodes.length) slots.length = nodes.length
  for (let k = 0; k < nodes.length; k++) {
    const node = nodes[k]
    const read = sparse.volumeOfNode(node)
    if (!read) {
      // Its record let go with the slot: no frame nor GPU resource of it held past it.
      slots[k] = reads[k] = undefined
      continue
    }
    const at = node === volume.source ? index : 0
    const gpu = uploadOf(state, device, sparse, held.owners[k], read, at).gpu
    const slot = reads[k]
    if (slot) {
      slot.frame = sparse.frame(read, at)
      slot.at = at
      slot.entry = read
      slot.gpu = gpu
    } else reads[k] = { frame: sparse.frame(read, at), at, entry: read, gpu }
    slots[k] = reads[k]
  }
  // The records of slots gone, cut with them, only where the count changed.
  if (reads.length > nodes.length) reads.length = nodes.length
}

/** The sparse volumes' slots, in a uniform: the scene node each reads and its packed uniforms. */
function slotsBufferOf(state: State, device: GPUDevice, held: Held) {
  const { words, nodes } = held
  const slots = held.answer.slotsGpu
  words.fill(0xffff_ffff)
  for (let k = 0; k < slots.length; k++) {
    const slot = slots[k]
    if (!slot) continue
    words[k] = nodes[k]
    const { frame, at, entry, gpu } = slot
    packedUniforms(frame, at, entry.resolution, gpu.atlasTiles, words, 4 + 8 * k)
  }
  const buffer = bufferOf(
    state,
    device,
    held.slots,
    words.byteLength,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  )
  device.queue.writeBuffer(buffer, 0, words)
  return buffer
}

/** A graph that reads no texture asks the colour atlas no slot. */
const NO_SLOT = () => undefined

/** The storage buffers a program of `variant` binds in a stage (the lights, the shadow maps' page table, projection data and pool, the values, the fog's
 *  tiles, the colour atlas's pages where the graph reads 2D textures, and the extra buffer of the variant). */
export const storageBuffersOf = (textured: boolean, variant: HvVariant) =>
  6 + (textured ? 1 : 0) + (variant === 'plain' ? 0 : 1)

/** What an image of the volumes reads, as its frame holds it (`FrameContext`). */
interface Asked {
  readonly held: State
  readonly rt: WebgpuPagesRuntime
  readonly device: GPUDevice
  readonly sparse: SparseVolumes
  readonly settings: (field: HeterogeneousVolumeField) => number
  readonly beerFormat: GPUTextureFormat
}

/** The resources of a volume for this image: its program, the sparse volumes its graph reads, its lighting cache, the colour atlas
 *  and the buffers of its values and slots, written into the volume's record (`Held`); none where something it needs is not there
 *  yet. `lod` is the volume's level of detail, `holdout` whether the program binds the volumes' holdout (`liveShadingProgram`),
 *  `variant` the program the volume's passes run — where the device cannot bind its extra buffer, the plain one. */
export function volumeResourcesOf(
  c: Asked,
  placed: { volume: ResolvedHeterogeneousVolume; entry: SparseVolumeEntry; index: number },
  lod: LodValue,
  holdout: boolean,
  variant: HvVariant,
): VolumeResources | undefined {
  const { rt, device, sparse, settings } = c
  const state = c.held
  const { volume, entry, index } = placed
  const compiled = compiledOf(volume)
  if (!compiled) return undefined
  const program = programOf(state, rt, device, compiled, c.beerFormat, holdout, variant)
  // The program that builds the adaptive map has that kernel alone; the others, the cache, the march and the beer map's build.
  if (variant === 'avsm' ? !program.avsm : !program.cache || !program.march || !program.beer)
    return undefined
  const held = heldOf(state, volume.id)
  const { answer } = held
  compiled.slots.sparseNodes(volume.graph!, held.nodes)
  uploadSlots(state, device, sparse, volume, held, index)
  const resolution = volumeResolutionOf(entry.resolution, settings, answer.resolution)
  const cacheSize = lightingCacheResolution(
    resolution,
    settings('heterogeneousVolumesLightingCacheDownsampleFactor'),
    volume.lightingDownsampleFactor,
    lodFactorOfLevel(lod),
    answer.cacheSize,
  )
  const cache = heldLightingCache(state.caches, device, held.cacheKey, cacheSize, held.cacheLabel)
  // The 2D textures the graph reads come from the colour atlas, asked at their full detail; none is drawn before they are there.
  const maps = compiled.uses.textures ? fogGraphMaps(rt) : undefined
  const atlas = maps?.atlas()
  if (maps) maps.warm(compiled.slots.current(volume.graph!, held.textures))
  // The textures are not held past the ask: a graph let go keeps none of them reached, the list's
  // store kept (`letGoAll`).
  letGoAll(held.textures)
  if (maps && !atlas) return undefined
  const values = valuesOf(compiled)
  if (!compiled.slots.fill(volume.graph!, values, 0, maps ? maps.slotOf : NO_SLOT))
    return undefined
  const valuesBuffer = bufferOf(
    state,
    device,
    held.values,
    Math.max(compiled.slots.bytes, 16),
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  )
  device.queue.writeBuffer(valuesBuffer, 0, values)
  answer.program = program
  answer.cachePipeline = program.cache!
  answer.marchPipeline = program.march!
  answer.aoPipeline = program.ao
  answer.cache = cache
  answer.atlas = atlas
  answer.valuesBuffer = valuesBuffer
  answer.slotsBuffer = slotsBufferOf(state, device, held)
  return answer
}
