import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { skyLightCubemapRotation } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import { backdropSampler } from '../backdrop/sampler.ts'
import { createCubemapPipelines, type CubemapPipelines } from './cubemapPipelines.ts'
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
  /** Whether a pipeline made now holds the frames: before the session's first image
   *  (`askedPipelines`). */
  readonly held?: () => boolean
  /** Made when the first cubemap is captured (`cubemapPipelinesOf`). */
  pipelines?: CubemapPipelines
  copyBlock?: { for: SkyLightTargets; group: GPUBindGroup }
  sampler?: GPUSampler
  readonly words: ReturnType<typeof createCopyWords>
  /** Told when a cube is made (`createSkyLightCapture`). */
  readonly landed: () => void
}

/** The copies' layouts and pipelines `shared` holds, made at the first ask, held or started as
 *  `held` says (`createCubemapPipelines`). */
export const cubemapPipelinesOf = (shared: CubemapShared) =>
  (shared.pipelines ??= createCubemapPipelines(shared.device, shared.failed, shared.held))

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

/** The group `source` is read through, made for it: the host's cube read bilinearly, the backdrop's
 *  picture trilinearly (`backdropSampler`). */
function sourceGroup(h: CubemapHolds, source: CopySource, made: CubemapPipelines) {
  const { device } = h.shared
  if ('view' in source)
    return device.createBindGroup({
      layout: made.layouts.panorama,
      entries: [
        { binding: 4, resource: source.view },
        { binding: 5, resource: backdropSampler(device) },
      ],
    })
  return device.createBindGroup({
    layout: made.layouts.source,
    entries: [
      {
        binding: 0,
        resource: source.createView({ dimension: 'cube', baseMipLevel: 0, mipLevelCount: 1 }),
      },
      { binding: 1, resource: (h.shared.sampler ??= postSamplers(device).clamped) },
    ],
  })
}

/** What the faces of a copy are written with, filled again at each copy (`copyFacePass` reads it
 *  then): a picture copied over the frames — a film's — allocates nothing. */
const copy: { -readonly [K in keyof FaceCopy]: FaceCopy[K] } = {
  pipeline: undefined,
  source: undefined as unknown as GPUBindGroup,
  block: undefined as unknown as GPUBindGroup,
  turn: [0, 1],
  scale: [1, 1, 1, 1],
}

/** Faces `first` to `end` of the captured cube written from `source` (`copyFaceMain`,
 *  `copyPanoramaFaceMain`), all six by default, its kind read once: its group made again for another
 *  source, the copy's block for other targets; the sine and the cosine of its turn the backdrop's for
 *  its picture, as the image shows it, the light's own for the host's cube. */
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
  const { device } = h.shared
  const picture = 'view' in source,
    of = picture ? source.view : source
  if (h.copySource?.for !== of) h.copySource = { for: of, group: sourceGroup(h, source, made) }
  if (h.shared.copyBlock?.for !== t)
    h.shared.copyBlock = { for: t, group: copyBlockGroup(device, made.layouts.block, t) }
  copy.pipeline = (picture ? made.copyPanorama : made.copy).ask().get()
  copy.source = h.copySource.group
  copy.block = h.shared.copyBlock.group
  if (picture) copy.turn = source.turn
  else {
    const rotation = skyLightCubemapRotation(input.part)
    copy.turn = [Math.sin(rotation), Math.cos(rotation)]
  }
  for (let face = first; face < end; face++)
    copyFacePass(device, h.shared.words, encoder, t, input.part.light, face, copy)
}
