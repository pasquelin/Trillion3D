import { sizedBuffer } from '../../../gpu/core/sizedBuffer.ts'
import { writeChanged } from '../../../gpu/core/writeChanged.ts'
import { wordsOf } from '../../../gpu/core/wordViews.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'
import { BLEND_BINDINGS } from '../../../gpu/bind/bindLayout.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { bufferEntry } from '../../../gpu/bind/liveEntries.ts'
import { ITEM_MATERIAL_WORD } from '../../../blend/items.ts'
import { FACING_MATERIAL_MASK } from '../../../blend/facing.ts'
import { blendEntries } from '../../../blend/identity.ts'
import { readByRadianceMark, radianceMarkBlendLayout } from '../../../blend/radianceMarkStage.ts'
import {
  objectShadowCastersOf,
  translucentCastersOf,
} from '../../../lighting/shadows/perObject/translucentCasters.ts'
import { volumetricShadowsOn } from '../../../lighting/shadows/vsm/frame/vsmGates.ts'
import { asksTransparentShadow } from '../../../materials/surface/transparentShadow.ts'
import {
  objectShadowHeldDrawn,
  objectShadowHoldKey,
} from '../../../lighting/shadows/perObject/objectShadowHold.ts'
import type { ObjectShadowFrame } from './objectShadowFrame.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { objectShadowDrawLayout } from '../../../blend/objectShadow/objectShadowStage.ts'
import { WATER_GROUP, waterExclusionRevision, waterTableGroup } from '../../water/engine.ts'
import { objectShadowClipMatrix } from '../../../blend/objectShadow/objectShadowClip.ts'
import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import { publishObjectShadowRead } from '../../../blend/objectShadow/objectShadowSelf.ts'
import {
  objectShadowDrawStates,
  releaseObjectShadowDraw,
  type ObjectShadowDrawState,
} from '../../../blend/objectShadow/objectShadowDraw.ts'
import { clockMoves } from '../../../materials/graph/clocks.ts'
import { countCasting, forFinest } from './objectShadowCasting.ts'

import {
  OBJECT_SHADOW_DRAW_BINDING,
  OBJECT_SHADOW_DRAW_FLOATS,
  OBJECT_SHADOW_MATERIAL_VECS,
  OBJECT_SHADOW_MATERIALS_BINDING,
} from '../../../blend/objectShadow/objectShadowWgsl.ts'
import {
  MATERIAL_TRANSLUCENT_SHADOW_RULES,
  TRANSLUCENT_MULTIPLE_SCATTERING_EXTINCTION_DEFAULT as EXTINCTION_DEFAULT,
} from '../../../../../sdk-core/src/contracts/translucentObjectShadowOptions.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'

/**
 * THE DEPTH PASS OF THE TRANSLUCENT OBJECT SHADOWS: for each subject of the frame (a light x object pair, `ObjectShadowFrame`), the translucent
 * surfaces of the object are drawn from the light into the rectangle of its atlas slot, the two coefficient targets of the atlas added into
 * (`blend/objectShadow/objectShadowWgsl.ts`), after the transparents were prepared for the image (`prepareBlend`) and before the lights' shadow reads the atlases
 * back (`objectShadowProject.ts`). The atlases are cleared at the pass's start, so a border or a rectangle nothing draws in holds no density.
 *
 * What a subject draws is the whole object at its finest level, from the light: the clusters of level 0 of its caster's translucent items
 * (`TransparentTable.isFinest`), not the camera's cut, written once, caster after caster, into an instance buffer of the pass's own (the blend's
 * `planInstances` binding of the items group is replaced by it in the pass's group, so the blends' instance list holds no room for it) and drawn in one
 * call per subject over its caster's range alone, culled by the light's own frustum as the rasterizer clips them (a layer adds, so the order does not
 * matter, and no plan, verdict or camera cut is involved). The ranges are rewritten when the casters, the items or the table moved; the materials'
 * shadow properties are a table of their own by material rank (`osMaterials`), written from the contract where the scene or the casting moved, bound by
 * this pass alone. The subjects' draw uniforms are one dynamic offset each into one uniform buffer, written together once an image. The pass's state belongs to the view
 * (`viewKey`): its draws' buffer, instances and materials are its own, so a view's offsets and writes never meet another's, and one view letting go leaves the others'. The atlases are cleared
 * at the pass's start; where the pass cannot run (the transparents not prepared, the stage compiling, nothing to draw) the frame stays undrawn
 * (`ObjectShadowFrame.drawn`) and the projections read nothing.
 */

