import { createCopyWords } from './captureCopy.ts'
import { sameHeld, type SkyLightInputs } from './captureInputs.ts'
import { finishCapture, followCapped, type FilterStage } from './captureFilter.ts'
import type { SkyLightTargets } from './targets.ts'
import { cubemapKey } from './cubemapKey.ts'
import { skyLightCubemapRotation } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import {
  copyFaces,
  cubemapPipelinesOf,
  type CubemapHolds,
  type CubemapShared,
} from './cubemapCopy.ts'
import { encodePicture } from './capturePicture.ts'
import { cubesAwaited, type CubeBarrier } from './schedule.ts'

/**
 * THE CAPTURE OF A SPECIFIED CUBEMAP: the host's cube taken to the filtered cube and the harmonics,
 * whole in a frame, once for a cube, an angle, a side, a lower hemisphere (its flag, its colour and its
 * coverage) and the scale the light is given. The cube is 16-bit, already rescaled to fit the half
 * float (`openSkyCubemap`); nothing is measured on the GPU. Given no cube, the light takes the sky
 * module's backdrop's picture in its place (`capturePicture.ts`).
 */
/** The host's cube `cubemap` taken to filtered cube `h.w` and its harmonics, whole in a frame once
 *  for a key (`cubemapKey`); told as it lands. */
function encodeCubemap(
  h: CubemapHolds,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  input: SkyLightInputs,
  cubemap: GPUTexture,
  scale = 1,
) {
  const { shared } = h
  const made = cubemapPipelinesOf(shared)
  if (!made.copy.ask().ready) return
  const key = cubemapKey(cubemap, skyLightCubemapRotation(input.part), t, input, scale)
  // The picture's steps let go: a picture handed again is made whole.
  h.sliced = undefined
  if (sameHeld(h.key, key) && h.done) {
    if (!shared.filters.capped?.owes(h.w)) return
    // The cap moved: the sum alone where the captured cube is still this one's, else — a blend — the cube again.
    if (followCapped(shared.filters, encoder, t, h.w)) return shared.landed()
  }
  h.key = key
  copyFaces(h, encoder, t, input, cubemap, made)
  finishCapture(shared.filters, encoder, t, h.w)
  h.done = true
  shared.landed()
}

/** A cube's capture state, none yet. */
const newHolds = (w: 0 | 1, shared: CubemapShared): CubemapHolds => ({
  w,
  shared,
  done: false,
})

/** No cube given nor picture: the last cube stops lighting, the group of its source let go. One
 *  the light read is a light gone the rays have not read: told (`landed`), once. */
function letGo(h: CubemapHolds) {
  if (h.done) h.shared.landed()
  h.key = h.sliced = h.copySource = undefined
  h.done = false
}

/** What a reader reads of the copies' programs: the cubemap's and the captured scene's layouts
 *  and pipelines, the layouts made at the first call, each pipeline asked where it is wanted;
 *  whether one made since still compiles (`askedPipelines`); whether one landed since the last
 *  call, told once. */
const copyPrograms = (shared: CubemapShared) => ({
  pipelines: () => cubemapPipelinesOf(shared),
  compiling: () => shared.pipelines?.compiling() ?? false,
  landed: () => shared.pipelines?.landed() ?? false,
})

/**
 * The capture of a specified cubemap, and of the cube it blends to (`SkyLightInputs.blend`):
 * `encode` this frame's work — the source first, the destination in the frames
 * after the source is done —, `reset` when the targets or the source change, `done`, `layer` and
 * `blend` for what the lighting reads (the light's colour carries the pair's one rescale,
 * `skyLightColorScale`).
 */
export function createCubemapCapture(
  device: GPUDevice,
  failed: (error: unknown) => void,
  filters: FilterStage,
  landed: () => void,
) {
  const shared: CubemapShared = { device, failed, filters, words: createCopyWords(), landed }
  const [source, destination] = [newHolds(0, shared), newHolds(1, shared)]
  /** The fraction of the destination the lighting reads, clamped to 0 .. 1: `blend` of an unfinished or absent destination is 0. */
  let fraction = 0
  return {
    encode(encoder: GPUCommandEncoder, t: SkyLightTargets, input: SkyLightInputs) {
      const { cubemap, blend, backdrop } = input
      // A destination is captured once the source is, never in its frame (the copy's blocks are shared).
      const sourceDone = source.done
      if (cubemap) encodeCubemap(source, encoder, t, input, cubemap, input.cubemapScale)
      // No cube given: the backdrop's picture in its place, as the image shows it.
      else if (backdrop) encodePicture(source, encoder, t, input, backdrop)
      else letGo(source)
      const next = blend && blend.fraction > 0 && sourceDone ? blend : undefined
      if (next) encodeCubemap(destination, encoder, t, input, next.destination, next.scale)
      fraction = next && destination.done ? Math.min(next.fraction, 1) : 0
    },
    reset() {
      // The cube the light read goes with its targets: a light gone the rays have not read, told
      // once (`landed`), as `letGo` tells it; a cube made again in its place tells its own.
      if (source.done) shared.landed()
      for (const h of [source, destination]) {
        h.key = h.sliced = undefined
        h.done = false
      }
      fraction = 0
    },
    /** Whether the picture's cube does not show its last write yet, while it is made over the frames
     *  (`capturePicture.ts`): the view that makes the light draws on until it does. */
    get owed() {
      return (source.sliced?.owed ?? 0) > 0
    },
    /** Whether the barrier `barrier` draws one more image for the picture's cube (`cubesAwaited`):
     *  the cube that holds the writes counted at its first answer — a film writes the picture at
     *  each image, which no barrier chases. */
    awaited: (barrier: CubeBarrier) =>
      !!source.sliced && cubesAwaited(source.sliced, true, barrier),
    ...copyPrograms(shared),
    get done() {
      return source.done
    },
    /** The cube the lighting reads first: the source — the ready one of a picture's —, or, a blend
     *  whole, the destination. */
    get layer(): 0 | 1 {
      return fraction >= 1 ? 1 : (source.sliced?.ready ?? 0)
    },
    /** The share of the destination the lighting mixes into the source's cube (0 when none, or when
     *  the destination is the cube read). */
    get blend() {
      return fraction >= 1 ? 0 : fraction
    },
  }
}
