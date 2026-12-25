// THE WATER PASSES' GROUPS AND UNIFORM over its targets (`WaterTargets`, `./waterTargets.ts`): the
// composite's group, the scene copies', the mask's and the tiles' kernels', the sun's shadow draw's and
// the identifiers' kernel's, each made on the views it reads; and the view uniform written each image,
// with the words the settings give it when they moved. The water family's code.
import { writeImageRipples } from '../ripples/ripples.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { length3 } from '../../../../../math/src/vector/vector.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { standInTexture } from '../../../gpu/core/standIns.ts'
import { viewProj } from '../../../frame/backend/helpers.ts'
import { taaRenderJitter } from '../../../post/taa/frame.ts'
import { writeDepthRow } from '../../../camera/depthRow.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  WATER_AT,
  WATER_BINDINGS,
  WATER_COPY_BINDINGS as C,
  WATER_MASK_BINDINGS as M,
  WATER_NORMALS_FORMAT,
  WATER_REFLECTION_CODE,
  WATER_SHADOW_BINDINGS as H,
  WATER_TILE_BINDINGS as T,
  WATER_TILE_PIXELS,
} from '../waterLayout.ts'
import { waterGroupLayout } from '../waterPipelines.ts'
import { waterScenePipelines } from './waterSceneStages.ts'
import type { WaterSettings, WaterTargets } from '../waterTargets.ts'
import { waterPlaced } from './waterPlaced.ts'

/** The guard band, in texels of the copy, the safe range of texture coordinates leaves at the view's
 *  edge so that a gather never reads past it: a little over half a texel. */
const GUARD_BAND = 0.55
/** The rows of the view `thinWaterRefractionStride` counts its pixels in. */
const STRIDE_ROWS = 1080
/** The least fade range of a culling: a smoothstep needs two ends. */
const LEAST_FADE = 0.01

/** The one-texel separated sun the composite reads where the programs keep no sun apart, one a device. */
const noSun = oncePerDevice((device) => {
  const texture = standInTexture(device, 'Trillion3D water stand-in', WATER_NORMALS_FORMAT)
  return { texture, view: texture.createView() }
})

/** The water module stopped: the stand-in of the separated sun made on `device` — the session's
 *  handle — let go, retired with the image that may still name it; made again by the next
 *  composite. Whether one was made. */
export function forgetWaterStandIn(device: GPUDevice) {
  const made = noSun.known(device)
  if (!made) return false
  noSun.forget(device)
  retire(device, made.texture)
  return true
}

/** The composite's water group of `targets`, made once for them: the depth and mask behind the water, the surface and the separated sun the
 *  shading wrote (a one-texel stand-in where the programs keep no sun apart), the water's depth and the tiles' list. */
export function waterCompositeGroup(device: GPUDevice, targets: WaterTargets) {
  const { views } = targets
  return (targets.composite ??= device.createBindGroup({
    label: 'Trillion3D water composite',
    layout: waterGroupLayout(device, 'composite'),
    entries: [
      { binding: WATER_BINDINGS.params, resource: { buffer: targets.params } },
      { binding: WATER_BINDINGS.depth, resource: views.sceneDepth },
      { binding: WATER_BINDINGS.mask, resource: views.mask },
      { binding: WATER_BINDINGS.point, resource: postSamplers(device).point },
      { binding: WATER_BINDINGS.normals, resource: views.normals },
      { binding: WATER_BINDINGS.specular, resource: views.specular },
      { binding: WATER_BINDINGS.waterDepth, resource: views.waterDepth },
      { binding: WATER_BINDINGS.tiles, resource: { buffer: targets.tileList } },
      { binding: WATER_BINDINGS.sun, resource: views.sun ?? noSun(device).view },
    ],
  }))
}

/** The groups of the copy, the mask and the tiles' kernels, made on the views of the scene's colour and
 *  depth they read (and remade when those are). */
export function waterSceneGroups(
  device: GPUDevice,
  targets: WaterTargets,
  hdr: GPUTextureView,
  depth: GPUTextureView,
) {
  if (targets.scene?.hdr === hdr && targets.scene.depth === depth) return targets.scene
  const { color, mask, kernelLayout } = waterScenePipelines(device)
  const uniform = (binding: number) => ({ binding, resource: { buffer: targets.params } })
  const storage = (binding: number, buffer: GPUBuffer) => ({ binding, resource: { buffer } })
  const kernels = (water: GPUTextureView, opaque: GPUTextureView) =>
    device.createBindGroup({
      layout: kernelLayout,
      entries: [
        uniform(T.params),
        { binding: T.waterDepth, resource: water },
        { binding: T.opaqueDepth, resource: opaque },
        storage(T.mask, targets.tileMask),
        storage(T.list, targets.tileList),
        storage(T.args, targets.tileArgs),
        storage(T.dispatch, targets.tileDispatch),
      ],
    })
  return (targets.scene = {
    hdr,
    depth,
    copy: device.createBindGroup({
      layout: color.layout,
      entries: [
        uniform(C.params),
        { binding: C.color, resource: hdr },
        { binding: C.depth, resource: depth },
        { binding: C.sampler, resource: postSamplers(device).clamped },
        storage(C.tiles, targets.tileList),
      ],
    }),
    mask: device.createBindGroup({
      layout: mask.layout,
      entries: [
        uniform(M.params),
        { binding: M.waterDepth, resource: targets.views.waterDepth },
        { binding: M.opaqueDepth, resource: depth },
        { binding: M.sceneLinear, resource: targets.views.sceneDepth },
      ],
    }),
    kernels: kernels(targets.views.waterDepth, depth),
    // Without the depth pass the water is in the scene's depth once shaded and the depth copy held back is
    // the scene without it: the same kernels read the two swapped.
    shaded: kernels(depth, targets.views.waterDepth),
  })
}