const SLOT_BYTES = 256
const SLOT_FLOATS = SLOT_BYTES / 4

function stateOf(rt: WebgpuPagesRuntime, device: GPUDevice): ObjectShadowDrawState {
  const key = viewKey(rt.gpu)
  let state = objectShadowDrawStates.get(key)
  if (state?.device !== device) {
    if (state) releaseObjectShadowDraw(rt)
    objectShadowDrawStates.set(
      key,
      (state = {
        device,
        draws: undefined,
        drawFloats: new Float32Array(SLOT_FLOATS),
        casting: new Uint32Array(1),
        ranges: new Uint32Array(2),
        cursors: new Uint32Array(1),
        placeOf: new Map(),
        clusters: new Uint32Array(2),
        clusterCount: 0,
        instances: undefined,
        materials: undefined,
        materialWords: new Float32Array(0),
        casters: undefined,
        volumetric: false,
        blend: undefined,
        items: -1,
        retires: -1,
        epoch: -1,
        table: undefined,
        castingEpoch: 0,
        materialCasting: -1,
        materialScene: -1,
        group: undefined,
        drawnEpoch: -1,
        drawnScene: -1,
        drawnResources: -1,
        drawnCasting: -1,
        drawnAtlas: undefined,
        drawnPipeline: undefined,
        drawnWater: -1,
        identity: createWebgpuBindIdentity(2),
        itemsGroup: undefined,
      }),
    )
  }
  return state
}

/**
 * The casters' cluster ranges and the items that cast, written where the casters, the items — a class move's park or move back among
 * them (`retireRevision`) — or the table moved since they were: for each caster in turn, the clusters of the finest level of its items
 * (`countCasting`), as the instances (item, entry) the vertex stage reads, in the pass's own instance buffer. Returns whether there is
 * something to draw.
 */
function writeObjects(rt: WebgpuPagesRuntime, device: GPUDevice, state: ObjectShadowDrawState) {
  const { blendState } = rt
  const { blendGpu, verdictEpoch, table, retireRevision } = blendState
  // The switch read once: the casters' list is chosen under it, and the surfaces cast by it.
  const volumetric = volumetricShadowsOn(rt)
  const casters = translucentCastersOf(rt, volumetric)
  const count = blendGpu.length
  if (!table) return false
  if (
    state.casters === casters &&
    state.volumetric === volumetric &&
    state.items === count &&
    state.blend === blendGpu &&
    state.retires === retireRevision &&
    state.epoch === verdictEpoch &&
    state.table === table
  )
    return state.clusterCount > 0
  countCasting(state, blendGpu, casters, volumetric, table)
  const { ranges, cursors, casting } = state
  let total = 0
  for (let c = 0; c < casters.length; c++) {
    ranges[c * 2] = total
    total += ranges[c * 2 + 1]!
    cursors[c] = 0
  }
  state.clusters = resized(state.clusters, total * 2)
  const { clusters } = state
  for (let i = 0; i < count; i++) {
    if (!casting[i]) continue
    const place = casting[i]! - 1
    forFinest(table, blendGpu[i]!, (entry) => {
      const slot = ranges[place * 2]! + cursors[place]!
      cursors[place] = cursors[place]! + 1
      clusters[slot * 2] = i
      clusters[slot * 2 + 1] = entry
    })
  }
  if (total) {
    state.instances = sizedBuffer(
      device,
      state.instances,
      total * 8,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      'Trillion3D translucent object shadow instances',
    )
    device.queue.writeBuffer(state.instances, 0, clusters, 0, total * 2)
  }
  state.clusterCount = total
  state.casters = casters
  state.volumetric = volumetric
  state.blend = blendGpu
  state.items = count
  state.retires = retireRevision
  state.epoch = verdictEpoch
  state.table = table
  state.castingEpoch++
  return total > 0
}

/**
 * The law of the shadow a surface casts, into its row of the per-material table at `at`: the density scale, the start offset (centimetres)
 * and the self shadow's density scale, second density scale and second weight. A surface that asks its shadow (`transparentShadow`), a pane,
 * casts one as dark as it is opaque (its density its opacity, unscaled) from the pane itself (no offset), and does not shadow itself (a thin
 * layer has no depth to shadow, and the series that rebuilds the density on the layer itself rings there, in bands across the pane). Any
 * other casts by the volumetric shadow's settings (`castVolumetricTranslucentShadow`), their defaults where unset.
 */
