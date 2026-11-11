import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { skyLightCubemapRotation } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import { backdropSampler } from '../backdrop/sampler.ts'
import type { CubemapPipelines } from './cubemapPipelines.ts'
import { copyBlockGroup, copyFacePass, type createCopyWords, type FaceCopy } from './captureCopy.ts'
import type { Held, SkyLightBackdrop, SkyLightInputs } from './captureInputs.ts'
import type { FilterStage } from './captureFilter.ts'
import type { CaptureState } from './schedule.ts'
import { CUBE_FACES } from './layout.ts'
import type { SkyLightTargets } from './targets.ts'

/** What the captures of a specified cubemap share: the device, the filter stage, the copy's
 *  pipelines and block, and who is told a cube landed. */
export interface CubemapShared {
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
export interface CubemapHolds {
  readonly w: 0 | 1
  readonly shared: CubemapShared
  key?: Held
  /** The version of the backdrop's picture the cube was made of: a write remakes it, unlanded. */
  version?: number
  /** The steps the backdrop's picture's cube is made on (`capturePicture.ts`), none for the host's. */
  sliced?: CaptureState
  done: boolean
  copySource?: { for: GPUTexture | GPUTextureView; group: GPUBindGroup }
}

/** What a cube is copied from: the host's cube, or the backdrop's picture. */
export type CopySource = GPUTexture | SkyLightBackdrop

export const isPicture = (source: CopySource): source is SkyLightBackdrop => 'view' in source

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
export const copyOf = (source: CopySource, made: CubemapPipelines) =>
  (isPicture(source) ? made.copyPanorama : made.copy).ask()

/** Faces `first` to `end` of the captured cube written from `source` (`copyFaceMain`,
 *  `copyPanoramaFaceMain`), all six by default. */
export function copyFaces(
  h: CubemapHolds,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  input: SkyLightInputs,
  source: CopySource,
  made: CubemapPipelines,
  first = 0,
  end = CUBE_FACES,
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
  for (let face = first; face < end; face++)
    copyFacePass(h.shared.device, h.shared.words, encoder, t, light, face, copy)
}
