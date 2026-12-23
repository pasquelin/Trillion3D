import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { cross } from '../../../../../math/src/vector/vectorTuple.ts'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import type { SkyLightPart } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import type { ViewCamera } from '../../../camera/world.ts'
import type { HdrViewsJob } from '../../../frame/io/hdrCapture.ts'
import { retryable } from '../../../frame/io/captureSlot.ts'
import type { ViewOverrides } from '../../../frame/backend/state/viewOverrides.ts'
import { copyBlockGroup, copyFacePass, createCopyWords } from './captureCopy.ts'
import type { SkyLightInputs } from './captureInputs.ts'
import { finishCapture, type FilterStage } from './captureFilter.ts'
import type { CubemapPipelines } from './cubemapPipelines.ts'
import {
  forgetScene,
  lookAtScene,
  newSceneCaptureState,
  recaptureScene,
} from './captureSceneSchedule.ts'
import { CUBE_FACES, FACES, cubeToScene } from './layout.ts'
import type { SkyLightTargets } from './targets.ts'

/**
 * THE CAPTURE OF A SCENE INTO THE SKY LIGHT'S CUBE (`'capturedScene'`): the scene drawn aside
 * from the light's position through six cameras, the faces of a cube, the lit image of each taken
 * into the face of the captured cube, then the same mips, harmonics and filter as a specified cubemap
 * (`captureFilter.ts`). It runs between two frames, never inside one: the frame's driver looks at
 * the light (`due`), then awaits `run` once the frame is submitted. The cube is read once it is
 * made (`done`) and kept, shown, while the next capture is drawn; a recapture is asked by a change
 * `captureSceneSchedule.ts` lists or by `recapture`.
 */

/** What draws the scene aside: the engine (`Engine.captureHdrViews`). */
export interface SceneCaptureHost {
  captureHdrViews(job: HdrViewsJob): Promise<void>
}

/** The views of the capture's faces: no sky light, no direct, reflected or probe lighting that is
 *  not the scene's own — the lights, as lit (the emissive-only capture has none) —, no traced
 *  reflection, every surface rough and, for an emissive-only capture, black in its diffuse and
 *  its specular colour, no particle, shaft, light pattern nor effect, and a cube capture,
 *  which the scene's fog shows in by its own switch (`ViewOverrides`). The detail asked is the
 *  quality's scale, 1 when it is not above zero. */
function skyLightCaptureOverrides(part: SkyLightPart): ViewOverrides {
  const { light, quality } = part
  const emissiveOnly = light.captureEmissiveOnly
  const scale = quality.skyLightCaptureDetailDistanceScale
  return {
    skyLighting: false,
    lighting: !emissiveOnly,
    reflections: false,
    roughness: { min: 1, range: 0 },
    diffuse: emissiveOnly ? [0, 0, 0, 0] : undefined,
    specular: emissiveOnly ? [0, 0, 0, 0] : undefined,
    particles: false,
    lightShafts: false,
    lightPatterns: false,
    post: false,
    staticSceneOnly: light.mobility === 'static',
    lodScale: scale > 0 ? scale : 1,
    cubeCapture: true,
  }
}

/**
 * The camera of face `face` standing at `eye` (scene metres): square, a field of 90 degrees, its
 * nearest distance `near`, no farthest (the projection is infinite). It looks along the face and its up is the face's, in the scene's axes
 * (`cubeToScene`); its right is the one a camera has, the face's reversed — a cube's faces are laid
 * as seen from outside, a camera sees them from inside —, which the copy turns back.
 */
export function faceViewCamera(face: number, eye: readonly number[], near: number): ViewCamera {
  const forward = cubeToScene(FACES[face].forward),
    up = cubeToScene(FACES[face].up),
    right = cross(forward, up)
  const camera = new Camera('perspective', { fov: 90, aspect: 1, near, far: Infinity })
  camera.matrixAutoUpdate = false
  // The camera looks down its own -z.
  camera.matrix.elements.set([...right, 0, ...up, 0, ...forward.map((c) => -c), 0, ...eye, 1])
  return camera
}

/** The copy of a face: the block the pass reads, then the pass. */
interface CopyHolds {
  readonly device: GPUDevice
  readonly pipelines: () => CubemapPipelines
  readonly words: ReturnType<typeof createCopyWords>
  sampler?: GPUSampler
  block?: { for: SkyLightTargets; group: GPUBindGroup }
}

/** Face `face` of the captured cube written from the lit image `lit`, drawn at `drawn` pixels of
 *  a target of `allocated` (`copySceneFaceMain`). */
