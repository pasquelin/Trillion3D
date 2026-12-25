import { CAUSE } from '../../../diagnostic/why/names.ts'
import { WATER_RIPPLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { viewState } from '../../../frame/backend/state/viewState.ts'
import { computeStorageTextureEntry, namedGroup } from '../../../gpu/core/computeBindings.ts'
import { moduleStageOver } from '../../../gpu/core/computeStages.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { oncePerSharedDevice } from '../../../gpu/core/deviceTenure.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { arrayLevelView, arrayView } from '../../../gpu/core/textureViews.ts'
import { standInTexture } from '../../../gpu/core/standIns.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { readThinWaterSetting } from '../../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { compiledOrSwapped } from '../../../lighting/deferred/compileLedger.ts'
import { ProgramSet } from '../../../lighting/deferred/programSet.ts'
import type { WaterItem } from '../waterWaves.ts'
import { encodeWaterLevels, waterLevelGroups, waterLevelKit } from '../levels.ts'
import {
  RIPPLE_BINDINGS as B,
  RIPPLE_LAYERS,
  RIPPLE_LAYOUT,
  RIPPLE_LEVELS,
  RIPPLE_SIDE,
  RIPPLE_TEXTURE,
  WATER_LEVELS_FORMAT,
} from './layout.ts'
import {
  rippleTime,
  rippleWaters,
  type RippleWaters,
  writeHeldRipples,
  writeRipples,
  type RipplePlaces,
  type Ripples,
} from './ripplePlan.ts'
import { waterWanted } from '../waterTargets.ts'
import { drawnFrustum } from '../waterShown.ts'
import { waterOrFloorShown } from '../caustics/floorShown.ts'
import { frontRipplesLayout, waterRipplesLayout, waterRipplesOn } from './ripplesLent.ts'
import { rippleImageShader } from './ripplesWgsl.ts'

const LABEL = WATER_RIPPLES_PASS

/** The program that makes the images, once a device, with the levels'. */
const rippleKit = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: `${LABEL} image`,
    entries: [computeStorageTextureEntry(0, WATER_LEVELS_FORMAT, 'write-only', '2d-array')],
  })
  const module = device.createShaderModule({ label: LABEL, code: rippleImageShader() }),
    image = moduleStageOver(device, [layout], module, 'csRippleImage', LABEL)
  return { layout, image, programs: new ProgramSet(LABEL, [image, waterLevelKit(device).level]) }
})

/** The images' sampler: repeating, between levels, sharp along a grazing view. */
const rippleSampler = oncePerDevice((device: GPUDevice) =>
  device.createSampler({
    label: LABEL,
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    maxAnisotropy: 4,
  }),
)

/** What a session keeps of its ripples: the images and the group the water's fragments read them from; `made` once
 *  the images are drawn, flat until then. */
interface Held {
  readonly device: GPUDevice
  readonly texture: GPUTexture
  readonly group: GPUBindGroup
  /** The front layer's, on where the ripples lie as the image last sent it. */
  readonly frontGroup: GPUBindGroup
  readonly params: GPUBuffer
  readonly words: Float32Array<ArrayBuffer>
  /** What the caustics' map reads of the ripples. */
  readonly read: {
    readonly ripples: Ripples
    readonly images: GPUTextureView
    readonly sampler: GPUSampler
  }
  made: boolean
  /** The image last followed (`RunState.frame`), and whether its water showed ripples. */
  frame: number
  shown: boolean
}
const NO_WATER: readonly WaterItem[] = []
const sessions = new WeakMap<WebgpuPagesRuntime, Held>()
/** The water's time each view was last drawn at, none where it showed no ripple: a session's views are not drawn at once. */
const drawnAt = viewState<{ time: number | undefined; readonly waters: RippleWaters }>(() => {})

function makeHeld(device: GPUDevice): Held {
  const texture = device.createTexture({
      label: LABEL,
      ...RIPPLE_TEXTURE,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    }),
    params = uniformBuffer(device, LABEL, RIPPLE_LAYOUT.words * 4),
    images = arrayView(texture),
    sampler = rippleSampler(device)
  return {
    device,
    texture,
    params,
    words: new Float32Array(RIPPLE_LAYOUT.words),
    group: namedGroup(device, waterRipplesLayout(device), B, { images, sampler }),
    frontGroup: namedGroup(device, frontRipplesLayout(device), B, {
      images,
      sampler,
      params: { buffer: params },
    }),
    read: { ripples: { tile: 1, strength: 0, speed: 0, time: 0 }, images, sampler },
    made: false,
    frame: -1,
    shown: false,
  }
}

/** Draws the images and their levels, once, in a submit of its own: ahead of any image that reads them. */
function makeImages({ device, texture }: Held) {
  const kit = rippleKit(device),
    encoder = device.createCommandEncoder({ label: LABEL }),
    pass = encoder.beginComputePass({ label: LABEL }),
    across = ceilDiv(RIPPLE_SIDE, 8)
  pass.setPipeline(kit.image.get()!)
  pass.setBindGroup(
    0,
    namedGroup(device, kit.layout, { image: 0 }, { image: arrayLevelView(texture, 0) }),
  )
  pass.dispatchWorkgroups(across, across, RIPPLE_LAYERS)
  encodeWaterLevels(
    pass,
    device,
    waterLevelGroups(device, texture, RIPPLE_LEVELS),
    RIPPLE_SIDE,
    RIPPLE_LAYERS,
  )
  pass.end()
  device.queue.submit([encoder.finish()])
}

