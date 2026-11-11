import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { skyLightCubemapRotation } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import { backdropSampler } from '../backdrop/sampler.ts'
import { createCubemapPipelines, type CubemapPipelines } from './cubemapPipelines.ts'
import { copyBlockGroup, copyFacePass, createCopyWords, type FaceCopy } from './captureCopy.ts'
import { sameHeld, type Held, type SkyLightBackdrop, type SkyLightInputs } from './captureInputs.ts'
import { finishCapture, type FilterStage } from './captureFilter.ts'
import { CUBE_FACES } from './layout.ts'
import type { SkyLightTargets } from './targets.ts'
import { cubemapKey } from './cubemapKey.ts'

/**
 * THE CAPTURE OF A SPECIFIED CUBEMAP: the host's cube taken to the filtered cube and the harmonics,
 * whole in a frame, once for a cube, an angle, a side, a lower hemisphere (its flag, its colour and its
 * coverage) and the scale the light is given. The cube is 16-bit, already rescaled to fit the half
 * float (`openSkyCubemap`); nothing is measured on the GPU. Given no cube, the light takes the sky
 * module's backdrop's picture in its place, as Unreal's HDRI Backdrop gives its sky light its
 * cubemap (`copyPanoramaFaceMain`): copied again for another picture, its turn or a write of it
 * (its version), at 1, the intensity carried by the light's colour (`skyLightColorScale`); another
 * picture is a light the rays have not read (`landed`), a write of the same one is not.
 */
interface CubemapShared {
  readonly device: GPUDevice
  readonly failed: (error: unknown) => void
  readonly filters: FilterStage
  /** Made when the first cubemap is captured. */
  pipelines?: CubemapPipelines
  copyBlock?: { for: SkyLightTargets; group: GPUBindGroup }
  sampler?: GPUSampler
  readonly words: ReturnType<typeof createCopyWords>
  /** Told when a cube is made (`createSkyLightCapture`). */
  readonly landed: () => void
}

/** The capture of one cube: the source (`w` 0) or the blend's destination (`w` 1, `SetCubemapBlend`), each its own
 *  filtered cube and harmonics, captured in a frame of its own (they share the copy's block). */
interface CubemapHolds {
  readonly w: 0 | 1
  readonly shared: CubemapShared
  key?: Held
  /** The version of the backdrop's picture the cube was made of: a write remakes it, unlanded. */
  version?: number
  done: boolean
  copySource?: { for: GPUTexture | GPUTextureView; group: GPUBindGroup }
}

/** What a cube is copied from: the host's cube, or the backdrop's picture. */
type CopySource = GPUTexture | SkyLightBackdrop

const isPicture = (source: CopySource): source is SkyLightBackdrop => 'view' in source

/** The group a cube is copied from: the host's cube read bilinearly, or the backdrop's picture
 *  read trilinearly (`backdropSampler`). */
function sourceGroup(
  device: GPUDevice,
  h: CubemapHolds,
  source: CopySource,
  made: CubemapPipelines,
) {
  if (isPicture(source))
    return device.createBindGroup({
      layout: made.layouts.panorama,
      entries: [
        { binding: 4, resource: source.view },
        { binding: 5, resource: backdropSampler(device) },
      ],
    })
  h.shared.sampler ??= postSamplers(device).clamped
  return device.createBindGroup({
    layout: made.layouts.source,
    entries: [
      {
        binding: 0,
        resource: source.createView({ dimension: 'cube', baseMipLevel: 0, mipLevelCount: 1 }),
      },
      { binding: 1, resource: h.shared.sampler },
    ],
  })
}

/** The groups of the copy: its source's, made again for another, and the copy's block. */
function copyGroups(
  h: CubemapHolds,
  t: SkyLightTargets,
  source: CopySource,
  made: CubemapPipelines,
) {
  const { device } = h.shared
  const of = isPicture(source) ? source.view : source
  if (h.copySource?.for !== of)
    h.copySource = { for: of, group: sourceGroup(device, h, source, made) }
  if (h.shared.copyBlock?.for !== t)
    h.shared.copyBlock = { for: t, group: copyBlockGroup(device, made.layouts.block, t) }
  return { source: h.copySource.group, block: h.shared.copyBlock.group }
}