function writeShadowLaw(words: Float32Array, at: number, m: PageSurface) {
  const rules = MATERIAL_TRANSLUCENT_SHADOW_RULES
  const pane = asksTransparentShadow(m)
  words[at] = pane
    ? 1
    : (m.translucentShadowDensityScale ?? rules.translucentShadowDensityScale.default)
  words[at + 1] = pane
    ? 0
    : (m.translucentShadowStartOffset ?? rules.translucentShadowStartOffset.default)
  words[at + 2] = pane
    ? 0
    : (m.translucentSelfShadowDensityScale ?? rules.translucentSelfShadowDensityScale.default)
  words[at + 3] = pane
    ? 0
    : (m.translucentSelfShadowSecondDensityScale ??
      rules.translucentSelfShadowSecondDensityScale.default)
  words[at + 4] = pane
    ? 0
    : (m.translucentSelfShadowSecondOpacity ?? rules.translucentSelfShadowSecondOpacity.default)
}

/**
 * The per-material table (`osMaterials`), by material rank, from the surfaces of the casters' items: for each, the density scale of its shadow, its
 * start offset, the self shadow's scales and weight, the backscattering exponent and the extinction (the contract's `Material` fields, their
 * defaults where unset). Made again only where the casting or the scene's revision moved (a material edit moves it), and then only the words that differ go
 * up (`writeChanged`); only the materials of items that cast hold a row. False while the items' records do not exist: there is no table to draw with.
 */
function writeMaterials(rt: WebgpuPagesRuntime, device: GPUDevice, state: ObjectShadowDrawState) {
  const { blendGpu, itemInts, itemWords } = rt.blendState
  if (!itemInts) return false
  const scene = rt.run.gate.revisions.scene
  if (
    state.materials &&
    state.materialCasting === state.castingEpoch &&
    state.materialScene === scene
  )
    return true
  const rules = MATERIAL_TRANSLUCENT_SHADOW_RULES
  const rows = OBJECT_SHADOW_MATERIAL_VECS * 4
  let most = 0
  for (let i = 0; i < blendGpu.length; i++)
    if (state.casting[i])
      most = Math.max(most, itemInts[i * itemWords + ITEM_MATERIAL_WORD]! & FACING_MATERIAL_MASK)
  const length = (most + 1) * rows
  state.materialWords = resized(state.materialWords, length)
  const words = state.materialWords
  words.fill(0, 0, length)
  for (let i = 0; i < blendGpu.length; i++) {
    if (!state.casting[i]) continue
    const m = blendGpu[i]!.surface
    const at = (itemInts[i * itemWords + ITEM_MATERIAL_WORD]! & FACING_MATERIAL_MASK) * rows
    const extinction = m.translucentMultipleScatteringExtinction ?? EXTINCTION_DEFAULT
    writeShadowLaw(words, at, m)
    words[at + 5] =
      m.translucentBackscatteringExponent ?? rules.translucentBackscatteringExponent.default
    words[at + 8] = extinction[0]
    words[at + 9] = extinction[1]
    words[at + 10] = extinction[2]
  }
  const buffer = sizedBuffer(
    device,
    state.materials,
    Math.max(rows * 4, length * 4),
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    'Trillion3D translucent object shadow materials',
  )
  if (buffer !== state.materials) {
    state.materials = buffer
    state.group = undefined
  }
  writeChanged(device, buffer, wordsOf(words), 0, length)
  state.materialCasting = state.castingEpoch
  state.materialScene = scene
  return true
}

/** The pass's items group: the mark stage's layout over the blend's resources, but for the instance list, which is the pass's own. */
function itemsGroupOf(rt: WebgpuPagesRuntime, device: GPUDevice, state: ObjectShadowDrawState) {
  // The material records the item records named go up before a group names their texture.
  rt.vis.materialTable.viewFor(device)
  const { identity } = state
  identity.entries[0] ??= blendEntries(rt)
    .filter(readByRadianceMark)
    .map((entry) =>
      entry.binding === BLEND_BINDINGS.planInstances
        ? bufferEntry(entry.binding, () => state.instances)
        : entry,
    )
  const layout = radianceMarkBlendLayout(device)
  if (identity.entriesMoved(layout)) state.itemsGroup = undefined
  return (state.itemsGroup ??= device.createBindGroup({
    label: 'Trillion3D translucent object shadow depth items',
    layout,
    entries: identity.entries[0],
  }))
}

