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
import { STANDALONE_LIGHT_BYTES, writeStandaloneLight } from '../../lightPattern/entries.ts'
import {
  standaloneLightPatterns,
  type StandaloneLight,
} from '../../../modules/lightPatterns/engine.ts'
import {
  graphWaits,
  lightPatternTextures,
  usableGraphStandalone,
  writeGraphSlot,
  type GraphSlot,
} from '../../lightPattern/graphSlot.ts'
import { MAP_BINDINGS, MAP_SAMPLER_BINDING } from '../../lightPattern/mapBindings.ts'
import { joinTexture, mapsOf, type LightPatternMaps } from '../../lightPattern/maps.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { AtlasFormat } from '../../lightPattern/renderWgsl.ts'
import { createKernel, type Kernel } from '../kernel.ts'
import type { LandingGate } from '../../deferred/compileLedger.ts'
import { shadowMaskLayoutEntries } from './kernels.ts'
import { SHADOW_MASK_STANDALONE_ENTRY } from './shadowMaskWgsl.ts'
import {
  STANDALONE_MASK_GIVEN_BINDING,
  standaloneMaskBytes,
  standaloneMaskMapped,
  standaloneMaskWgsl,
  type StandaloneMaskProgram,
} from './standaloneMaskWgsl.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/**
 * THE HOST OF THE LIGHT PATTERNS EVALUATED IN THE MASKS' KERNEL, apart from the atlas (`standaloneMaskWgsl.ts` says what the program is): which lights
 * they are (`standaloneLightPatterns`), the program of each light's material, the mask's own kernel with the material in it, compiled off the frame
 * once for each distinct material and format of the masks (`kernelOf`), the block of each light and of its material, written into one uniform buffer a light at a dynamic
 * offset, and the bits that mark the lights for the cull (`flags`, a bit a light by its rank).
 *
 * A light whose program is not compiled yet, whose texture has not joined the colour atlas of the maps, or whose map the atlas
 * lacks is left out of the image (`pending`): it is lit as one with no light pattern until it is ready, and the frame is not
 * held meanwhile (`markStandalonePending`). A map not yet read at the detail its slot of the atlas would show keeps its light in,
 * read at the detail there is. A light joining or leaving those marked (`moved`) settles the cache's light again
 * (`lightPatternsUploaded`).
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
  /** The lights ready of an image (`readyStandalone`): their records, kept from one image to the next and rewritten in place, and
   *  the answer that lists them — read before the next image asks again. */
  readonly lightsHeld: HeldLight[]
  readonly apart: { readonly ready: ReadyLight[]; pending: boolean }
  /** The dispatches of an image (`uploadStandalone`): their records, kept and rewritten in place the same way, and the answer that
   *  lists them. */
  readonly passesHeld: HeldPass[]
  readonly prepared: {
    readonly passes: StandalonePass[]
    flags: GPUBuffer
    given: GPUBuffer | undefined
  }
}

export function createStandaloneState(device: GPUDevice): StandaloneState {
  const flags = flagsBuffer(device, 1)
  return {
    device,
    flags,
    flagWords: 1,
    flagsHeld: new Uint32Array(1),
    flagsNext: new Uint32Array(1),
    givenStride: 0,
    givenSize: 0,
    blocksHeld: new Uint8Array(0),
    blocksNext: new Uint8Array(0),
    moved: false,
    lightsHeld: [],
    apart: { ready: [], pending: false },
    passesHeld: [],
    prepared: { passes: [], flags, given: undefined },
  }
}

