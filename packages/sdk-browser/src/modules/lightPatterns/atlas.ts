import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { LIGHT_PATTERN_ATLAS_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { loadedView } from '../../gpu/core/passTargets.ts'
import { alignUp } from '../../../../math/src/scalar/integers.ts'
import { copyInto, sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { AtlasFormat } from '../../lighting/lightPattern/renderWgsl.ts'
import type { LightPatternMaps } from '../../lighting/lightPattern/maps.ts'
import type { GraphClocks } from '../../materials/graph/clocks.ts'
import {
  lightPatternTextures,
  usableGraphSlot,
  writeGraphSlot,
} from '../../lighting/lightPattern/graphSlot.ts'
import { compilerAbsent } from '../../materials/graph/graphCompiler.ts'
import {
  createSlotPrograms,
  GIVEN_BYTES,
  layoutOf,
  programOf,
  type SlotPrograms,
} from './slotPrograms.ts'
import { createAtlasTexture, fitAtlasTexture, type AtlasTexture } from './atlasTexture.ts'
import type { AtlasShape, LightPatternPlan } from './plan.ts'
import { clockMoves } from '../../materials/graph/clocks.ts'
import { texturesStream } from '../virtualTextures/session/engine.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/** What tells whether a clock a slot reads moved since the view's last image (`clockMoves`), and
 *  whether its session streams its textures (`texturesStream`): the runtime. */
type ClockOf = Parameters<typeof clockMoves>[0] & Parameters<typeof texturesStream>[0]

/** What the atlas keeps of a slot it drew: the material, its version, the format it was drawn in,
 *  the slots of its textures in the colour atlas (empty for none) and whether they were read at the
 *  detail the slot shows. */
type Drawn = {
  material: Material
  version: number
  format: AtlasFormat
  readonly places: (number | undefined)[]
  warm: boolean
}

/** A slot to draw: its rank in the plan, its textures' slots in the colour atlas, and whether they
 *  were read at the detail the slot shows. Kept from image to image, filled anew by each. */
type Due = { index: number; readonly places: (number | undefined)[]; warm: boolean }

/** One slot's parameters as they are written, with the views that write them: as wide as the
 *  stride, zeroed before each slot. */
interface SlotData {
  readonly buffer: ArrayBuffer
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly floats: Float32Array<ArrayBuffer>
  readonly words: Uint32Array<ArrayBuffer>
}

const slotData = (stride: number): SlotData => {
  const buffer = new ArrayBuffer(stride)
  return {
    buffer,
    bytes: new Uint8Array(buffer),
    floats: new Float32Array(buffer),
    words: new Uint32Array(buffer),
  }
}

/** The groups the passes bind, by the bytes a program reads and whether it is mapped
 *  (`groupKey`), and the parameters buffer and the colour atlas's entries they were made over:
 *  made again where either moved. */
interface SlotGroups {
  readonly made: Map<number, GPUBindGroup>
  given?: GPUBuffer
  entries?: readonly GPUBindGroupEntry[]
}

/** What the atlas holds: its texture, its programs, the slots it drew by cell, the buffer of their
 *  parameters (one aligned stride a slot), whether the last image left a slot undrawn and the
 *  clocks its slots read; and what each image fills anew: the slots due, the places of the slot
 *  read, the parameters written and the groups bound. */
interface Atlas {
  readonly device: GPUDevice
  readonly texture: AtlasTexture
  readonly programs: SlotPrograms
  /** By the cell of the grid (`AtlasSlot.cell`), none where the plan holds no material: a material keeps its cell from plan to
   *  plan, so a slot is drawn again only where its content moved, never where the lights' order did. */
  readonly drawn: (Drawn | undefined)[]
  readonly align: number
  /** The clocks the graphs of its slots read: the image's (`WebgpuRun.graphClocks`). */
  readonly clocks: GraphClocks
  given?: GPUBuffer
  givenSlots: number
  stride: number
  changes: number
  /** How many times a slot was drawn with other content than it held (`drawnAnew`). */
  anew: number
  waiting: boolean
  /** The clocks the graphs of the last plan's slots read (`timeReadOf`), 0 for none. */
  animated: number
  /** The image's due slots, the first `dueCount` of them. */
  readonly due: Due[]
  dueCount: number
  /** The places of the slot `dueSlots` reads, a texture's undefined where it has none. */
  readonly places: (number | undefined)[]
  data: SlotData
  readonly groups: SlotGroups
  /** The pass that draws into the texture's view (`passOf`). */
  pass?: { label: string; colorAttachments: [GPURenderPassColorAttachment] }
}

const NO_ENTRIES: readonly GPUBindGroupEntry[] = []

/** Whether the slot `kept` holds `material` as it is now, drawn in `format` over the colour atlas's
 *  slots `places`: its content, whatever the clocks it read or the detail its maps were read at. */
const holds = (
  kept: Drawn | undefined,
  material: Material,
  format: AtlasFormat,
  places: readonly (number | undefined)[],
) =>
  kept?.material === material &&
  kept.version === material.version &&
  kept.format === format &&
  sameValues(kept.places, places)

/** The parameters buffer, one aligned slot a material of the plan, `bytes` the most any takes. */
function fitGiven(atlas: Atlas, count: number, bytes: number) {
  const needed = alignUp(Math.max(bytes, GIVEN_BYTES), atlas.align)
  if (atlas.given && count <= atlas.givenSlots && needed <= atlas.stride) return
  if (atlas.given) retire(atlas.device, atlas.given)
  atlas.givenSlots = count
  if (needed > atlas.stride) atlas.data = slotData((atlas.stride = needed))
  atlas.given = uniformBuffer(
    atlas.device,
    'Trillion3D light pattern parameters',
    count * atlas.stride,
  )
}

/** The most bytes the parameters of a slot of `plan` take. */
function widestOf(plan: LightPatternPlan) {
  let widest = 0
  for (let at = 0; at < plan.slots.length; at++)
    widest = Math.max(widest, usableGraphSlot(plan.slots[at]!.material)?.bytes ?? 0)
  return widest
}

/** Queues the slot `index` as due this image, over `places`. */
function queueDue(
  atlas: Atlas,
  index: number,
  places: readonly (number | undefined)[],
  warm: boolean,
) {
  const due = (atlas.due[atlas.dueCount++] ??= { index, places: [], warm })
  due.index = index
  due.warm = warm
  copyInto(due.places, places)
}

/** The slots to draw: new ones, those whose material was written, those whose textures are not yet
 *  read at the detail the slot shows, and those that read a clock that moved since the view's last
 *  image of `rt` (`clockMoves`) — not a paused world's. A slot drawn while the session streams no
 *  texture (`texturesStream`, the virtual textures module off) is kept, its tiles answered warm, but
 *  drawn as read at the detail its pages hold, never at the one its slot shows: once they stream
 *  again it is drawn again as soon as they are. Sets `waiting` for a slot not ready: such an image is
 *  drawn again; and `animated`, the clocks the slots read. */
function dueSlots(
  atlas: Atlas,
  plan: LightPatternPlan,
  at: AtlasShape,
  format: AtlasFormat,
  maps: LightPatternMaps,
  fresh: boolean,
  rt: ClockOf,
) {
  atlas.waiting = false
  atlas.animated = 0
  atlas.dueCount = 0
  const streams = texturesStream(rt)
  const { places } = atlas
  // The material graph's compiler asked once an image, where a slot's material wears a graph.
  let absent: boolean | undefined
  for (let index = 0; index < plan.slots.length; index++) {
    const { material } = plan.slots[index]!
    // A graph waiting for the compiler is drawn once it arrived, nothing of it read meanwhile; the
    // image is not left waiting for it — a view at rest is not drawn again each image —: its arrival
    // draws the view again (the frame's runtime asked it).
    if (material.graph && (absent ??= compilerAbsent())) continue
    const textures = lightPatternTextures(material)
    let missing = false
    places.length = textures.length
    for (let t = 0; t < textures.length; t++)
      missing = (places[t] = maps.slotOf(textures[t]!)) === undefined || missing
    const warm = maps.warm(material, at.slot)
    const animated = usableGraphSlot(material)?.animated ?? 0
    const kept = atlas.drawn[plan.slots[index]!.cell]
    const same =
      holds(kept, material, format, places) &&
      (kept!.warm || !warm || !streams) &&
      !clockMoves(rt, animated)
    atlas.waiting ||= missing || !warm
    atlas.animated |= animated
    if (!missing && (fresh || !same)) queueDue(atlas, index, places, warm && streams)
  }
}

/** Writes the parameters of a due slot and draws it into its square; a slot whose program or
 *  textures are not ready is left for the next image. */
function drawSlot(
  atlas: Atlas,
  pass: GPURenderPassEncoder,
  plan: LightPatternPlan,
  at: AtlasShape,
  format: AtlasFormat,
  maps: LightPatternMaps,
  { index, places, warm }: Due,
) {
  const { material, cell, x, y } = plan.slots[index]!
  const graph = usableGraphSlot(material)
  const bytes = graph?.bytes ?? GIVEN_BYTES
  const group = groupOf(atlas, maps, bytes, places.length > 0)
  const pipeline = programOf(atlas.programs, material, at, format).get()
  if (!group || !pipeline) {
    atlas.waiting = true
    return
  }
  const { data } = atlas
  data.bytes.fill(0)
  if (graph) {
    if (!writeGraphSlot(graph, material, data.buffer, atlas.clocks, maps.slotOf)) {
      atlas.waiting = true
      return
    }
  } else {
    data.floats.set(material.surface().emissive)
    data.words[3] = places[0] ?? 0
  }
  atlas.device.queue.writeBuffer(atlas.given!, index * atlas.stride, data.buffer, 0, bytes)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group, offsetOf(atlas, index))
  const px = x * at.slot,
    py = y * at.slot
  pass.setViewport(px, py, at.slot, at.slot, 0, 1)
  pass.setScissorRect(px, py, at.slot, at.slot)
  pass.draw(3)
  // New content — a slot drawn where none was, another material, one written, another format or other maps' slots —, never a
  // clock's nor a detail's redraw: what caches the light the slot gives settles again (`drawnAnew`).
  const kept = atlas.drawn[cell]
  if (!holds(kept, material, format, places)) atlas.anew++
  const drawn = kept ?? { material, version: material.version, format, places: [], warm }
  drawn.material = material
  drawn.version = material.version
  drawn.format = format
  drawn.warm = warm
  copyInto(drawn.places, places)
  if (!kept) atlas.drawn[cell] = drawn
}

/** The one dynamic offset of the slot `index`'s group, written in place. */
const offset = [0]

const offsetOf = (atlas: Atlas, index: number) => ((offset[0] = index * atlas.stride), offset)

/** The key of a group: the bytes its program reads, and whether it binds the colour atlas. */
const groupKey = (bytes: number, mapped: boolean) => bytes * 2 + (mapped ? 1 : 0)

/** The group a pass binds, made on first ask and kept while the parameters buffer and the colour
 *  atlas's entries stand: the parameters buffer at the size a program reads, with the colour atlas's
 *  pools when mapped; none while the pools are not there. */
function groupOf(atlas: Atlas, maps: LightPatternMaps, bytes: number, mapped: boolean) {
  const entries = mapped ? maps.entries() : NO_ENTRIES
  if (!entries) return undefined
  const { groups } = atlas
  if (groups.given !== atlas.given || (mapped && groups.entries !== entries)) {
    groups.made.clear()
    groups.given = atlas.given
    if (mapped) groups.entries = entries
  }
  const key = groupKey(bytes, mapped)
  let group = groups.made.get(key)
  if (!group) {
    group = atlas.device.createBindGroup({
      layout: layoutOf(atlas.programs, bytes, mapped),
      entries: [{ binding: 0, resource: { buffer: atlas.given!, size: bytes } }, ...entries],
    })
    groups.made.set(key, group)
  }
  return group
}

/** The pass that draws into the atlas's `view`, made again where the view moved. */
function passOf(atlas: Atlas, view: GPUTextureView) {
  if (atlas.pass?.colorAttachments[0].view !== view)
    atlas.pass = {
      label: LIGHT_PATTERN_ATLAS_PASS,
      colorAttachments: [loadedView(view)],
    }
  return atlas.pass
}

/** Forgets what `drawn` kept of the cells `plan` holds no material of — of every cell where the texture is `fresh` —: a material
 *  that left the plan is held no more. */
function forgetCells(drawn: (Drawn | undefined)[], plan: LightPatternPlan, fresh: boolean) {
  const { slots } = plan
  let next = 0
  for (let cell = 0; cell < drawn.length; cell++) {
    if (!fresh && slots[next]?.cell === cell) next++
    else drawn[cell] = undefined
  }
}

/** Fits the atlas to `plan` and draws the slots that need it. */
function encodeAtlas(
  atlas: Atlas,
  encoder: GPUCommandEncoder,
  plan: LightPatternPlan,
  at: AtlasShape,
  format: AtlasFormat,
  maps: LightPatternMaps,
  rt: ClockOf,
) {
  fitAtlasTexture(atlas.texture, plan, at)
  const { fresh } = atlas.texture
  forgetCells(atlas.drawn, plan, fresh)
  if (atlas.texture.wrote) atlas.changes++
  dueSlots(atlas, plan, at, format, maps, fresh, rt)
  const { view } = atlas.texture
  if (!atlas.dueCount || !view) return
  fitGiven(atlas, plan.slots.length, widestOf(plan))
  const pass = encoder.beginRenderPass(passOf(atlas, view))
  for (let rank = 0; rank < atlas.dueCount; rank++)
    drawSlot(atlas, pass, plan, at, format, maps, atlas.due[rank]!)
  pass.end()
  atlas.changes++
}

/** The atlas's state on `device`, its texture and programs made, no slot drawn, the slots' graphs
 *  reading `clocks`. */
function newAtlas(device: GPUDevice, clocks: GraphClocks): Atlas {
  const align = device.limits.minUniformBufferOffsetAlignment
  const stride = Math.max(GIVEN_BYTES, align)
  return {
    device,
    texture: createAtlasTexture(device),
    programs: createSlotPrograms(device),
    drawn: [],
    align,
    clocks,
    givenSlots: 0,
    stride,
    changes: 0,
    anew: 0,
    waiting: false,
    animated: 0,
    due: [],
    dueCount: 0,
    places: [],
    data: slotData(stride),
    groups: { made: new Map() },
  }
}

/** What the frame reads of the atlas as its last image left it. */
function atlasReads(atlas: Parameters<typeof encodeAtlas>[0]) {
  return {
    get view() {
      return atlas.texture.view
    },
    /** Whether a texture of a material a light wears was not read at the detail its slot shows at the
     *  last image, or a slot was left undrawn: such an image is drawn again, never held. */
    get waiting() {
      return atlas.waiting
    },
    /** The clocks the slots of the last image's plan read (`timeReadOf`), 0 for none: the hold draws
     *  the view again where one moved since its last image (`clockMoves`). */
    get animated() {
      return atlas.animated
    },
    /** How many times the atlas changed — its table written, a slot drawn —: what caches the light it gave
     *  (the bounce's probes) is traced again when it moved. */
    get changes() {
      return atlas.changes
    },
    /** How many times a slot was drawn with other content than it held — new, another material, one
     *  written, another format or other maps' slots —, never for a clock that moved nor a detail read:
     *  what caches the light of the slots settles again when it moves (the surface atlas), an animated
     *  function costing it nothing. */
    get drawnAnew() {
      return atlas.anew
    },
  }
}

/**
 * THE LIGHT PATTERN ATLAS: one texture of slots in a square, one slot a material, drawn by the
 * material's own program — its graph's emission, else its colour and map — when it is new, has been
 * written, has a texture not yet read at the detail its slot shows, or reads a clock that moved;
 * below the
 * slots, the table of entries, written when the plan changes (`layout.ts`). The frame reads `view`;
 * the graphs of the slots read the image's `clocks`.
 */
export function createLightPatternAtlas(device: GPUDevice, clocks: GraphClocks) {
  const atlas = newAtlas(device, clocks)
  return joined(atlasReads(atlas), {
    /** Starts the compile of the program of `material`; the frames wait for it. */
    ask(material: Material, at: AtlasShape, format: AtlasFormat) {
      programOf(atlas.programs, material, at, format).ask()
    },
    /** The compile of the program of `material` while it is in flight, started where it was not; no
     *  frame waits for it. */
    landing(material: Material, at: AtlasShape, format: AtlasFormat) {
      const program = programOf(atlas.programs, material, at, format)
      return program.start().pending ? program.prepare() : undefined
    },
    /**
     * Fits the atlas to `plan` and draws the slots that need it: new ones, those whose material was
     * written, those whose textures are not yet read at the detail the slot shows, and those that
     * read a clock that moved since the view's last image of `rt` (`clockMoves`): a paused world's
     * slot stands. A slot whose program is not compiled yet, or whose textures have not joined the
     * colour atlas, is left for the next image.
     */
    encode(
      encoder: GPUCommandEncoder,
      plan: LightPatternPlan,
      at: AtlasShape,
      format: AtlasFormat,
      maps: LightPatternMaps,
      rt: ClockOf,
    ) {
      encodeAtlas(atlas, encoder, plan, at, format, maps, rt)
    },
    /** Gives its texture and its parameters back, retired with the image that may still name them:
     *  the session's close, or the module's stop (`releaseLightPatterns`). */
    release() {
      if (atlas.texture.texture) retire(atlas.device, atlas.texture.texture)
      if (atlas.given) retire(atlas.device, atlas.given)
    },
  })
}

/** The atlas of a device. */
export type LightPatternAtlas = ReturnType<typeof createLightPatternAtlas>
