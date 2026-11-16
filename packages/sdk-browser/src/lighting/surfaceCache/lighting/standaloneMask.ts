import { alignUp, ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import {
  COMPUTE,
  computeSamplerEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { atlasLayoutEntries } from '../../../gpu/bind/bindLayout.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { STANDALONE_LIGHT_BYTES, writeStandaloneLight } from '../../lightFunction/entries.ts'
import {
  standaloneLightFunctions,
  type StandaloneLight,
} from '../../../modules/lightFunctions/engine.ts'
import {
  graphWaits,
  lightFunctionTextures,
  usableGraphStandalone,
  writeGraphSlot,
  type GraphSlot,
} from '../../lightFunction/graphSlot.ts'
import { MAP_BINDINGS, MAP_SAMPLER_BINDING } from '../../lightFunction/mapBindings.ts'
import { joinTexture, mapsOf, type LightFunctionMaps } from '../../lightFunction/maps.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { AtlasFormat } from '../../lightFunction/renderWgsl.ts'
import { createKernel, type Kernel } from '../kernel.ts'
import { shadowMaskLayoutEntries } from './kernels.ts'
import { SHADOW_MASK_STANDALONE_ENTRY } from './shadowMaskWgsl.ts'
import {
  STANDALONE_MASK_GIVEN_BINDING,
  standaloneMaskBytes,
  standaloneMaskMapped,
  standaloneMaskWgsl,
  type StandaloneMaskProgram,
} from './standaloneMaskWgsl.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'

/**
 * THE HOST OF THE LIGHT FUNCTIONS EVALUATED IN THE MASKS' KERNEL, apart from the atlas (`standaloneMaskWgsl.ts` says what the program is): which lights
 * they are (`standaloneLightFunctions`), the program of each light's material, the mask's own kernel with the material in it, compiled off the frame
 * once for each distinct material and format of the masks (`kernelOf`), the block of each light and of its material, written into one uniform buffer a light at a dynamic
 * offset, and the bits that mark the lights for the cull (`flags`, a bit a light by its rank).
 *
 * A light whose program is not compiled yet, whose texture has not joined the colour atlas of the maps, or whose map the atlas
 * lacks is left out of the image (`pending`): it is lit as one with no light function until it is ready, and the frame is not
 * held meanwhile (`markStandalonePending`). A map not yet read at the detail its slot of the atlas would show keeps its light in,
 * read at the detail there is. A light joining or leaving those marked (`moved`) settles the cache's light again
 * (`lightFunctionsUploaded`).
 */

/** What the pass keeps from one image to the next: the bits that mark the lights, and the buffer of the blocks. */
export interface StandaloneState {
  readonly device: GPUDevice
  flags: GPUBuffer
  /** The words the flags buffer holds, those last written to it and the ones the next image makes (the two take turns, so that none is made new for an image). */
  flagWords: number
  flagsHeld: Uint32Array<ArrayBuffer>
  flagsNext: Uint32Array<ArrayBuffer>
  given?: GPUBuffer
  givenStride: number
  givenSize: number
  /** The bytes last written to the blocks' buffer and the ones the next image makes (they take turns too); the buffer is written when they differ. */
  blocksHeld: Uint8Array<ArrayBuffer>
  blocksNext: Uint8Array<ArrayBuffer>
  /** Whether the last image marked other lights than the image before (`writeLightBits`): a light joined or left the lights evaluated
   *  apart — its material ready at last, its function taken off —, which moves the light its pages hold. */
  moved: boolean
}

export function createStandaloneState(device: GPUDevice): StandaloneState {
  return {
    device,
    flags: flagsBuffer(device, 1),
    flagWords: 1,
    flagsHeld: new Uint32Array(1),
    flagsNext: new Uint32Array(1),
    givenStride: 0,
    givenSize: 0,
    blocksHeld: new Uint8Array(0),
    blocksNext: new Uint8Array(0),
    moved: false,
  }
}

const flagsBuffer = (device: GPUDevice, words: number) =>
  device.createBuffer({
    label: 'Trillion3D standalone light functions',
    size: words * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })

/** Gives back the pass's memory, once the frame's work that names it is submitted. */
export function disposeStandaloneState({ device, flags, given }: StandaloneState) {
  retire(device, flags)
  if (given) retire(device, given)
}

/** The kernels of a material by the format of the masks, made once a device for each distinct
 *  material: a graph's by its compiled program, held weakly — an edit's kernels go with the graph
 *  they were compiled of —, a plain material's by whether it reads its map. */
const kernels = oncePerDeviceKey(
  (_device: GPUDevice, _of: object | string) =>
    new Map<AtlasFormat, Kernel<typeof SHADOW_MASK_STANDALONE_ENTRY>>(),
)

/** The program of a material over masks in `format` (`kernels`): the mask's own bindings in group 0,
 *  the light's block and the maps in group 1. */
function kernelOf(device: GPUDevice, format: AtlasFormat, program: StandaloneMaskProgram) {
  const held = kernels(device, program.graph ?? `plain|${program.mapped}`)
  let kernel = held.get(format)
  if (!kernel) {
    kernel = createKernel(
      device,
      'shadow masks of a light function',
      standaloneMaskWgsl(program, format),
      [SHADOW_MASK_STANDALONE_ENTRY],
      shadowMaskLayoutEntries(),
      {
        layouts: [
          [
            computeUniformEntry(STANDALONE_MASK_GIVEN_BINDING, {
              hasDynamicOffset: true,
              minBindingSize: standaloneMaskBytes(program),
            }),
            ...(standaloneMaskMapped(program)
              ? [
                  ...atlasLayoutEntries(MAP_BINDINGS, COMPUTE),
                  computeSamplerEntry(MAP_SAMPLER_BINDING, 'filtering', COMPUTE),
                ]
              : []),
          ],
        ],
      },
    )
    held.set(format, kernel)
  }
  return kernel
}

/** The block of a light function material for the programs that evaluate it apart from the atlas: its graph's values (each texture at the slot of
 *  `places`), else its colour and the slot of its map; none while a texture of the graph has no slot. */
function materialBlockOf(
  rt: WebgpuPagesRuntime,
  maps: LightFunctionMaps,
  graph: GraphSlot | undefined,
  material: Material,
  places: readonly (number | undefined)[],
) {
  const block = new ArrayBuffer(graph?.bytes ?? 16)
  if (graph)
    return writeGraphSlot(graph, material, block, rt.run.graphClocks, maps.slotOf)
      ? block
      : undefined
  new Float32Array(block, 0, 3).set(material.surface().emissive)
  new Uint32Array(block, 12, 1)[0] = places[0] ?? 0
  return block
}

/** A light function material ready to be drawn or evaluated: its program, the block of its material, the bind entries of the maps it reads
 *  (none for a plain material), and whether its maps are read at the detail the slot shows. */
export interface ReadyMaterial {
  readonly program: StandaloneMaskProgram
  readonly block: ArrayBuffer
  readonly entries: GPUBindGroupEntry[]
  readonly warm: boolean
}

/**
 * The material of a light function, ready for the programs that evaluate it apart from the atlas, or none yet: `programReady` says whether
 * the compiled program of the material is, and its textures are asked to join the colour atlas of the maps (and, once all are in, to be
 * read at the detail a slot of `slotSize` texels shows, which `warm` reports). `'waits'` while its graph waits for the material graph's
 * compiler (`graphWaits`): not drawn — never as its parameters are — yet not pending either, so a view at rest is not drawn again each
 * image meanwhile; the compiler's arrival draws it again once (`askGraphCompiler`: the frame's runtime asked it).
 */
export function readyMaterial(
  rt: WebgpuPagesRuntime,
  material: Material,
  programReady: (program: StandaloneMaskProgram) => boolean,
  slotSize: number,
): ReadyMaterial | 'waits' | undefined {
  if (graphWaits(material)) return 'waits'
  const maps = mapsOf(rt)
  const graph = usableGraphStandalone(material)
  const program: StandaloneMaskProgram = { graph, mapped: !graph && !!material.emissiveMap }
  const places = lightFunctionTextures(material).map((texture) => maps.slotOf(texture))
  const entries = standaloneMaskMapped(program) ? maps.entries() : []
  if (!programReady(program) || places.includes(undefined) || !entries) {
    for (const texture of lightFunctionTextures(material))
      if (maps.slotOf(texture) === undefined) joinTexture(rt, texture)
    return undefined
  }
  const warm = maps.warm(material, slotSize)
  const block = materialBlockOf(rt, maps, graph, material, places)
  return block && { program, block, entries, warm }
}

/** A light ready to be evaluated: its program's kernel, the bytes of its block and the block of its material. */
export interface ReadyLight {
  readonly light: StandaloneLight
  readonly kernel: Kernel<typeof SHADOW_MASK_STANDALONE_ENTRY>
  readonly mapped: boolean
  readonly bytes: number
  readonly material: ArrayBuffer
}

/** One dispatch of an image: the kernel over a light's block, at `offset` of the buffer, `bytes` long, over the tiles of the light's
 *  `slot` (its rank) in the compacted list. */
interface StandalonePass {
  readonly slot: number
  readonly kernel: Kernel<typeof SHADOW_MASK_STANDALONE_ENTRY>
  readonly offset: number
  readonly bytes: number
  /** The bind entries of the colour atlas of the maps, none for a material that reads no texture. */
  readonly maps: readonly GPUBindGroupEntry[]
}

/** What the image does with the lights apart from the atlas: the dispatches, the bits that mark the lights, the buffer of the blocks. */
export interface StandalonePrepared {
  readonly passes: readonly StandalonePass[]
  readonly flags: GPUBuffer
  readonly given: GPUBuffer | undefined
}

/**
 * The lights apart from the atlas that are ready this image, and whether one is not (`pending`) — one whose graph waits for the
 * material graph's compiler is left out and not pending (`readyMaterial`). Each light's material is
 * compiled for the kernel (`graphStandaloneOf`) and its kernel started; its textures are asked to join the colour atlas of the maps
 * and to be read at the detail a slot of `slotSize` texels shows.
 */
export function readyStandalone(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  format: AtlasFormat,
  slotSize: number,
): { ready: ReadyLight[]; pending: boolean } {
  const ready: ReadyLight[] = []
  let pending = false
  for (const light of standaloneLightFunctions(rt)) {
    const material = readyMaterial(
      rt,
      light.material,
      (p) => kernelOf(device, format, p).ready,
      slotSize,
    )
    if (material === 'waits') continue
    if (!material) {
      pending = true
      continue
    }
    if (!material.warm) pending = true
    ready.push({
      light,
      kernel: kernelOf(device, format, material.program),
      mapped: standaloneMaskMapped(material.program),
      bytes: standaloneMaskBytes(material.program),
      material: material.block,
    })
  }
  return { ready, pending }
}

/** Writes the bits that mark the lights of `ready`, one a light's slot, where they changed (`moved`). */
function writeLightBits(
  state: StandaloneState,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  ready: readonly ReadyLight[],
) {
  const words = Math.max(1, ceilDiv(rt.lights.store.count, 32))
  if (words > state.flagWords) {
    retire(device, state.flags)
    state.flags = flagsBuffer(device, words)
    state.flagWords = words
    state.flagsHeld = new Uint32Array(words)
    state.flagsNext = new Uint32Array(words)
  }
  const bits = state.flagsNext.fill(0)
  for (const { light } of ready) bits[light.slot >> 5] |= 1 << (light.slot & 31)
  state.moved = bits.some((word, at) => word !== state.flagsHeld[at])
  if (state.moved) {
    device.queue.writeBuffer(state.flags, 0, bits)
    state.flagsNext = state.flagsHeld
    state.flagsHeld = bits
  }
}

/** The blocks' buffer given back, retired with the image that may still name it: no light is ready. The next light ready makes one
 *  anew, written whatever it holds. */
function releaseBlocks(state: StandaloneState, device: GPUDevice) {
  if (!state.given) return
  retire(device, state.given)
  state.given = undefined
  state.givenStride = state.givenSize = 0
  state.blocksHeld = new Uint8Array(0)
  state.blocksNext = new Uint8Array(0)
}

/**
 * Writes the blocks of `ready` lights, a stride apart, and the bits that mark their lights, and gives the dispatches. With no
 * light, no bit is marked, no dispatch is made and the blocks' buffer is given back (`releaseBlocks`).
 */
export function uploadStandalone(
  state: StandaloneState,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  ready: readonly ReadyLight[],
): StandalonePrepared {
  writeLightBits(state, rt, device, ready)
  if (!ready.length) {
    releaseBlocks(state, device)
    return { passes: [], flags: state.flags, given: undefined }
  }
  const align = device.limits.minUniformBufferOffsetAlignment
  const stride = alignUp(maxOf(ready.map((r) => r.bytes)), align)
  const size = ready.length * stride
  if (!state.given || state.givenSize !== size || state.givenStride !== stride) {
    if (state.given) retire(device, state.given)
    state.givenStride = stride
    state.givenSize = size
    state.given = device.createBuffer({
      label: 'Trillion3D standalone light function blocks',
      size,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    state.blocksHeld = new Uint8Array(size)
    state.blocksNext = new Uint8Array(size)
    // The new buffer holds nothing: the blocks are written whatever they are.
    state.blocksHeld.fill(0xff)
  }
  const data = state.blocksNext.fill(0)
  const maps = mapsOf(rt)
  ready.forEach((r, at) => {
    writeStandaloneLight(data.buffer, at * stride, r.light.light, r.light.slot)
    data.set(new Uint8Array(r.material), at * stride + STANDALONE_LIGHT_BYTES)
  })
  if (data.some((byte, at) => byte !== state.blocksHeld[at])) {
    device.queue.writeBuffer(state.given, 0, data)
    state.blocksNext = state.blocksHeld
    state.blocksHeld = data
  }
  return {
    passes: ready.map((r, at) => ({
      slot: r.light.slot,
      kernel: r.kernel,
      offset: at * stride,
      bytes: r.bytes,
      maps: (r.mapped && maps.entries()) || [],
    })),
    flags: state.flags,
    given: state.given,
  }
}
