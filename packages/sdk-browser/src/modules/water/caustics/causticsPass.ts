import { CAUSE } from '../../../diagnostic/why/names.ts'
import {
  WATER_CAUSTICS_LAY_PASS,
  WATER_CAUSTICS_LEVELS_PASS,
  WATER_CAUSTICS_PASS,
  WATER_CAUSTICS_REACH_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { Written } from '../../../frame/frameRecord.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import { createCachedGroup } from '../../../gpu/bind/cachedGroup.ts'
import { namedEntries, namedGroup } from '../../../gpu/core/computeBindings.ts'
import { commitOnSubmit, retire } from '../../../gpu/core/frameRetire.ts'
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { arrayLevelView, arrayView, layerLevelView } from '../../../gpu/core/textureViews.ts'
import { storageBuffer } from '../../../gpu/core/storageBuffer.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import { readThinWaterSetting } from '../../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { compiledOrSwapped } from '../../../lighting/deferred/compileLedger.ts'
import type { MaskContributor, PagedShadowProjectionLight } from '../../shadows/engine.ts'
import { causticKit, type CausticKit } from './causticKit.ts'
import { planCaustics, type CausticPlan, type CausticView } from './causticPlan.ts'
import {
  CAUSTIC_DRAW_BINDINGS as D,
  CAUSTIC_LAY_BINDINGS as L,
  CAUSTIC_LEVEL_BINDINGS as M,
  CAUSTIC_MAP_FLOATS,
  CAUSTIC_MAP_LEVELS,
  CAUSTIC_MAP_SIDE,
  CAUSTIC_MAP_TEXTURE,
  CAUSTIC_SAMPLES_TEXTURE,
  CAUSTIC_DRAW_WORDS,
  CAUSTIC_QUADS,
  CAUSTIC_REACH_AT,
  CAUSTIC_REACH_BINDINGS as R,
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
  readonly allLevels: GPUTextureView
  readonly drawGroup: ReturnType<typeof createCachedGroup>
  readonly reachGroup: ReturnType<typeof createCachedGroup>
  readonly layGroup: ReturnType<typeof createCachedGroup>
  /** The rectangle's words of `view`. */
  readonly rect: Uint32Array
  /** What the plan reads of the image, written in place, and the depth it is laid over. */
  readonly image: Written<CausticView> & { depth?: GPUTextureView }
  readonly contributor: MaskContributor
  mapRevision: number
  revision: number
  drawn: number
  whole: boolean
  seen: number
}

const views = new WeakMap<object, Held>()

/** What an image names before its first plan. */
const NO_CAMERA: CausticView['cam'] = {
  eye: new Float64Array(3),
  view: new Float64Array(16),
  perspective: 1,
}

const NO_IMAGE: CausticView = {
  items: [],
  cam: NO_CAMERA,
  projection: NO_CAMERA.view,
  sun: NO_CAMERA.eye,
  layer: 0,
  width: 0,
  height: 0,
  fadeDepth: 0,
}

/** The map and its samples, the passes that draw each window and the groups that make each level. */
function makeTextures(device: GPUDevice, kit: CausticKit) {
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
    levels: Array.from({ length: CAUSTIC_MAP_LEVELS - 1 }, (_, level) =>
      namedGroup(device, kit.levelLayout, M, {
        finer: arrayLevelView(texture, level),
        coarser: arrayLevelView(texture, level + 1),
      }),
    ),
    allLevels: arrayView(texture),
  }
}