/** The group of the sun's shadow draw: the water's uniform, the suns' mask `mask` a projection wrote this image and
 *  the list of tiles (one group for each mask, made again when it moves). */
export function waterSunShadowGroup(
  device: GPUDevice,
  targets: WaterTargets,
  mask: GPUTextureView,
) {
  const held = (targets.sunShadow ??= new WeakMap())
  const kept = held.get(mask)
  if (kept) return kept
  const group = device.createBindGroup({
    layout: waterScenePipelines(device).sunShadow.layout,
    entries: [
      { binding: H.params, resource: { buffer: targets.params } },
      { binding: H.mask, resource: mask },
      { binding: H.tiles, resource: { buffer: targets.tileList } },
    ],
  })
  held.set(mask, group)
  return group
}

/** The group of the kernel that clears the identifiers of the pixels the water covers, on the visibility
 *  target `ids` (made again when that is). */
export function waterIdsGroup(
  device: GPUDevice,
  targets: WaterTargets,
  depth: GPUTextureView,
  ids: GPUTextureView,
) {
  const scene = targets.scene!
  if (scene.ids?.view === ids) return scene.ids.group
  const group = device.createBindGroup({
    layout: waterScenePipelines(device).idsLayout,
    entries: [
      { binding: T.params, resource: { buffer: targets.params } },
      { binding: T.waterDepth, resource: targets.views.waterDepth },
      { binding: T.opaqueDepth, resource: depth },
      { binding: T.ids, resource: ids },
    ],
  })
  scene.ids = { view: ids, group }
  return group
}

const drawnJitter: [number, number] = [0, 0]
const invertTo = new Float64Array(16)
/** Writes a culling's range at word `at`: its two ends and whether it is on. */
function putRange(words: Float32Array, at: number, begin: number, end: number, on: boolean) {
  words[at] = begin
  words[at + 1] = end
  words[at + 2] = on ? 1 : 0
}

/** Pixels the strands' rectangle is widened by: a read of the copy, half the image's size at the least, weighs the texels beside its place. */
const STRANDS_ROUND = 4

/** Writes where the hair strands wrote the scene's depth after its pyramid was built, `rect` in pixels; none where they wrote none. */
function putStrands(words: Float32Array, rect: ArrayLike<number> | undefined) {
  const at = WATER_AT.strands
  words[at] = rect ? rect[0]! - STRANDS_ROUND : 0
  words[at + 1] = rect ? rect[1]! - STRANDS_ROUND : 0
  words[at + 2] = rect ? rect[2]! + STRANDS_ROUND : -1
  words[at + 3] = rect ? rect[3]! + STRANDS_ROUND : -1
}

/** The words the settings give the uniform, written when they moved (`watch`): the reflection technique, the
 *  mask, the clouds' shade, the copy's factor, how the bent ray is followed, the cullings' ranges and the sun's switches. Returns
 *  whether the refraction mask is made. */
function putSettings(targets: WaterTargets, v: WaterSettings, separate: boolean) {
  const { paramWords: words, paramInts: ints } = targets
  const fade = (value: number) => Math.max(value, LEAST_FADE)
  const culling = v.thinWaterRefractionCulling
  const distance = v.thinWaterRefractionDistanceCulling,
    fresnel = v.thinWaterRefractionFresnelCulling,
    depth = v.thinWaterRefractionDepthCulling
  putRange(
    words,
    WATER_AT.distanceRange,
    distance - fade(v.thinWaterRefractionDistanceCullingFadeRange),
    distance,
    culling && distance > 0,
  )
  putRange(
    words,
    WATER_AT.fresnelRange,
    fresnel,
    fresnel + fade(v.thinWaterRefractionFresnelCullingFadeRange),
    culling && fresnel > 0,
  )
  putRange(
    words,
    WATER_AT.depthRange,
    depth - fade(v.thinWaterRefractionDepthCullingFadeRange),
    depth,
    culling && depth > 0,
  )
  words[WATER_AT.refraction] = v.thinWaterRefractionStride / STRIDE_ROWS
  words[WATER_AT.refraction + 1] = v.thinWaterRefractionReads
  const masked = culling && (distance > 0 || fresnel > 0 || depth > 0)
  ints[WATER_AT.modes] = WATER_REFLECTION_CODE[v.thinWaterReflection]
  ints[WATER_AT.modes + 1] = masked ? 1 : 0
  ints[WATER_AT.modes + 2] = v.thinWaterCloudShadow ? 1 : 0
  ints[WATER_AT.modes + 3] = targets.factor
  ints[WATER_AT.filters + 1] = separate ? 1 : 0
  return masked
}