/** The sine and the cosine of the angle a cube of `source` is turned by: the light's own for the
 *  host's cube, the backdrop's for its picture, as the image shows it. */
function turnOf(source: CopySource, input: SkyLightInputs): readonly [number, number] {
  if (isPicture(source)) return source.turn
  const rotation = skyLightCubemapRotation(input.part)
  return [Math.sin(rotation), Math.cos(rotation)]
}

/** The program a cube of `source` is copied with: the host's cube's or the picture's. */
const copyOf = (source: CopySource, made: CubemapPipelines) =>
  (isPicture(source) ? made.copyPanorama : made.copy).ask()

/** The faces of the captured cube written from `source` (`copyFaceMain`, `copyPanoramaFaceMain`). */
function copyFaces(
  h: CubemapHolds,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  input: SkyLightInputs,
  source: CopySource,
  made: CubemapPipelines,
) {
  const groups = copyGroups(h, t, source, made)
  const { light } = input.part
  const copy: FaceCopy = {
    pipeline: copyOf(source, made).get(),
    source: groups.source,
    block: groups.block,
    turn: turnOf(source, input),
    scale: [1, 1, 1, 1],
  }
  for (let face = 0; face < CUBE_FACES; face++)
    copyFacePass(h.shared.device, h.shared.words, encoder, t, light, face, copy)
}

/** The cube of `source` taken to filtered cube `h.w` and its harmonics, whole in a frame once for a
 *  key (`cubemapKey`) — and, for the backdrop's picture, a version —; told as it lands for another
 *  key. */
function encodeCubemap(
  h: CubemapHolds,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  input: SkyLightInputs,
  source: CopySource,
  scale = 1,
) {
  const { shared } = h
  const made = (shared.pipelines ??= createCubemapPipelines(shared.device, shared.failed))
  if (!copyOf(source, made).ready) return
  const picture = isPicture(source) ? source : undefined
  const turn = picture?.turn ?? skyLightCubemapRotation(input.part)
  const key = cubemapKey(picture?.view ?? (source as GPUTexture), turn, t, input, scale)
  const version = picture?.version
  const landing = !sameHeld(h.key, key)
  if (landing) h.key = key
  if (landing || h.version !== version) h.done = false
  h.version = version
  if (h.done) return
  copyFaces(h, encoder, t, input, source, made)
  finishCapture(shared.filters, encoder, t, h.w)
  h.done = true
  if (landing) shared.landed()
}

/** A cube's capture state, none yet. */
const newHolds = (w: 0 | 1, shared: CubemapShared): CubemapHolds => ({
  w,
  shared,
  done: false,
})

/**
 * The capture of a specified cubemap, and of the cube it blends to (`SkyLightInputs.blend`,
 * `SetCubemapBlend`): `encode` this frame's work — the source first, the destination in the frames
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
      else if (backdrop) encodeCubemap(source, encoder, t, input, backdrop)
      else {
        // No cubemap, no light: the last cube stops lighting.
        source.key = undefined
        source.done = false
      }
      const next = blend && blend.fraction > 0 && sourceDone ? blend : undefined
      if (next) encodeCubemap(destination, encoder, t, input, next.destination, next.scale)
      fraction = next && destination.done ? Math.min(next.fraction, 1) : 0
    },
    reset() {
      for (const h of [source, destination]) {
        h.key = undefined
        h.done = false
      }
      fraction = 0
    },
    /** The cubemap's and the captured scene's layouts and pipelines, the layouts made at the first
     *  call, each pipeline asked where it is wanted. */
    pipelines: () => (shared.pipelines ??= createCubemapPipelines(device, failed)),
    get done() {
      return source.done
    },
    /** The cube the lighting reads first: the source, or, a blend whole, the destination. */
    get layer(): 0 | 1 {
      return fraction >= 1 ? 1 : 0
    },
    /** The share of the destination the lighting mixes into the source's cube (0 when none, or when
     *  the destination is the cube read). */
    get blend() {
      return fraction >= 1 ? 0 : fraction
    },
  }
}