/** Whether the water shows its ripples now: asked for, and held by the programs in place, for the floor to show no ripple its
 *  water does not. */
const ripplesShown = (rt: WebgpuPagesRuntime) =>
  waterRipplesOn(rt) && rt.vis.blendPipelines?.world.ripples === true

/** What the view drawn now keeps of its ripples. */
function drawnOf(rt: WebgpuPagesRuntime) {
  let drawn = drawnAt.get(rt.gpu)
  if (!drawn) drawnAt.set(rt.gpu, (drawn = { time: undefined, waters: rippleWaters() }))
  return drawn
}

/** What the session holds of the ripples, its images drawn once their programs landed. */
function heldRipples(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let held = sessions.get(rt)
  if (held?.device !== device) sessions.set(rt, (held = makeHeld(device)))
  if (
    !held.made &&
    compiledOrSwapped(device, rippleKit(device).programs, rt.run.gate, CAUSE.programLanded)
  ) {
    makeImages(held)
    held.made = true
  }
  return held
}

/** Makes the ripples' images ahead of the image that shows them, the water in view or not. */
export function readyRipples(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (ripplesShown(rt)) heldRipples(rt, device)
}

/** The session's ripples as the image wants them, followed once an image: the settings, and the time of the water. */
function followRipples(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const held = heldRipples(rt, device)
  if (held.frame === rt.run.frame) return held
  held.frame = rt.run.frame
  const { ripples } = held.read,
    items = rt.blendState.waterItems,
    time = rippleTime(items)
  ripples.tile = readThinWaterSetting(rt, 'thinWaterRipplesScale')
  ripples.strength = ripplesShown(rt) ? readThinWaterSetting(rt, 'thinWaterRipplesStrength') : 0
  ripples.speed = readThinWaterSetting(rt, 'thinWaterRipplesSpeed')
  ripples.time = time ?? 0
  held.shown = held.made && time !== undefined && ripples.strength > 0
  drawnOf(rt).time = held.shown ? time : undefined
  return held
}

/** Writes the image's ripples into the words of a view of its water, at `at`: on no water where it shows none. */
export function writeImageRipples(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  out: Float32Array,
  at: RipplePlaces,
) {
  const { read, shown } = followRipples(rt, device)
  writeRipples(
    out,
    at,
    read.ripples,
    shown ? rt.blendState.waterItems : NO_WATER,
    drawnOf(rt).waters,
    rt.run.gate.cam.eye,
    drawnFrustum(rt),
  )
}

/** The group the water's shading reads the ripples' images from (`RIPPLE_GROUP`). */
export const ripplesGroup = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  followRipples(rt, device).group

/** What the front layer reads where the world holds no water: a texel of no slope, on no water. */
const noRipples = oncePerSharedDevice((device: GPUDevice) => {
  const params = uniformBuffer(device, 'Trillion3D no ripples', RIPPLE_LAYOUT.words * 4),
    words = new Float32Array(RIPPLE_LAYOUT.words)
  writeHeldRipples(
    words,
    RIPPLE_LAYOUT.at,
    { tile: 1, strength: 0, speed: 0, time: 0 },
    rippleWaters(),
  )
  device.queue.writeBuffer(params, 0, words)
  const texel = standInTexture(device, 'Trillion3D no ripples', WATER_LEVELS_FORMAT, {
    layers: RIPPLE_LAYERS,
  })
  return { images: arrayView(texel), params: { buffer: params } }
})
/** Its group: the layer's programs keep the ripples of a water that left, for its first image back to show them. */
const flatFront = oncePerDevice((device: GPUDevice) =>
  namedGroup(device, frontRipplesLayout(device), B, {
    ...noRipples(device),
    sampler: rippleSampler(device),
  }),
)

/** The front layer's, with where the image's ripples lie; a flat one where the world holds no water, which makes nothing of the
 *  session's again. */
export function ripplesFrontGroup(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!waterWanted(rt)) return flatFront(device)
  const { frontGroup, params, words } = followRipples(rt, device)
  writeImageRipples(rt, device, words, RIPPLE_LAYOUT.at)
  device.queue.writeBuffer(params, 0, words)
  return frontGroup
}

/** What the caustics add to the waves; none where the water shows no ripple. */
export function imageRipples(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!ripplesShown(rt)) return undefined
  const held = followRipples(rt, device)
  return held.shown ? held.read : undefined
}

/** Whether a quiet view is drawn again for its ripples: the water's time moved since that view was drawn, and
 *  slides them, in the water it shows or on the floor under it. */
export function ripplesMoving(rt: WebgpuPagesRuntime) {
  const time = drawnAt.get(rt.gpu)?.time,
    now = rippleTime(rt.blendState.waterItems)
  return (
    time !== undefined &&
    now !== undefined &&
    waterWanted(rt) &&
    ripplesShown(rt) &&
    readThinWaterSetting(rt, 'thinWaterRipplesSpeed') > 0 &&
    now !== time &&
    waterOrFloorShown(rt)
  )
}

/** Gives back the session's ripples once they are off and no program in place reads them: read each image of a world that holds water. */
export function settleRipples(rt: WebgpuPagesRuntime) {
  if (!sessions.has(rt) || rt.vis.blendPipelines?.world.ripples) return
  if (!waterRipplesOn(rt)) releaseRipples(rt)
}

/** The session's ripples given back, retired with the image that may still name them. Whether it held any. */
export function releaseRipples(rt: WebgpuPagesRuntime) {
  const held = sessions.get(rt)
  if (!held) return false
  retire(held.device, held.texture)
  retire(held.device, held.params)
  sessions.delete(rt)
  return true
}