/** What the atlases are drawn from, as the last image drew them (`ObjectShadowDrawState.drawn*`) and as this image has them. */
export interface DrawnKey {
  readonly animated: boolean
  readonly epoch: number
  readonly heldDrawn: boolean
  readonly scene: number
  /** The resources' revision: a texture that lands moves an opacity the atlases were drawn with. */
  readonly resources: number
  readonly atlas: unknown
  readonly pipeline: unknown
  readonly water: number
}

/** @internal Whether a graph the atlases are drawn with moves them at this image (`DrawnKey.animated`): a blended graph whose opacity or
 *  vertex offset — what the depth stage reads, kept as one word with the programs (`objectShadowClocks`) — reads a clock that moved since
 *  the view's last image (`clockMoves`),
 *  not a paused world's, nor while a reference stands it. A clock its colour alone reads moves nothing, and the opaque classes' graphs
 *  (`WebgpuVis.graphsAnimated`) draw nothing in the atlases. A view that holds still draws while a blended graph's clock moves, an
 *  object out of it included (the every-image term `blendGraphsAnimated`): the atlas a shadow in view comes from is drawn with it. */
export const atlasGraphsMove = (
  rt: Parameters<typeof clockMoves>[0] & {
    vis: { blendPipelines?: { readonly shadowClocks?: number } | undefined }
  },
) => clockMoves(rt, rt.vis.blendPipelines?.shadowClocks ?? 0)

/** @internal Whether the atlases are as the last image drew them, so that nothing is drawn or copied again: no graph reads time, and the hold's epoch, the scene, the resources, the casting, the atlas texture, the draw pipeline and the water volumes' revision are the same. */
export const atlasesAsDrawn = (
  state: Pick<
    ObjectShadowDrawState,
    | 'drawnEpoch'
    | 'drawnScene'
    | 'drawnResources'
    | 'drawnCasting'
    | 'castingEpoch'
    | 'drawnAtlas'
    | 'drawnPipeline'
    | 'drawnWater'
  >,
  now: DrawnKey,
) =>
  !now.animated &&
  now.heldDrawn &&
  state.drawnEpoch === now.epoch &&
  state.drawnScene === now.scene &&
  state.drawnResources === now.resources &&
  state.drawnCasting === state.castingEpoch &&
  state.drawnAtlas === now.atlas &&
  state.drawnPipeline === now.pipeline &&
  state.drawnWater === now.water

/**
 * Draws the subjects of `frame` into its atlases; the number of draws encoded. None where the transparents were not prepared for this image, the
 * stage is still compiling (started ahead, `startObjectShadowStage`; asked here, the last resort), the casters have no cluster to draw, or no subject has a slot: the frame stays undrawn then (`drawn`), its
 * atlases hold a past image's and the projections skip them.
 */
export function encodeObjectShadowDepths(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  frame: ObjectShadowFrame,
) {
  frame.drawn = false
  const state = drawReady(rt, device)
  const pipelines = rt.vis.blendPipelines
  const pipeline = state && pipelines?.objectShadow.at(0)
  if (!state || !pipeline) return 0
  const cut = pipelines!.objectShadowCut
  const scene = rt.run.gate.revisions.scene
  const resources = rt.run.gate.revisions.resources
  const water = cut ? waterExclusionRevision(rt, device) : 0
  // The atlases as the last image drew them (the same subjects, light frames, slots, casting, scene, resources, atlas texture, pipeline and water volumes, no graph reading a clock that moved): nothing is
  // drawn or copied again, the records are made as ever. The hold's tuple is taken once, after the decision.
  if (atlasesAsDrawn(state, drawnKeyOf(rt, state, frame, scene, resources, pipeline, water))) {
    frame.drawn = true
    publishObjectShadowRead(rt, device, encoder, frame, readInput(rt, state), false)
    return 0
  }
  state.drawnEpoch = -1
  const group = drawsGroupOf(device, state, frame.subjects.length)
  const encoded = drawAtlases(rt, device, encoder, frame, state, pipeline, group, cut)
  // The subjects' uniforms, all at once.
  if (encoded)
    device.queue.writeBuffer(
      state.draws!,
      0,
      state.drawFloats,
      0,
      (encoded - 1) * SLOT_FLOATS + OBJECT_SHADOW_DRAW_FLOATS,
    )
  rt.run.gpuDrawCalls += encoded
  // The translucent surfaces' own shadow: the records of the sun's subjects, the atlas copied where the device reads it from a buffer.
  if (encoded) {
    publishObjectShadowRead(rt, device, encoder, frame, readInput(rt, state))
    // The key is taken once, with the frame drawn, as the hold takes it after this pass.
    if (frame.drawn) noteDrawn(state, frame, scene, resources, pipeline, water)
  }
  return encoded
}

