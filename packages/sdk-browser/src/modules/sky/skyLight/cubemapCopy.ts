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

/** `source` resolved once, its kind read once: what its group is made again for, the group made of
 *  it — the host's cube read bilinearly, the backdrop's picture trilinearly (`backdropSampler`) —,
 *  the sine and the cosine of its turn — the light's own for the host's cube, the backdrop's for its
 *  picture, as the image shows it —, and the program it is copied with. */
function resolved(
  h: CubemapHolds,
  source: CopySource,
  input: SkyLightInputs,
  made: CubemapPipelines,
) {
  const { device } = h.shared
  if ('view' in source)
    return {
      of: source.view,
      turn: source.turn,
      program: made.copyPanorama.ask(),
      group: () =>
        device.createBindGroup({
          layout: made.layouts.panorama,
          entries: [
            { binding: 4, resource: source.view },
            { binding: 5, resource: backdropSampler(device) },
          ],
        }),
    }
  const rotation = skyLightCubemapRotation(input.part)
  return {
    of: source,
    turn: [Math.sin(rotation), Math.cos(rotation)] as const,
    program: made.copy.ask(),
    group: () =>
      device.createBindGroup({
        layout: made.layouts.source,
        entries: [
          {
            binding: 0,
            resource: source.createView({ dimension: 'cube', baseMipLevel: 0, mipLevelCount: 1 }),
          },
          { binding: 1, resource: (h.shared.sampler ??= postSamplers(device).clamped) },
        ],
      }),
  }
}

/** Faces `first` to `end` of the captured cube written from `source` (`copyFaceMain`,
 *  `copyPanoramaFaceMain`), all six by default: its group made again for another source, the copy's
 *  block for other targets. */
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
  const from = resolved(h, source, input, made)
  if (h.copySource?.for !== from.of) h.copySource = { for: from.of, group: from.group() }
  if (h.shared.copyBlock?.for !== t)
    h.shared.copyBlock = { for: t, group: copyBlockGroup(device, made.layouts.block, t) }
  const copy: FaceCopy = {
    pipeline: from.program.get(),
    source: h.copySource.group,
    block: h.shared.copyBlock.group,
    turn: from.turn,
    scale: [1, 1, 1, 1],
  }
  for (let face = first; face < end; face++)
    copyFacePass(device, h.shared.words, encoder, t, input.part.light, face, copy)
}
