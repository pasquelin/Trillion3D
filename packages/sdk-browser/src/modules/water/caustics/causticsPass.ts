import { CAUSE } from '../../../diagnostic/why/names.ts'
import {
  WATER_CAUSTICS_LEVELS_PASS,
  WATER_CAUSTICS_PASS,
  WATER_CAUSTICS_REACH_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import type { Written } from '../../../frame/frameRecord.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../../frame/backend/state/view.ts'
import { viewState } from '../../../frame/backend/state/viewState.ts'
import { createCachedGroup } from '../../../gpu/bind/cachedGroup.ts'
import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { commitOnSubmit, retire } from '../../../gpu/core/frameRetire.ts'
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { arrayView, layerLevelView } from '../../../gpu/core/textureViews.ts'
import { textureBytesOf } from '../../../gpu/core/textureBytes.ts'
import { storageBuffer } from '../../../gpu/core/storageBuffer.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import { readThinWaterSetting } from '../../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { WaterCausticsRead } from '../../../lighting/deferred/program.ts'
import { compiledOrSwapped } from '../../../lighting/deferred/compileLedger.ts'
import type { PagedShadowProjectionLight } from '../../shadows/engine.ts'
import { encodeWaterLevels, waterLevelGroups } from '../levels.ts'
import { imageRipples } from '../ripples/ripples.ts'
import { causticKit, type CausticKit } from './causticKit.ts'
import { waterCausticsOn } from './causticsLent.ts'
import { planCaustics, type CausticPlan } from './causticPlan.ts'
import { noFeet, type CausticView } from './causticBasins.ts'
import {
  CAUSTIC_DRAW_BINDINGS as D,
  CAUSTIC_MAP_FLOATS,
  CAUSTIC_MAP_LEVELS,
  CAUSTIC_MAP_SIDE,
  CAUSTIC_MAP_TEXTURE,
  CAUSTIC_SAMPLES_TEXTURE,
  CAUSTIC_DRAW_WORDS,
  CAUSTIC_QUADS,
  CAUSTIC_REACH_AT,
  CAUSTIC_REACH_BINDINGS as R,
  CAUSTIC_REACH_KEPT,
  CAUSTIC_REACH_STEP,
  CAUSTIC_REACH_WORDS,
  CAUSTIC_ROW_VERTICES,
  CAUSTIC_WINDOW_VERTEX,
  CAUSTIC_SLICES,
  CAUSTIC_VIEW_AT,
  CAUSTIC_VIEW_FLOATS,
  CAUSTIC_WINDOWS,
} from './layout.ts'

const LABEL = WATER_CAUSTICS_PASS
/** What a view keeps of its caustics: the map and its samples, the uniforms, the waves, and what they were last written
 *  from. `revision` moves with every word the pass reads; `drawn` is the one of the map's words the map was
 *  drawn from, `whole` whether with every slice, `seen` the one the image before met. */
interface Held extends CausticPlan {
  readonly device: GPUDevice
  kit: CausticKit
  readonly texture: GPUTexture
  readonly samples: GPUTexture
  readonly mapBuffer: GPUBuffer
  readonly viewBuffer: GPUBuffer
  /** What the image draws of the map (`CAUSTIC_REACH_AT`). */
  readonly reachBuffer: GPUBuffer
  waveBuffer: GPUBuffer | undefined
  readonly sent: { map: Float32Array; view: Float32Array; waves: Float32Array }
  readonly passes: GPURenderPassDescriptor[]
  readonly levels: GPUBindGroup[]
  readonly drawGroup: ReturnType<typeof createCachedGroup>
  readonly reachGroup: ReturnType<typeof createCachedGroup>
  /** The rectangle's words of `view`. */
  readonly rect: Uint32Array
  /** What the plan reads of the image, written in place, and the depth its floor is found in. */
  readonly image: Written<CausticView> & { depth?: GPUTextureView }
  /** The ripples the image's draw reads, none where its water shows none. */
  ripples: ReturnType<typeof imageRipples>
  /** What the sun's pass reads. */
  readonly read: WaterCausticsRead
  /** The image last planned (`RunState.frame`), none before. */
  planned: number | undefined
  mapRevision: number
  drawn: number
  whole: boolean
  seen: number
}

const TEXTURE_BYTES = [CAUSTIC_MAP_TEXTURE, CAUSTIC_SAMPLES_TEXTURE].reduce(
  (sum, texture) => sum + textureBytesOf(texture)!,
  0,
)
/** Each view's caustics, given back with the view, retired with the image that may still name them. */
const views = viewState<Held>(
  ({ device, texture, samples, mapBuffer, viewBuffer, reachBuffer, waveBuffer }) => {
    for (const resource of [texture, samples, mapBuffer, viewBuffer, reachBuffer, waveBuffer])
      if (resource) retire(device, resource)
  },
  ({ mapBuffer, viewBuffer, reachBuffer, waveBuffer }) =>
    TEXTURE_BYTES + mapBuffer.size + viewBuffer.size + reachBuffer.size + (waveBuffer?.size ?? 0),
)
/** The sessions a view of which made its caustics since they were last given back (`settleCaustics`). */
const holding = new WeakSet<WebgpuPagesRuntime>()

/** What an image names before its first plan. */
const NO_CAMERA: CausticView['cam'] = {
  eye: new Float64Array(3),
  view: new Float64Array(16),
  viewRelative: new Float64Array(16),
  perspective: 1,
}

const NO_IMAGE: CausticView = {
  items: [],
  cam: NO_CAMERA,
  projection: NO_CAMERA.view,
  sun: NO_CAMERA.eye,
  width: 0,
  height: 0,
  fadeDepth: 0,
}

/** The map and its samples, the passes that draw each window and the groups that make each level. */
function makeTextures(device: GPUDevice) {
  const texture = device.createTexture({
    label: `${LABEL} map`,
    ...CAUSTIC_MAP_TEXTURE,
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.STORAGE_BINDING,
  })
  const samples = device.createTexture({
    label: `${LABEL} samples`,
    ...CAUSTIC_SAMPLES_TEXTURE,
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  })
  const view = samples.createView()
  return {
    texture,
    samples,
    passes: Array.from({ length: CAUSTIC_WINDOWS }, (_, layer): GPURenderPassDescriptor => ({
      label: LABEL,
      colorAttachments: [
        {
          view,
          resolveTarget: layerLevelView(texture, layer, 0),
          loadOp: 'clear',
          storeOp: 'discard',
          clearValue: [0, 0, 0, 0],
        },
      ],
    })),
    levels: waterLevelGroups(device, texture, CAUSTIC_MAP_LEVELS),
    allLevels: arrayView(texture),
  }
}

function makeHeld(device: GPUDevice, kit: CausticKit): Held {
  const { allLevels, ...textures } = makeTextures(device)
  const buffers = {
    mapBuffer: uniformBuffer(device, `${LABEL} map`, CAUSTIC_MAP_FLOATS * 4),
    viewBuffer: uniformBuffer(device, `${LABEL} view`, CAUSTIC_VIEW_FLOATS * 4),
    reachBuffer: storageBuffer(
      device,
      WATER_CAUSTICS_REACH_PASS,
      CAUSTIC_REACH_WORDS * 4,
      GPUBufferUsage.INDIRECT,
    ),
  }
  const planned = new Float32Array(CAUSTIC_VIEW_FLOATS)
  return {
    device,
    kit,
    ...textures,
    ...buffers,
    read: {
      map: buffers.mapBuffer,
      view: buffers.viewBuffer,
      reach: buffers.reachBuffer,
      texture: allLevels,
      sampler: postSamplers(device).mipped,
    },
    planned: undefined,
    waveBuffer: undefined,
    map: new Float32Array(CAUSTIC_MAP_FLOATS),
    view: planned,
    waves: new Float32Array(0),
    origin: new Float64Array(2),
    feet: noFeet(),
    sent: {
      map: new Float32Array(CAUSTIC_MAP_FLOATS),
      view: new Float32Array(CAUSTIC_VIEW_FLOATS),
      waves: new Float32Array(0),
    },
    drawGroup: createCachedGroup(),
    reachGroup: createCachedGroup(),
    rect: new Uint32Array(planned.buffer, CAUSTIC_VIEW_AT.rect * 4, 4),
    image: { ...NO_IMAGE },
    ripples: undefined,
    mapRevision: 0,
    drawn: 0,
    whole: false,
    seen: 0,
  }
}

/** Sends `next` to `buffer` where it moved since `sent`; whether it did. */
function follow(
  device: GPUDevice,
  buffer: GPUBuffer,
  sent: Float32Array,
  next: Float32Array<ArrayBuffer>,
) {
  if (sameValues(sent, next)) return false
  sent.set(next)
  device.queue.writeBuffer(buffer, 0, next)
  return true
}

/** The planned words sent where they moved, the revisions moved with them. */
function sendPlan(held: Held) {
  const { device, sent } = held
  if (sent.waves.length !== held.waves.length || !held.waveBuffer) {
    if (held.waveBuffer) retire(device, held.waveBuffer)
    held.waveBuffer = storageBuffer(device, `${LABEL} waves`, held.waves.byteLength)
    // No float equals a NaN: the first words are always sent.
    sent.waves = new Float32Array(held.waves.length).fill(NaN)
  }
  const waves = follow(device, held.waveBuffer, sent.waves, held.waves),
    map = follow(device, held.mapBuffer, sent.map, held.map)
  follow(device, held.viewBuffer, sent.view, held.view)
  if (waves || map) held.mapRevision++
}

/** A map drawn whole: every slice of every window; then, for a view's first image alone, each kept for the images that look for
 *  theirs. */
const WHOLE = (() => {
  const words = new Uint32Array(CAUSTIC_REACH_WORDS),
    slices = CAUSTIC_SLICES.length,
    { slices: listed, used, kept } = CAUSTIC_REACH_AT
  for (let window = 0; window < CAUSTIC_WINDOWS; window++) {
    words.set(
      [CAUSTIC_ROW_VERTICES, slices * CAUSTIC_QUADS, window * CAUSTIC_WINDOW_VERTEX, 0],
      window * CAUSTIC_DRAW_WORDS,
    )
    for (let slice = 0; slice < slices; slice++) words[listed + window * slices + slice] = slice
    words[used + window] = (1 << slices) - 1
    words.fill(CAUSTIC_REACH_KEPT, kept + window * slices, kept + (window + 1) * slices)
  }
  return words
})()

const REACH_PASS: GPUComputePassDescriptor = { label: WATER_CAUSTICS_REACH_PASS }
const LEVELS_PASS: GPUComputePassDescriptor = { label: WATER_CAUSTICS_LEVELS_PASS }

/** Finds the slices the image's floor lies between (`CAUSTIC_REACH_WGSL`). */
function findReach(encoder: GPUCommandEncoder, kit: CausticKit, held: Held, depth: GPUTextureView) {
  const { rect } = held,
    // A group of 8 by 8 reads one pixel of each square of the step.
    side = 8 * CAUSTIC_REACH_STEP
  // The marks of the image before; how long each slice is kept stays.
  encoder.clearBuffer(held.reachBuffer, CAUSTIC_REACH_AT.used * 4, CAUSTIC_WINDOWS * 4)
  const pass = encoder.beginComputePass(REACH_PASS)
  pass.setBindGroup(
    0,
    held.reachGroup(held.device, kit.reachLayout, [depth], () =>
      namedEntries(R, {
        map: { buffer: held.mapBuffer },
        view: { buffer: held.viewBuffer },
        depth,
        reach: { buffer: held.reachBuffer },
      }),
    ),
  )
  pass.setPipeline(kit.mark.get()!)
  pass.dispatchWorkgroups(ceilDiv(rect[2]! - rect[0]!, side), ceilDiv(rect[3]! - rect[1]!, side))
  pass.setPipeline(kit.list.get()!)
  pass.dispatchWorkgroups(1)
  pass.end()
}

/** Draws the map's windows and their levels, where what they are drawn from moved since: the slices the image shows while
 *  the waves move, every one once they stand still, for no later image to draw any. */
function drawMap(encoder: GPUCommandEncoder, kit: CausticKit, held: Held, depth: GPUTextureView) {
  const { mapRevision, device } = held
  const still = held.seen === mapRevision
  held.seen = mapRevision
  if (held.drawn === mapRevision && (held.whole || !still)) return
  // How long each slice is kept stays: an image between two steps of the waves would else keep them all.
  if (still) device.queue.writeBuffer(held.reachBuffer, 0, WHOLE, 0, CAUSTIC_REACH_AT.kept)
  else findReach(encoder, kit, held, depth)
  const { ripples } = held,
    named = [held.mapBuffer, held.waveBuffer, ripples?.images]
  const group = held.drawGroup(device, kit.drawLayout, named, () =>
    namedEntries(D, {
      map: { buffer: held.mapBuffer },
      waves: { buffer: held.waveBuffer! },
      reach: { buffer: held.reachBuffer },
      ...(ripples && { images: ripples.images, sampler: ripples.sampler }),
    }),
  )
  for (let window = 0; window < CAUSTIC_WINDOWS; window++) {
    const pass = encoder.beginRenderPass(held.passes[window]!)
    pass.setPipeline(kit.draw.get()!)
    pass.setBindGroup(0, group)
    pass.drawIndirect(held.reachBuffer, window * CAUSTIC_DRAW_WORDS * 4)
    pass.end()
  }
  const levels = encoder.beginComputePass(LEVELS_PASS)
  encodeWaterLevels(levels, device, held.levels, CAUSTIC_MAP_SIDE, CAUSTIC_WINDOWS)
  levels.end()
  // An image dropped before its submit leaves the map undrawn.
  commitOnSubmit(encoder, () => {
    held.drawn = mapRevision
    held.whole = still
  })
}

/**
 * PLANS THE CAUSTICS OF THE IMAGE for its first projected sun (`lights`): the light the waves gather and spread on the floor
 * under them, which that sun's own light is multiplied by where the sun's pass lights it (`causticsReadWgsl.ts`). So a floor in
 * shadow stays dark, the other lights stay as they are, and the suns' mask is held while only the waves move. Nothing planned —
 * nothing drawn — where no sun is projected, the view shows no water that moves, or the programs are not there yet.
 */
export function planImageCaustics(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: CausticView['cam'],
  projection: Float64Array,
  lights: readonly PagedShadowProjectionLight[],
) {
  const sun = lights[0],
    depth = rt.gpu.depthView
  if (sun?.type !== 'directional' || !depth) return
  const landed = ({ programs }: CausticKit) =>
    compiledOrSwapped(device, programs, rt.run.gate, CAUSE.programLanded)
  let ripples = imageRipples(rt, device),
    kit = causticKit(device, !!ripples),
    held = views.get(rt.gpu)
  if (!landed(kit)) {
    // The waves alone while the programs that add the ripples compile, asked with them.
    kit = causticKit(device)
    if (!ripples || !landed(kit)) return
    ripples = undefined
  }
  if (held?.device !== device) {
    views.set(rt.gpu, (held = makeHeld(device, kit)))
    device.queue.writeBuffer(held.reachBuffer, 0, WHOLE)
    holding.add(rt)
  }
  const { image } = held
  held.kit = kit
  held.ripples = ripples
  image.ripples = ripples?.ripples
  image.items = rt.blendState.waterItems
  image.cam = cam
  image.projection = projection
  image.sun = sun.direction
  image.width = rt.gpu.targetSize[0]
  image.height = rt.gpu.targetSize[1]
  image.fadeDepth = readThinWaterSetting(rt, 'thinWaterCausticsDepth')
  image.depth = depth
  const planned = planCaustics(held, image)
  // The plan alone reads the scene's items: none is held past it, by a view that plans no other.
  image.items = NO_IMAGE.items
  if (!planned) return
  sendPlan(held)
  held.planned = rt.run.frame
}

/** The caustics planned for this image, none where it planned none. */
const plannedOf = (rt: WebgpuPagesRuntime) => {
  const held = views.get(rt.gpu)
  return held?.planned === rt.run.frame ? held : undefined
}

/** What the sun's pass of this image reads the caustics from (`DirectLightResources.waterCaustics`). */
export const imageCaustics = (rt: WebgpuPagesRuntime) => plannedOf(rt)?.read

/** Draws the map the image's sun pass reads, where it planned one. */
export function encodeCaustics(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const held = plannedOf(rt)
  if (held) drawMap(encoder, held.kit, held, held.image.depth!)
}

/** The caustics a view holds given back. Whether it held any. */
export const releaseCaustics = views.release

/** Gives back what every view of `rt` holds of the caustics once they are off: read each image of a world that holds water,
 *  whether it plans any or not. Water out of the image, or a sun not projected, keeps them for its return; those of a water that left go with
 *  the rest it held (`followWater`). */
export function settleCaustics(rt: WebgpuPagesRuntime) {
  if (!holding.has(rt) || waterCausticsOn(rt)) return
  holding.delete(rt)
  releaseEveryView(rt, releaseCaustics)
}
