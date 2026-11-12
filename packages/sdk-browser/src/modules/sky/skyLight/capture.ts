import { skyLightSource } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import type { AirShape } from '../../../lighting/atmosphere/shape.ts'
import { cloudsCompiled } from './captureClouds.ts'
import { createCubemapCapture } from './captureCubemap.ts'
import { createFaceDrawer, skyCompiled } from './captureFaces.ts'
import { createFollower } from './captureFollow.ts'
import { createSkyLook } from './captureLook.ts'
import { createSceneCapture, type SceneCaptureHost } from './captureScene.ts'
import { createFilterStage } from './captureFilter.ts'
import { encodeRealTime } from './captureRealTime.ts'
import type { SkyLightInputs } from './captureInputs.ts'
import { createSkyLightPipelines } from './pipelines.ts'
import { newCaptureState, oweCubes, type CaptureState } from './schedule.ts'
import type { SkyLightTargets } from './targets.ts'
import { readCaptured } from './readCaptured.ts'

/** Whether a pipeline is compiled. */
const isReady = (pipeline: { readonly ready: boolean }) => pipeline.ready

/** What every frame of the capture draws with: its pipelines, its filter, its faces' drawer, the
 *  specified cubemap's capture, and whether every pipeline is compiled (`ready`, its list made once). */
function captureParts(
  device: GPUDevice,
  failed: (error: unknown) => void,
  shape: AirShape,
  landed: () => void,
  held?: () => boolean,
) {
  const made = createSkyLightPipelines(device, failed, shape, held)
  const stage = createFilterStage(device, made.pipelines)
  const listed = Object.values(made.pipelines)
  const cubemap = createCubemapCapture(device, failed, stage, landed, held)
  return {
    made,
    stage,
    faces: createFaceDrawer(device, made),
    cubemap,
    ready: () => listed.every(isReady),
    /** Whether a program of the capture, started where nothing holds the frames for it (`held`
     *  false: after the session's first image), still compiles: the view is drawn on until it lands
     *  and the capture steps with it (`owed`). One asked holds the frames itself. */
    compiling: () => !(held?.() ?? true) && (made.compiling() || cubemap.compiling()),
  }
}

export type { SkyLightInputs } from './captureInputs.ts'

/** What a frame of the capture is encoded with (`encodeFrame`, `captureParts`). */
type CaptureParts = ReturnType<typeof captureParts>

/** This frame's work on `encoder`, the light's source now being `now`. The scene drawn into the cube
 *  once (`'capturedScene'`) is drawn between two frames (`captureScene`), not in this one; the
 *  real-time capture waits for the clouds' program and the shaded sky's. Whether a real-time capture
 *  stepped (none else does). */
function encodeFrame(
  { made, stage, faces, cubemap }: CaptureParts,
  state: CaptureState,
  encoder: GPUCommandEncoder,
  t: SkyLightTargets,
  now: ReturnType<typeof skyLightSource>,
  input: SkyLightInputs,
) {
  stage.slot = 0
  if (now === 'specifiedCubemap') {
    cubemap.encode(encoder, t, input)
    return false
  }
  const steps = now === 'realTime' && cloudsCompiled(made, input) && skyCompiled(made, input)
  if (steps) encodeRealTime(stage, faces, state, encoder, t, input)
  return steps
}

/**
 * THE SKY LIGHT'S CAPTURE, encoded a frame at a time: the sky and the clouds drawn into the faces
 * of a cube (`captureFaces.ts`), the cube's mips, the cube filtered by roughness, and the diffuse
 * light summed into harmonics (`captureFilter.ts`), on the steps and in the order `schedule.ts`
 * says; or, for a specified cubemap, the host's cube — or, none given, the sky module's backdrop's
 * picture — taken to the same (`captureCubemap.ts`). The backdrop's picture handed
 * (`SkyLightInputs.backdrop`) is the sky of a real-time capture's faces, the fog and the clouds laid
 * over it as over the air's (`captureFaces.ts`); a picture handed or taken back, written, turned or
 * scaled is a sky that moved (`owe`).
 * A captured scene (`'capturedScene'`) is drawn between two frames: the owner asks `sceneDue` once a
 * frame and, when it is, awaits `captureScene` after the frame is submitted (`captureScene.ts`);
 * `recapture` asks one. Nothing is wired into a frame: the owner calls `encode` once a frame,
 * before the passes that read the light, and reads the ready cube and the harmonics through `read`.
 * `landed` is told when a specified cubemap's or a captured scene's cube is made: a light the rays have not read. A
 * real-time capture's cubes follow the same sky, and say what moved by `owed`. `held` says whether
 * a program made now holds the frames — before the session's first image —; after it, one is
 * started, the light keeps the cube it had, and the view is drawn on until it lands
 * (`askedPipelines`); none given, every program holds them.
 */
