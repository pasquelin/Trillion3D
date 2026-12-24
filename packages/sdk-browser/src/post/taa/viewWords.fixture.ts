// The words the temporal pass's uniform holds (`writeTaaView`) for an image under a camera that stood: what its tests read.
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { createTaaFrameState } from './frameState.ts'
import { writeTaaView, type TaaHistoryTerms, type TaaLayerTerms } from './view.ts'

/** The uniform's words over the frame state `state`, its history's terms `history`, at pre-exposure `preExposure`, its layers' `layers`. */
export function writtenView(
  state: ReturnType<typeof createTaaFrameState>,
  history: TaaHistoryTerms | undefined,
  preExposure: number,
  layers?: TaaLayerTerms,
) {
  const { device, writes } = fakeDevice()
  const camera = {
    viewProjection: Float64Array.from(IDENTITY_MATRIX4),
    eye: Float64Array.from([1, 2, 3]),
    projection: IDENTITY_MATRIX4,
  } as unknown as EngineCamera
  const size = [8, 8] as const
  writeTaaView(
    device,
    {} as GPUBuffer,
    state,
    camera,
    size,
    size,
    size,
    ...([false, false, false] as const),
    null,
    0,
    undefined,
    undefined,
    1,
    history,
    preExposure,
    undefined,
    undefined,
    layers,
  )
  return writes.at(-1)!.data as Float32Array
}