/** What the atlases of `frame` were drawn from, which the next image compares (`atlasesAsDrawn`): the hold's key, the scene's and
 *  the resources' revisions, the casting, the atlas texture, the draw pipeline and the water volumes' revision. */
function noteDrawn(
  state: ObjectShadowDrawState,
  frame: ObjectShadowFrame,
  scene: number,
  resources: number,
  pipeline: GPURenderPipeline,
  water: number,
) {
  state.drawnEpoch = objectShadowHoldKey(frame)
  state.drawnScene = scene
  state.drawnResources = resources
  state.drawnCasting = state.castingEpoch
  state.drawnAtlas = frame.atlases.texture
  state.drawnPipeline = pipeline
  state.drawnWater = water
}

/** The stage's state, its objects and their materials written, ready to draw the atlases with once its pipeline is there; none where
 *  the transparents were not prepared for this image, the stage is still compiling (asked here, the last resort) or the items and
 *  their materials do not exist yet (`encodeObjectShadowDepths`). */
function drawReady(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { blendState, vis, run } = rt
  if (blendState.preparedFrame !== run.frame || !vis.blendPipelines) return undefined
  const { blendPipelines } = vis
  const set = blendPipelines.objectShadow
  if (!set.ready) {
    set.ask()
    return undefined
  }
  const state = stateOf(rt, device)
  if (!writeObjects(rt, device, state)) return undefined
  // No draw until the items and their materials exist.
  if (!writeMaterials(rt, device, state) || !state.materials) return undefined
  return state
}

/** The group that binds the buffer of the subjects' draws (`state.draws`), sized for `subjects` of them, with the materials' table:
 *  made again where the buffer grew. */
function drawsGroupOf(device: GPUDevice, state: ObjectShadowDrawState, subjects: number) {
  state.drawFloats = resized(state.drawFloats, Math.max(1, subjects) * SLOT_FLOATS)
  const draws = sizedBuffer(
    device,
    state.draws,
    state.drawFloats.byteLength,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    'Trillion3D translucent object shadow draws',
  )
  if (draws !== state.draws) {
    state.draws = draws
    state.group = undefined
  }
  return (state.group ??= device.createBindGroup({
    label: 'Trillion3D translucent object shadow depth',
    layout: objectShadowDrawLayout(device),
    entries: [
      {
        binding: OBJECT_SHADOW_DRAW_BINDING,
        resource: { buffer: draws, size: OBJECT_SHADOW_DRAW_FLOATS * 4 },
      },
      { binding: OBJECT_SHADOW_MATERIALS_BINDING, resource: { buffer: state.materials! } },
    ],
  }))
}

/** Draws each atlas that holds a slot, a pass each, its subjects in their slots, their draws written into `state.drawFloats`; the
 *  number of draws encoded. `cut`: the variant that cuts the water's surface inside an exclusion volume, which reads the volumes'
 *  table. */
function drawAtlases(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  frame: ObjectShadowFrame,
  state: ObjectShadowDrawState,
  pipeline: GPURenderPipeline,
  group: GPUBindGroup,
  cut: boolean,
) {
  const { subjects, atlases } = frame
  const items = itemsGroupOf(rt, device, state)
  const casters = objectShadowCastersOf(rt)
  const { vertexShift, maxVertexWords } = rt.blendState
  const { drawFloats } = state
  let encoded = 0
  for (let index = 0; index < atlases.atlases.length; index++) {
    if (!holdsSlot(atlases.slots, index)) continue
    const pass = encoder.beginRenderPass(passOf(atlases.atlases[index]!.views))
    frame.drawn = true
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, items)
    if (cut) pass.setBindGroup(WATER_GROUP, waterTableGroup(rt, device))
    for (let k = 0; k < subjects.length; k++) {
      const slot = atlases.slots[k]
      if (slot?.atlas !== index) continue
      const subject = subjects[k]!
      const place = subject.place
      const first = state.ranges[place * 2]!
      const held = state.ranges[place * 2 + 1]!
      if (!held) continue
      const p = subject.projection
      const at = encoded * SLOT_FLOATS
      objectShadowClipMatrix(p, drawFloats, at)
      drawFloats[at + 16] = p.invMaxSubjectDepth
      drawFloats[at + 17] = p.directional ? 1 : 0
      drawFloats[at + 18] =
        casters[place]!.node.matrixWorld.getMaxScaleOnAxis() / (p.maxSubjectZ - p.minSubjectZ)
      pass.setViewport(slot.x + p.border, slot.y + p.border, p.resolutionX, p.resolutionY, 0, 1)
      drawOffset[0] = encoded * SLOT_BYTES
      pass.setBindGroup(1, group, drawOffset)
      pass.draw(maxVertexWords, held, first << vertexShift, 0)
      encoded++
    }
    pass.end()
  }
  return encoded
}

