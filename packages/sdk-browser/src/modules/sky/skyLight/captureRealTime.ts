import { filter, harmonics, mipChain, type FilterStage } from './captureFilter.ts'
import type { SkyLightInputs } from './captureInputs.ts'
import { CUBE_FACES } from './layout.ts'
import { advanceCapture, workIndex, type CaptureState } from './schedule.ts'
import type { SkyLightTargets } from './targets.ts'

/** What draws the faces of a cube: the sky (`withSky`) and the clouds (`withClouds`) of faces `first`
 *  to `end` — the real-time capture's (`createFaceDrawer`), or a picture's copy (`capturePicture.ts`). */
export interface FaceDrawer {
  draw(
    encoder: GPUCommandEncoder,
    t: SkyLightTargets,
    first: number,
    end: number,
    withSky: boolean,
    withClouds: boolean,
    input: SkyLightInputs,
  ): void
}

/** This frame's step of a cube made on the real-time capture's steps, on the steps `schedule.ts`
 *  says: all at once, or one slice of the sky, the clouds, the mips, the filter or the harmonics,
 *  sliced where `timeSlice` (the light's `skyLightTimeSlicing` by default). The cube whose sky faces
 *  are drawn keeps the backdrop's intensity they were drawn at (`CaptureState.scales`). */
export function encodeRealTime(
  stage: FilterStage,
  faces: FaceDrawer,
  state: CaptureState,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  input: SkyLightInputs,
  timeSlice = input.part.quality.skyLightTimeSlicing,
) {
  const { quality } = input.part
  const step = advanceCapture(state, {
    timeSlice,
    facesPerFrame: quality.skyLightFacesPerFrame,
    mips: t.mips,
  })
  switch (step.kind) {
    case 'whole':
      state.scales[state.ready] = input.backdrop?.scale ?? 0
      faces.draw(encoder, t, 0, CUBE_FACES, true, true, input)
      stage.steps.begin(encoder)
      mipChain(stage, t)
      filter(stage, t, state.ready, 0, t.mips - 1, 0, CUBE_FACES)
      harmonics(stage, t, state.ready)
      stage.steps.end()
      break
    case 'sky':
      state.scales[workIndex(state)] = input.backdrop?.scale ?? 0
      faces.draw(encoder, t, step.faceFirst, step.faceEnd, true, false, input)
      break
    case 'clouds':
      faces.draw(encoder, t, step.faceFirst, step.faceEnd, false, true, input)
      break
    case 'mips':
      stage.steps.begin(encoder)
      mipChain(stage, t)
      stage.steps.end()
      break
    case 'filter':
      stage.steps.begin(encoder)
      filter(
        stage,
        t,
        workIndex(state),
        step.mipFirst,
        step.mipLast,
        step.faceFirst,
        step.faceCount,
      )
      stage.steps.end()
      break
    case 'harmonics':
      stage.steps.begin(encoder)
      harmonics(stage, t, workIndex(state))
      stage.steps.end()
      break
    case 'nothing':
      break
  }
}