export function createSkyLightCapture(
  device: GPUDevice,
  failed: (error: unknown) => void,
  shape: AirShape,
  landed: () => void,
  held?: () => boolean,
) {
  const parts = captureParts(device, failed, shape, landed, held),
    { made, stage, cubemap, ready, compiling } = parts
  let state = newCaptureState()
  // What the faces were last handed of the backdrop, and what they read over it: another is a sky that moved.
  let pictured: SkyLightInputs['backdrop']
  const look = createSkyLook()
  const followed = createFollower(device, made, restart)
  const targets = () => followed.targets
  const scene = createSceneCapture(device, failed, stage, cubemap.pipelines, targets, landed)
  // Whether the last frame that encoded the capture stepped it: a program refused may not let it (`owed`).
  let stepped = true

  /** The capture starts again: the slices, the specified cubemap's, the backdrop's and the scene's. */
  function restart() {
    state = newCaptureState()
    cubemap.reset()
    scene.forget()
  }

  return {
    /** What the capture reads moved (a face of the sky meshes): `oweCubes`. */
    owe: () => oweCubes(state),
    /** Whether the ready cube may not show what the capture reads yet, while it steps — a real-time
     *  one, or the backdrop's picture's cube made over the frames — or while a program it was
     *  started without holding the frames compiles (`compiling`): one that cannot step, refused,
     *  owes no frame until it does again. */
    get owed() {
      return (state.owed > 0 && stepped) || cubemap.owed || compiling()
    },
    /** Makes the program the light of `part` reads the backdrop's picture with — a real-time
     *  capture's face, a specified cubemap's copy —, compiled while its picture goes up, held or
     *  started as `held` says (`askedPipelines`): the sky module shows one; none for a captured
     *  scene, which draws the image's own. */
    prepareBackdrop(part: SkyLightInputs['part']) {
      const source = skyLightSource(part)
      if (source === 'realTime') made.backdropSky.ask()
      else if (source === 'specifiedCubemap') cubemap.pipelines().copyPanorama.ask()
    },
    /** Whether every pipeline is compiled: until then a frame encodes nothing. */
    get ready() {
      return ready()
    },
    /** This frame's work on `encoder`, once a frame. */
    encode(encoder: GPUCommandEncoder, input: SkyLightInputs) {
      const { t, now } = followed.follow(input)
      const handed = input.backdrop !== pictured
      pictured = input.backdrop
      if (now === 'realTime') {
        // What lies over the backdrop is looked at only while one is shown: a frame without one reads none of it.
        const moved = input.backdrop !== undefined && look.moved(input)
        // The backdrop's picture handed, taken back or moved, or what lies over it: the next cube holds it whole.
        if (handed || moved) oweCubes(state)
        // A sky of the backdrop whose look holds, its cubes made whole of it, is captured no more: a
        // camera that moves costs nothing, as a copied picture's (`captureLook.ts`).
        if (input.backdrop && state.complete && state.owed === 0) return
      }
      stepped = encodeFrame(parts, state, encoder, t, now, input)
    },
    /** Whether a scene capture is due now: the light captures a scene, it was asked one, none is
     *  drawing, and the programs are compiled. Looks at the light, once a frame. */
    sceneDue(input: SkyLightInputs) {
      followed.follow(input)
      return scene.due(input) && ready()
    },
    /** Draws the scene aside from the light's position and makes the cube (`captureScene.ts`);
     *  awaited after the frame is submitted. */
    captureScene: (host: SceneCaptureHost, input: SkyLightInputs) => scene.run(host, input),
    /** Asks a capture of the scene at the next look: the host's `recapture`. */
    recapture: () => scene.recapture(),
    /** What the lighting reads: the ready filtered cube with its mips and the harmonics' buffer
     *  (`readCaptured`); none before the first frame, and none while a specified cubemap or a
     *  scene is not captured yet. */
    read: () =>
      readCaptured(followed.targets, followed.source, state, cubemap, scene, pictured?.scale),
    dispose: () => followed.destroy(),
  }
}

/** The capture (`createSkyLightCapture`). */
export type SkyLightCapture = ReturnType<typeof createSkyLightCapture>