/** A draw's slot in the draws' buffer, written at each draw. */
const drawOffset = new Uint32Array(1)

/** Whether a subject's slot lies in atlas `index`. */
function holdsSlot(slots: ObjectShadowFrame['atlases']['slots'], index: number) {
  for (let k = 0; k < slots.length; k++) if (slots[k]?.atlas === index) return true
  return false
}

/** The pass that clears and draws an atlas's views, made once for the views (kept by them). */
const passes = new WeakMap<object, GPURenderPassDescriptor>()
function passOf(views: readonly GPUTextureView[]) {
  let held = passes.get(views)
  if (!held)
    passes.set(
      views,
      (held = {
        label: 'Trillion3D translucent object shadow depth',
        colorAttachments: views.map((view) => ({
          view,
          loadOp: 'clear' as const,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          storeOp: 'store' as const,
        })),
      }),
    )
  return held
}

/** What the depth pass tells the table of the translucent surfaces' own shadow of the items (`publishObjectShadowRead`): the casting,
 *  the items' count and the materials' rows, and each item's material rank read from the item records (`ints`, `words` a record). */
interface ReadInput {
  casting: Uint32Array
  count: number
  materialWords: Float32Array
  ints: Uint32Array
  words: number
  readonly materialRank: (item: number) => number
}

/** What a view's pass hands on at each image, held by its state and refilled: the key its atlases are compared by
 *  (`atlasesAsDrawn`) and what the translucent surfaces' own shadow is told (`ReadInput`). */
interface Handed {
  readonly key: { -readonly [K in keyof DrawnKey]: DrawnKey[K] }
  readonly input: ReadInput
}
const handed = new WeakMap<ObjectShadowDrawState, Handed>()

/** The record `state` hands on, made at its first image. */
function handedOf(state: ObjectShadowDrawState) {
  let h = handed.get(state)
  if (!h) {
    const input: ReadInput = {
      casting: state.casting,
      count: 0,
      materialWords: state.materialWords,
      ints: new Uint32Array(0),
      words: 0,
      materialRank: (i) =>
        input.ints[i * input.words + ITEM_MATERIAL_WORD]! & FACING_MATERIAL_MASK,
    }
    const key: Handed['key'] = {
      animated: false,
      epoch: -1,
      heldDrawn: false,
      scene: -1,
      resources: -1,
      atlas: undefined,
      pipeline: undefined,
      water: -1,
    }
    handed.set(state, (h = { key, input }))
  }
  return h
}

/** The key of this image's atlases (`DrawnKey`), held by `state` and refilled. */
function drawnKeyOf(
  rt: WebgpuPagesRuntime,
  state: ObjectShadowDrawState,
  frame: ObjectShadowFrame,
  scene: number,
  resources: number,
  pipeline: GPURenderPipeline,
  water: number,
) {
  const { key } = handedOf(state)
  key.animated = atlasGraphsMove(rt)
  key.epoch = frame.hold.epoch
  key.heldDrawn = objectShadowHeldDrawn(frame)
  key.scene = scene
  key.resources = resources
  key.atlas = frame.atlases.texture
  key.pipeline = pipeline
  key.water = water
  return key
}

/** What the depth pass tells the table of the translucent surfaces' own shadow of the items, held by `state` and refilled. */
function readInput(rt: WebgpuPagesRuntime, state: ObjectShadowDrawState) {
  const { input } = handedOf(state)
  input.casting = state.casting
  input.count = rt.blendState.blendGpu.length
  input.materialWords = state.materialWords
  input.ints = rt.blendState.itemInts!
  input.words = rt.blendState.itemWords
  return input
}