function copyFace(
  h: CopyHolds,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  part: SkyLightPart,
  lit: GPUTextureView,
  drawn: readonly number[],
  allocated: readonly number[],
  face: number,
) {
  const made = h.pipelines()
  h.sampler ??= postSamplers(h.device).clamped
  if (h.block?.for !== t)
    h.block = { for: t, group: copyBlockGroup(h.device, made.layouts.block, t) }
  copyFacePass(h.device, h.words, encoder, t, part.light, face, {
    pipeline: made.copyScene.ask().get(),
    source: h.device.createBindGroup({
      layout: made.layouts.scene,
      entries: [
        { binding: 2, resource: lit },
        { binding: 3, resource: h.sampler },
      ],
    }),
    block: h.block.group,
    turn: [0, 0],
    scale: [drawn[0] / allocated[0], drawn[1] / allocated[1], 1, 1],
  })
}

/** What a scene capture holds between its calls. */
interface SceneHolds extends CopyHolds {
  readonly failed: (error: unknown) => void
  readonly stage: FilterStage
  readonly targets: () => SkyLightTargets | undefined
  readonly state: ReturnType<typeof newSceneCaptureState>
  /** Told when a capture reached the cube (`createSkyLightCapture`). */
  readonly landed: () => void
}

/** The mips, the harmonics summed from them and the filter of the captured cube, in one submit. */
function finish(h: SceneHolds, t: SkyLightTargets) {
  const encoder = h.device.createCommandEncoder({ label: 'Trillion3D sky light scene' })
  h.stage.slot = 0
  finishCapture(h.stage, encoder, t, 0)
  h.device.queue.submit([encoder.finish()])
}

/** The six faces drawn aside and the cube made of them; a capture the engine could not start yet
 *  is asked again at the next look, any other failure is said once. */
async function drawScene(h: SceneHolds, host: SceneCaptureHost, input: SkyLightInputs) {
  const t = h.targets(),
    { state } = h
  if (!t || t.width !== input.width) return
  state.due = false
  state.running = true
  const { part } = input
  const near = part.light.skyDistanceThreshold / 100
  try {
    await host.captureHdrViews({
      size: t.width * part.quality.skyLightCaptureSupersample,
      cameras: Array.from({ length: CUBE_FACES }, (_, face) =>
        faceViewCamera(face, input.position, near),
      ),
      overrides: skyLightCaptureOverrides(part),
      copy: (encoder, lit, drawn, allocated, face) =>
        copyFace(h, encoder, t, part, lit, drawn, allocated, face),
    })
    // The cube was made again, or the light disposed, while the faces were drawn.
    if (h.targets() === t) {
      finish(h, t)
      state.done = true
      h.landed()
    }
  } catch (error) {
    state.due = retryable(error)
    if (!state.due) h.failed(error)
  } finally {
    state.running = false
  }
}

/** Whether the programs a capture of the scene draws with have landed: the copy of its faces and
 *  the rewrite of the surfaces they draw rough, both asked at the first look that wants them, never
 *  one after the other. One started after the session's first image holds no frame: the light's
 *  capture draws the view on until it lands (`SkyLightCapture.owed`), whose look starts the scene. */
function sceneProgramsReady({ copyScene, rewrite }: CubemapPipelines) {
  const copied = copyScene.ask().ready
  return rewrite.ask().ready && copied
}

/**
 * The scene capture of a sky light: `due` looks at the light, `run` draws the six faces and makes
 * the cube, `recapture` asks one, `forget` starts over when the cube is made again.
 */
export function createSceneCapture(
  device: GPUDevice,
  failed: (error: unknown) => void,
  stage: FilterStage,
  pipelines: () => CubemapPipelines,
  targets: () => SkyLightTargets | undefined,
  landed: () => void,
) {
  const h: SceneHolds = {
    device,
    pipelines,
    failed,
    stage,
    targets,
    state: newSceneCaptureState(),
    words: createCopyWords(),
    landed,
  }
  return {
    /** Looks at this frame's light: whether a capture is due now, its programs landed. */
    due: (input: SkyLightInputs) => lookAtScene(h.state, input) && sceneProgramsReady(pipelines()),
    run: (host: SceneCaptureHost, input: SkyLightInputs) => drawScene(h, host, input),
    recapture: () => recaptureScene(h.state),
    forget() {
      // The cube the light read goes: a light gone the rays have not read, told once (`landed`),
      // as a specified cubemap's is (`captureCubemap.ts` `reset`); the recapture tells its own.
      if (h.state.done) h.landed()
      forgetScene(h.state)
    },
    get done() {
      return h.state.done
    },
    /** Whether the captured cube is whole, no face drawn into it now. */
    get atRest() {
      return h.state.done && !h.state.running
    },
  }
}