function makeHeld(device: GPUDevice, kit: CausticKit): Held {
  const textures = makeTextures(device, kit)
  const planned = new Float32Array(CAUSTIC_VIEW_FLOATS)
  const held: Held = {
    device,
    ...textures,
    mapBuffer: uniformBuffer(device, `${LABEL} map`, CAUSTIC_MAP_FLOATS * 4),
    viewBuffer: uniformBuffer(device, `${LABEL} view`, CAUSTIC_VIEW_FLOATS * 4),
    reachBuffer: storageBuffer(
      device,
      WATER_CAUSTICS_REACH_PASS,
      CAUSTIC_REACH_WORDS * 4,
      GPUBufferUsage.INDIRECT,
    ),
    waveBuffer: undefined,
    map: new Float32Array(CAUSTIC_MAP_FLOATS),
    view: planned,
    waves: new Float32Array(0),
    origin: new Float64Array(2),
    sent: {
      map: new Float32Array(CAUSTIC_MAP_FLOATS),
      view: new Float32Array(CAUSTIC_VIEW_FLOATS),
      waves: new Float32Array(0),
    },
    drawGroup: createCachedGroup(),
    reachGroup: createCachedGroup(),
    layGroup: createCachedGroup(),
    rect: new Uint32Array(planned.buffer, CAUSTIC_VIEW_AT.rect * 4, 4),
    image: { ...NO_IMAGE },
    contributor: {
      sun(encoder, _lights, _suns, sunMask) {
        const depth = held.image.depth!
        drawMap(encoder, kit, held, depth)
        lay(encoder, kit, held, depth, sunMask)
      },
      get holdKey() {
        return held.revision
      },
    },
    mapRevision: 0,
    revision: 0,
    drawn: 0,
    whole: false,
    seen: 0,
  }
  return held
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
    held.waveBuffer = device.createBuffer({
      label: `${LABEL} waves`,
      size: held.waves.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
    // No float equals a NaN: the first words are always sent.
    sent.waves = new Float32Array(held.waves.length).fill(NaN)
  }
  const waves = follow(device, held.waveBuffer, sent.waves, held.waves),
    map = follow(device, held.mapBuffer, sent.map, held.map),
    view = follow(device, held.viewBuffer, sent.view, held.view)
  if (waves || map) held.mapRevision++
  if (waves || map || view) held.revision++
}

/** A map drawn whole: every slice of every window. */
const WHOLE = (() => {
  const words = new Uint32Array(CAUSTIC_REACH_WORDS),
    slices = CAUSTIC_SLICES.length,
    { slices: listed, used } = CAUSTIC_REACH_AT
  for (let window = 0; window < CAUSTIC_WINDOWS; window++) {
    words.set(
      [CAUSTIC_ROW_VERTICES, slices * CAUSTIC_QUADS, window * CAUSTIC_WINDOW_VERTEX, 0],
      window * CAUSTIC_DRAW_WORDS,
    )
    for (let slice = 0; slice < slices; slice++) words[listed + window * slices + slice] = slice
    words[used + window] = (1 << slices) - 1
  }
  return words
})()

const REACH_PASS: GPUComputePassDescriptor = { label: WATER_CAUSTICS_REACH_PASS }
const LEVELS_PASS: GPUComputePassDescriptor = { label: WATER_CAUSTICS_LEVELS_PASS }
const LAY_PASS: GPUComputePassDescriptor = { label: WATER_CAUSTICS_LAY_PASS }

/** Dispatches a kernel of 8 by 8 pixels over the water's rectangle, one pixel of each square of `step`. */
function overRect(pass: GPUComputePassEncoder, { rect }: Held, step = 1) {
  const side = 8 * step
  pass.dispatchWorkgroups(ceilDiv(rect[2]! - rect[0]!, side), ceilDiv(rect[3]! - rect[1]!, side))
}

/** Finds the slices the image's floor lies between (`CAUSTIC_REACH_WGSL`). */
function findReach(encoder: GPUCommandEncoder, kit: CausticKit, held: Held, depth: GPUTextureView) {
  encoder.clearBuffer(held.reachBuffer)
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
  overRect(pass, held, CAUSTIC_REACH_STEP)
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
  if (still) device.queue.writeBuffer(held.reachBuffer, 0, WHOLE)
  else findReach(encoder, kit, held, depth)
  const group = held.drawGroup(device, kit.drawLayout, [held.mapBuffer, held.waveBuffer], () =>
    namedEntries(D, {
      map: { buffer: held.mapBuffer },
      waves: { buffer: held.waveBuffer! },
      reach: { buffer: held.reachBuffer },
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
  levels.setPipeline(kit.level.get()!)
  for (let level = 1; level < CAUSTIC_MAP_LEVELS; level++) {
    const groups = ceilDiv(CAUSTIC_MAP_SIDE >> level, 8)
    levels.setBindGroup(0, held.levels[level - 1]!)
    levels.dispatchWorkgroups(groups, groups, CAUSTIC_WINDOWS)
  }
  levels.end()
  // An image dropped before its submit leaves the map undrawn.
  commitOnSubmit(encoder, () => {
    held.drawn = mapRevision
    held.whole = still
  })
}

/** Lays the map into the sun's layer of `sunMask`. */
function lay(
  encoder: GPUCommandEncoder,
  kit: CausticKit,
  held: Held,
  depth: GPUTextureView,
  sunMask: GPUTextureView,
) {
  const pass = encoder.beginComputePass(LAY_PASS)
  pass.setPipeline(kit.lay.get()!)
  pass.setBindGroup(
    0,
    held.layGroup(held.device, kit.layLayout, [depth, sunMask], () =>
      namedEntries(L, {
        map: { buffer: held.mapBuffer },
        view: { buffer: held.viewBuffer },
        depth,
        caustics: held.allLevels,
        linear: postSamplers(held.device).mipped,
        sunMask,
        reach: { buffer: held.reachBuffer },
      }),
    ),
  )
  overRect(pass, held)
  pass.end()
}

/**
 * THE CAUSTICS OF THE IMAGE, a contributor to the suns' mask (`MaskContributor`): the light the waves gather and spread on
 * the floor under them multiplies the shadow of the first sun, which weighs that sun's direct light alone. So a floor in
 * shadow stays dark, the other lights stay as they are, and no lighting program changes. None — nothing drawn, nothing
 * held by the projection — where no sun is projected, the view shows no water that moves, or the programs are not there yet.
 */
export function causticContributor(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  projection: Float64Array,
  lights: readonly PagedShadowProjectionLight[],
): MaskContributor | undefined {
  // Off, the default: nothing is made, and what an earlier image made is given back.
  if (!readThinWaterSetting(rt, 'thinWaterCaustics')) {
    releaseCaustics(rt.gpu)
    return undefined
  }
  const sun = lights[0],
    depth = rt.gpu.depthView
  if (sun?.type !== 'directional' || !depth) return undefined
  const kit = causticKit(device)
  if (!compiledOrSwapped(device, kit.programs, rt.run.gate, CAUSE.programLanded)) return undefined
  const key = viewKey(rt.gpu)
  let held = views.get(key)
  if (held?.device !== device) views.set(key, (held = makeHeld(device, kit)))
  const { image } = held
  image.items = rt.blendState.waterItems
  image.cam = cam
  image.projection = projection
  image.sun = sun.direction
  image.width = rt.gpu.targetSize[0]
  image.height = rt.gpu.targetSize[1]
  image.fadeDepth = readThinWaterSetting(rt, 'thinWaterCausticsDepth')
  image.depth = depth
  if (!planCaustics(held, image)) return undefined
  sendPlan(held)
  return held.contributor
}

/** The caustics a view holds given back, retired with the image that may still name them. Whether it held any. */
export function releaseCaustics(gpu: Parameters<typeof viewKey>[0]) {
  const key = viewKey(gpu),
    held = views.get(key)
  if (!held) return false
  for (const resource of [
    held.texture,
    held.samples,
    held.mapBuffer,
    held.viewBuffer,
    held.reachBuffer,
  ])
    retire(held.device, resource)
  if (held.waveBuffer) retire(held.device, held.waveBuffer)
  views.delete(key)
  return true
}