/** Whether the sun's shadow on the water is the projection's (`thinWaterPagedShadowFiltering`, with the programs that
 *  support it): the sun is kept apart and its tiles known from the water's depth pass. */
export const waterFiltersSun = (v: WaterSettings) =>
  v.thinWaterShadersSupportPagedShadowFiltering && v.thinWaterPagedShadowFiltering

/** Whether the sun's shadow on the water is the classic distance-field cascade's (`thinWaterFieldShadow`, with the programs that
 *  support it and a scene whose meshes have fields). */
export const waterFiltersField = (v: WaterSettings, distanceFields: boolean) =>
  v.thinWaterShadersSupportFieldShadow && v.thinWaterFieldShadow && distanceFields

/** Whether the water keeps its sun apart this image (the separated sun): the programs hold the term and the
 *  field shadow (support, switch, and a scene whose meshes have fields) or the filtering is on. */
export const waterSeparated = (v: WaterSettings, distanceFields: boolean) =>
  waterFiltersField(v, distanceFields) || waterFiltersSun(v)

/** Writes the water's view uniform for this image (`WaterParams`): the inverse of the render matrix and
 *  its depth's row, the eye, the image's size in the copy, its safe range and its tiles, each image, and the words the
 *  settings give it when they moved, and the forward sun's layer of the masks (`sun.layer`) with whether the water's own shadow of that sun is
 *  left to the projection (`sun.projected`). Returns whether the refraction mask is made this image. */
export function writeWaterParams(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  targets: WaterTargets,
  v: WaterSettings,
  separate: boolean,
  sun: { readonly layer: number; readonly projected: boolean },
) {
  const { paramWords: words, paramInts: ints } = targets
  words.set(invertMatrix4(invertTo, viewProj), WATER_AT.inverseViewProjection)
  writeDepthRow(words, WATER_AT.depthRow, viewProj)
  words.set(rt.run.gate.cam.viewPoint, WATER_AT.eye)
  // The image lies in the corner of the targets: its size places the reads, the texture's own turns them into fractions of it.
  const [width, height] = rt.gpu.targetSize
  // The image's sides in texels of the copy, a fraction where the factor does not divide them: the passes that draw the copy
  // cover them rounded up (`WaterFrame.copyWidth`).
  const acrossInCopy = width / targets.factor,
    downInCopy = height / targets.factor
  words[WATER_AT.scene] = acrossInCopy
  words[WATER_AT.scene + 1] = downInCopy
  words[WATER_AT.scene + 2] = 1 / targets.sceneColor.width
  words[WATER_AT.scene + 3] = 1 / targets.sceneColor.height
  words[WATER_AT.bounds] = GUARD_BAND / acrossInCopy
  words[WATER_AT.bounds + 1] = GUARD_BAND / downInCopy
  words[WATER_AT.bounds + 2] = 1 - GUARD_BAND / acrossInCopy
  words[WATER_AT.bounds + 3] = 1 - GUARD_BAND / downInCopy
  // The projection's own scale down the image, whatever way the camera looks: the image is two of its units high.
  const down = length3(viewProj[1]!, viewProj[5]!, viewProj[9]!)
  words[WATER_AT.refraction + 2] = 2 / (down * downInCopy)
  words[WATER_AT.refraction + 3] = waterPlaced(rt, targets)
  const jitter = taaRenderJitter(rt, drawnJitter)
  words[WATER_AT.jitter] = jitter[0]
  words[WATER_AT.jitter + 1] = -jitter[1]
  putStrands(words, rt.gpu.hair?.depthRect)
  ints[WATER_AT.tiles] = ceilDiv(width, WATER_TILE_PIXELS)
  ints[WATER_AT.tiles + 1] = ceilDiv(height, WATER_TILE_PIXELS)
  ints[WATER_AT.tiles + 2] = width
  ints[WATER_AT.tiles + 3] = height
  // The water leaves its own shadow of the forward sun to the projection of the shadow maps where the image projects it; the distance-field
  // mask only multiplies on top of the water's own cascades. `sun.layer` is the forward sun's layer in either mask (−1 none).
  ints[WATER_AT.filters] = sun.projected ? 1 : 0
  ints[WATER_AT.filters + 2] = Math.max(sun.layer, 0)
  // The settings' words are written once, then when a setting or the separation moved.
  if (targets.watch.moved || !targets.written || targets.separate !== separate) {
    targets.masked = putSettings(targets, v, separate)
    targets.written = true
    targets.separate = separate
  }
  if (rt.vis.blendPipelines?.world.ripples) writeImageRipples(rt, device, words, WATER_AT)
  device.queue.writeBuffer(targets.params, 0, words)
  return targets.masked
}