const flagsBuffer = (device: GPUDevice, words: number) =>
  device.createBuffer({
    label: 'Trillion3D standalone light patterns',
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
  const held = kernels(device, program.graph ?? (program.mapped ? 'plain|true' : 'plain|false'))
  let kernel = held.get(format)
  if (!kernel) {
    kernel = createKernel(
      device,
      'shadow masks of a light pattern',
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

/** Whether the block of a light pattern material for the programs that evaluate it apart from the atlas is written into `held`: its
 *  graph's values (each texture at the slot of `places`), else its colour and the slot of its map; not while a texture of the graph
 *  has no slot. The block is made again only where its size moved. */
function writeMaterialBlock(
  rt: WebgpuPagesRuntime,
  maps: LightPatternMaps,
  graph: GraphSlot | undefined,
  material: Material,
  held: HeldReady,
) {
  const size = graph?.bytes ?? 16
  if (held.block.byteLength !== size) {
    held.block = new ArrayBuffer(size)
    held.bytes = new Uint8Array(held.block)
    held.colour = new Float32Array(held.block, 0, Math.min(3, size >> 2))
    held.words = new Uint32Array(held.block)
  }
  // Written over zeros, as a block made for the ask would be.
  held.bytes.fill(0)
  if (graph) return writeGraphSlot(graph, material, held.block, rt.run.graphClocks, maps.slotOf)
  held.colour.set(material.surface().emissive)
  held.words[3] = held.places[0] ?? 0
  return true
}

/** A light pattern material ready to be drawn or evaluated: its program, the block of its material and its bytes, the bind entries of
 *  the maps it reads (none for a plain material), and whether its maps are read at the detail the slot shows. One record for each
 *  material of a runtime, rewritten at each ask (`readyMaterial`): read before the material is asked again. */
export interface ReadyMaterial {
  readonly program: StandaloneMaskProgram
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly entries: readonly GPUBindGroupEntry[]
  readonly warm: boolean
}

/** What `readyMaterial` keeps of a material: its answer, written in place, the views of its block and the slots of its textures. */
interface HeldReady {
  program: { graph: GraphSlot | undefined; mapped: boolean }
  block: ArrayBuffer
  bytes: Uint8Array<ArrayBuffer>
  colour: Float32Array<ArrayBuffer>
  words: Uint32Array<ArrayBuffer>
  places: (number | undefined)[]
  entries: readonly GPUBindGroupEntry[]
  warm: boolean
}

/** The answer of each material (`HeldReady`) by runtime, made at its first ask: what it names of a runtime — the bind entries of
 *  its maps, their views and sampler — goes with the runtime, never kept by a material the page keeps after the session closed. */
const heldReady = new WeakMap<object, WeakMap<Material, HeldReady>>()

function heldReadyOf(rt: WebgpuPagesRuntime, material: Material) {
  let ofRuntime = heldReady.get(rt)
  if (!ofRuntime) heldReady.set(rt, (ofRuntime = new WeakMap()))
  let held = ofRuntime.get(material)
  if (!held) {
    const block = new ArrayBuffer(0)
    held = {
      program: { graph: undefined, mapped: false },
      block,
      bytes: new Uint8Array(block),
      colour: new Float32Array(block),
      words: new Uint32Array(block),
      places: [],
      entries: NO_ENTRIES,
      warm: false,
    }
    ofRuntime.set(material, held)
  }
  return held
}

/** The entries of a material that reads no map. */
const NO_ENTRIES: readonly GPUBindGroupEntry[] = []

/**
 * The material of a light pattern, ready for the programs that evaluate it apart from the atlas, or none yet: `programReady` says whether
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
  const held = heldReadyOf(rt, material)
  const { program, places } = held
  program.graph = graph
  program.mapped = !graph && !!material.emissiveMap
  const textures = lightPatternTextures(material)
  let missing = false
  places.length = textures.length
  for (let i = 0; i < textures.length; i++) {
    places[i] = maps.slotOf(textures[i]!)
    if (places[i] === undefined) missing = true
  }
  const entries = standaloneMaskMapped(program) ? maps.entries() : NO_ENTRIES
  if (!programReady(program) || missing || !entries) {
    for (const texture of textures) if (maps.slotOf(texture) === undefined) joinTexture(rt, texture)
    return undefined
  }
  held.entries = entries
  held.warm = maps.warm(material, slotSize)
  return writeMaterialBlock(rt, maps, graph, material, held) ? held : undefined
}

/** A light ready to be evaluated: its program's kernel, the bytes of its block and the block of its material. */
export interface ReadyLight {
  readonly light: StandaloneLight
  readonly kernel: Kernel<typeof SHADOW_MASK_STANDALONE_ENTRY>
  readonly mapped: boolean
  readonly bytes: number
  readonly material: Uint8Array<ArrayBuffer>
}

/** A light ready, as its state keeps it (`StandaloneState.lightsHeld`): rewritten at each image. */
type HeldLight = { -readonly [K in keyof ReadyLight]: ReadyLight[K] }

/** The lights apart from the atlas ready this image, and whether one is not. */
export interface StandaloneReady {
  readonly ready: readonly ReadyLight[]
  readonly pending: boolean
}

/** No light ready: one list, shared and never written. */
export const NO_READY_LIGHTS: readonly ReadyLight[] = Object.freeze([])

/** The answer of an image with no light apart from the atlas: one record, shared and never written. */
const NONE_READY: StandaloneReady = Object.freeze({ ready: NO_READY_LIGHTS, pending: false })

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

/** A dispatch, as its state keeps it (`StandaloneState.passesHeld`): rewritten at each image. */
type HeldPass = { -readonly [K in keyof StandalonePass]: StandalonePass[K] }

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
 * and to be read at the detail a slot of `slotSize` texels shows. The answer is `state`'s, rewritten at each image (none apart: one
 * shared and never written, `NONE_READY`): an image makes nothing.
 */
export function readyStandalone(
  state: StandaloneState,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  format: AtlasFormat,
  slotSize: number,
): StandaloneReady {
  const lights = standaloneLightPatterns(rt)
  if (!lights.length) return NONE_READY
  const { apart, lightsHeld } = state
  const { ready } = apart
  // Refilled in place, cut to its count at the end: emptied by `length = 0`, it gave its store back
  // and the first light ready made one at every image.
  let count = 0
  apart.pending = false
  asked.device = device
  asked.format = format
  asked.gate = rt.run.gate
  for (let at = 0; at < lights.length; at++) {
    const light = lights[at]!
    const material = readyMaterial(rt, light.material, kernelReady, slotSize)
    if (material === 'waits') continue
    if (!material) {
      apart.pending = true
      continue
    }
    if (!material.warm) apart.pending = true
    const held = (lightsHeld[count] ??= {} as HeldLight)
    held.light = light
    held.kernel = kernelOf(device, format, material.program)
    held.mapped = standaloneMaskMapped(material.program)
    held.bytes = standaloneMaskBytes(material.program)
    held.material = material.bytes
    ready[count++] = held
  }
  if (ready.length !== count) ready.length = count
  return apart
}

/** The device and the format of the masks `readyStandalone` asks the kernels of, and the session's frame gate, rewritten
 *  by each image, and whether a material's kernel is compiled over them — swapped in while it is not (`Kernel.swapped`): its
 *  landing tells the gate, a page's read waits for it —: one answer, made once. */
const asked = frameRecord({
  device: undefined as unknown as GPUDevice,
  format: 'colour' as AtlasFormat,
  gate: undefined as unknown as LandingGate,
})
const kernelReady = (program: StandaloneMaskProgram) =>
  kernelOf(asked.device, asked.format, program).swapped(asked.gate)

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
  for (let i = 0; i < ready.length; i++) {
    const { slot } = ready[i]!.light
    bits[slot >> 5] |= 1 << (slot & 31)
  }
  state.moved = !sameValues(bits, state.flagsHeld)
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
  const { prepared, passesHeld } = state
  const { passes } = prepared
  prepared.flags = state.flags
  // The dispatches are written in place, the list cut to the lights' count: emptied by `length = 0`
  // at each image, it gave its store back and the first dispatch made one.
  if (passes.length !== ready.length) passes.length = Math.min(passes.length, ready.length)
  if (!ready.length) {
    releaseBlocks(state, device)
    prepared.given = undefined
    return prepared
  }
  const align = device.limits.minUniformBufferOffsetAlignment
  let widest = 0
  for (let i = 0; i < ready.length; i++) widest = Math.max(widest, ready[i]!.bytes)
  const stride = alignUp(widest, align)
  const size = ready.length * stride
  if (!state.given || state.givenSize !== size || state.givenStride !== stride) {
    if (state.given) retire(device, state.given)
    state.givenStride = stride
    state.givenSize = size
    state.given = device.createBuffer({
      label: 'Trillion3D standalone light pattern blocks',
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
  for (let at = 0; at < ready.length; at++) {
    const r = ready[at]!
    writeStandaloneLight(data.buffer, at * stride, r.light.light, r.light.slot)
    data.set(r.material, at * stride + STANDALONE_LIGHT_BYTES)
  }
  if (!sameValues(data, state.blocksHeld)) {
    device.queue.writeBuffer(state.given, 0, data)
    state.blocksNext = state.blocksHeld
    state.blocksHeld = data
  }
  for (let at = 0; at < ready.length; at++) {
    const r = ready[at]!
    const pass = (passesHeld[at] ??= {} as HeldPass)
    pass.slot = r.light.slot
    pass.kernel = r.kernel
    pass.offset = at * stride
    pass.bytes = r.bytes
    pass.maps = (r.mapped && maps.entries()) || NO_ENTRIES
    passes[at] = pass
  }
  prepared.given = state.given
  return prepared
}
