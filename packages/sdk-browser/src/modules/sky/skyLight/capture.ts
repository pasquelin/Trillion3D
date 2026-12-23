import { skyLightSource } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import type { AirShape } from '../../../lighting/atmosphere/shape.ts'
import { cloudsCompiled } from './captureClouds.ts'
import { createCubemapCapture } from './captureCubemap.ts'
import { createFaceDrawer, skyCompiled } from './captureFaces.ts'
import { createFollower } from './captureFollow.ts'
import { createSkyLook } from './captureLook.ts'
import { createSceneCapture, type SceneCaptureHost } from './captureScene.ts'
import { createFilterStage, followCapped } from './captureFilter.ts'
import { createCappedIrradiance } from './cappedIrradiance.ts'
import { encodeRealTime } from './captureRealTime.ts'
import type { SkyLightInputs } from './captureInputs.ts'
import { createSkyLightPipelines } from './pipelines.ts'
import {
  cubesAwaited,
  newCaptureState,
  oweCubes,
  restartCube,
  type CaptureState,
  type CubeBarrier,
} from './schedule.ts'
import type { SkyLightTargets } from './targets.ts'
import { readCaptured } from './readCaptured.ts'

/** Whether a pipeline is compiled. */
const isReady = (pipeline: { readonly ready: boolean }) => pipeline.ready
/** Whether a pipeline's compile ended: compiled, or refused (its retry may land it later). */
const isEnded = (pipeline: { readonly ended: boolean }) => pipeline.ended

/** What every frame of the capture draws with: its pipelines, its filter, its faces' drawer, the
 *  specified cubemap's capture, and whether every pipeline is compiled (`ready`, its list made once). */
function captureParts(
  device: GPUDevice,
  failed: (error: unknown) => void,
  shape: AirShape,
  landed: () => void,
) {
  const made = createSkyLightPipelines(device, failed, shape)
  const capped = createCappedIrradiance(device, {
    layout: () => made.capped.ask().layout,
    pipeline: () => made.capped.ask().stage.get(),
  })
  const stage = createFilterStage(device, made.pipelines, capped)
  const listed = Object.values(made.pipelines)
  const cubemap = createCubemapCapture(device, failed, stage, landed)
  return {
    made,
    stage,
    faces: createFaceDrawer(device, made),
    cubemap,
    ready: () => listed.every(isReady),
    /** Whether a pipeline was refused, every other compile ended: no cube until its retry lands. */
    refused: () => !listed.every(isReady) && listed.every(isEnded),
    /** Whether a program of the capture started after the session's first image, where nothing
     *  holds the frames for it, still compiles: the view is drawn on until it lands (`owed`). One
     *  asked before it holds the frames itself. */
    compiling: () => made.compiling() || cubemap.compiling(),
    /** Whether one landed since the last call, told once: the capture makes it its state (`heard`). */
    landed() {
      const drawn = made.landed(),
        copied = cubemap.landed()
      return drawn || copied
    },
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
 * `landed` is told, once, whenever the cube the light reads is made whole with a light the rays
 * have not read, or let go: a specified cubemap's or the backdrop picture's of another key, a
 * picture written again once the cubes it owes are made (`capturePicture.ts`), a captured scene's,
 * a real-time cube owed — what it reads moved (`owe`, a backdrop handed), a program landed
 * (`heard`), what lies over a backdrop moved where it is sliced — once made, a cube let go; never
 * at rest, nor at each image for a look that moves at each, nor for a program landing
 * that remakes no cube the light reads. A real-time capture says what moved by `owed`. A program
 * made before the session's first image holds the frames; one made after it is started, the light
 * keeping the cube it had and the view drawn on until it lands, then until a cube begun with it is
 * whole (`askedPipelines`' `swaps`, `heard`).
 */
export function createSkyLightCapture(
  device: GPUDevice,
  failed: (error: unknown) => void,
  shape: AirShape,
  landed: () => void,
) {
  const held = holdCapture(device, failed, shape, landed),
    { parts, followed, scene } = held
  return {
    /** What the capture reads moved (a face of the sky meshes): `oweCubes`. */
    owe: () => oweCubes(held.state, 'change'),
    /** Whether the ready cube may not show what the capture reads yet (`owedOf`). */
    get owed() {
      return owedOf(held)
    },
    /** Whether the next image steps a cube the barrier `barrier` draws for (`awaitedOf`): a
     *  barrier's answer, its first noting what it waits for (`cubesAwaited`). */
    awaited: (barrier: CubeBarrier) => awaitedOf(held, barrier),
    /** The real-time capture's slices: the moves counted and the count each cube was begun at.
     *  @internal Read by captureParked.test.ts. */
    get schedule(): Readonly<CaptureState> {
      return held.state
    },
    /** Makes the program the light of `part` reads the backdrop's picture with
     *  (`prepareBackdropOf`). */
    prepareBackdrop: (part: SkyLightInputs['part']) => prepareBackdropOf(parts, part),
    /** Whether every pipeline is compiled: until then a frame encodes nothing. */
    get ready() {
      return parts.ready()
    },
    /** Whether a pipeline was refused, the others' compiles ended: no cube is made until its retry
     *  lands, and the sky shows without the light meanwhile (`followSkyLanding`). */
    get refused() {
      return parts.refused()
    },
    /** This frame's work on `encoder`, once a frame (`encodeCapture`). */
    encode: (encoder: GPUCommandEncoder, input: SkyLightInputs) =>
      encodeCapture(held, encoder, input),
    /** Whether a scene capture is due now: the light captures a scene, it was asked one, none is
     *  drawing, and the programs are compiled. Looks at the light, once a frame. */
    sceneDue(input: SkyLightInputs) {
      followed.follow(input)
      return scene.due(input) && parts.ready()
    },
    /** Draws the scene aside from the light's position and makes the cube (`captureScene.ts`);
     *  awaited after the frame is submitted. */
    captureScene: (host: SceneCaptureHost, input: SkyLightInputs) => scene.run(host, input),
    /** Asks a capture of the scene at the next look: the host's `recapture`. */
    recapture: () => scene.recapture(),
    /** What the lighting reads: the ready filtered cube with its mips and the harmonics' buffer
     *  (`readCaptured`); none before the first frame, and none while a specified cubemap or a
     *  scene is not captured yet. */
    read: () => readOf(held),
    dispose() {
      followed.destroy()
      parts.stage.capped!.dispose()
    },
  }
}

/** What a capture keeps from its first frame: its parts, the follower of the targets its cube is
 *  made in — which starts the capture again where they are made again (`restart`) —, the scene's
 *  capture into them, the look and a capture state of its own. */
function holdCapture(
  device: GPUDevice,
  failed: (error: unknown) => void,
  shape: AirShape,
  landed: () => void,
): CaptureHeld {
  const parts = captureParts(device, failed, shape, landed),
    { made, stage, cubemap } = parts
  const followed = createFollower(device, made, () => restart(held))
  const targets = () => followed.targets
  const scene = createSceneCapture(device, failed, stage, cubemap.pipelines, targets, landed)
  const held: CaptureHeld = {
    parts,
    followed,
    scene,
    look: createSkyLook(),
    landed,
    state: newCaptureState(),
    pictured: undefined,
    stepped: true,
  }
  return held
}

/** What the lighting reads of the capture (`readCaptured`). */
function readOf({ followed, state, parts, scene, pictured }: CaptureHeld) {
  const { targets, source } = followed
  return readCaptured(targets, source, state, parts.cubemap, scene, pictured?.scale)
}

/** What a capture keeps from one frame to the next (`createSkyLightCapture`). */
interface CaptureHeld {
  readonly parts: CaptureParts
  readonly followed: ReturnType<typeof createFollower>
  readonly scene: ReturnType<typeof createSceneCapture>
  readonly look: ReturnType<typeof createSkyLook>
  /** Told once a real-time cube owed is made whole (`encodeCapture`), as the other sources tell
   *  theirs (`createSkyLightCapture`'s `landed`). */
  readonly landed: () => void
  /** The real-time capture's slices (`schedule.ts`), begun again at each start (`restart`). */
  state: CaptureState
  /** What the faces were last handed of the backdrop, and what they read over it: another is a
   *  sky that moved. */
  pictured: SkyLightInputs['backdrop']
  /** Whether the last frame that encoded the capture stepped it: a program refused may not let it
   *  (`owedOf`). */
  stepped: boolean
}

/** The capture starts again: the slices, the specified cubemap's, the backdrop's and the scene's. */
function restart(held: CaptureHeld) {
  held.state = newCaptureState()
  held.parts.cubemap.reset()
  held.scene.forget()
}

/** Whether a program the capture started after the session's first image still compiles; one that
 *  landed since the last read begins the cube under way again with it (`restartCube`), the capture
 *  stepping it from the next frame on: the landing is the capture's state from then on, the same
 *  answer to every reader, until that cube is whole. A capture whose own programs are not all
 *  compiled steps nothing — one of them refused, never —: the landing that completes them begins
 *  its cube, and none owes a frame before. */
function heard(held: CaptureHeld) {
  if (held.parts.landed() && held.parts.ready()) {
    restartCube(held.state)
    held.stepped = true
  }
  return held.parts.compiling()
}

/** Whether the ready cube may not show what the capture reads yet, while it steps — a real-time
 *  one, or the backdrop's picture's cube made over the frames — or while a program it was started
 *  without holding the frames compiles, then until a cube begun with it is whole (`heard`): one
 *  that cannot step, refused, owes no frame until it does again. A landing costs one cube of
 *  frames (`restartCube`): 17 with the defaults, one where the capture is not sliced. */
function owedOf(held: CaptureHeld) {
  // Heard at each read, before any other answer: a landing is never left to a later image.
  const compiling = heard(held)
  return (held.state.owed > 0 && held.stepped) || held.parts.cubemap.owed || compiling
}

/** Whether the next image of the view steps a cube a barrier draws for (`cubesAwaited`, the
 *  real-time one's or the backdrop's picture's), the landings heard first as `owedOf` does: the
 *  cube that holds what was counted at the barrier's first answer, never a move made after it. None
 *  while the capture cannot step — a program of it held or refused —, nor for a program that
 *  compiles: the ledger waits for that (`swapsSettled`), then its landing begins the cube the
 *  barrier draws for (`restartCube`). Both asked, each noting its count for `barrier` at the same
 *  answer. */
function awaitedOf(held: CaptureHeld, barrier: CubeBarrier) {
  heard(held)
  const drawn = cubesAwaited(held.state, held.stepped, barrier),
    copied = held.parts.cubemap.awaited(barrier)
  return drawn || copied
}

/** Makes the program the light of `part` reads the backdrop's picture with — a real-time capture's
 *  face, a specified cubemap's copy —, compiled while its picture goes up, held only before the
 *  session's first image (`askedPipelines`): the sky module shows one; none for a captured scene,
 *  which draws the image's own. */
function prepareBackdropOf({ made, cubemap }: CaptureParts, part: SkyLightInputs['part']) {
  const source = skyLightSource(part)
  if (source === 'realTime') made.backdropSky.ask()
  else if (source === 'specifiedCubemap') cubemap.pipelines().copyPanorama.ask()
}

/** This frame's work of the capture on `encoder`, a landing heard and its light's source followed
 *  first (a source or a side that changed starts it again, `restart`); a real-time cube owed and
 *  made whole by it told (`landed`), once. */
function encodeCapture(held: CaptureHeld, encoder: GPUCommandEncoder, input: SkyLightInputs) {
  // Heard before the step, as at every read: the cube a landing begins again is owed from it.
  heard(held)
  // Read before the capture follows its side and its source: one that starts it again (`restart`)
  // drops the slices owed, and makes whole in this image the cube that holds what they owed.
  const owed = held.state.owed > 0
  const { t, now } = held.followed.follow(input)
  const { stage } = held.parts
  stage.capped!.follow(input.rayCap)
  const handed = input.backdrop !== held.pictured
  held.pictured = input.backdrop
  // What a cube made whole tells: what was owed before this image's look — a move told (`owe`), a
  // landing heard, the slices under way — or the backdrop handed, written, turned, scaled or taken
  // back. What the look sees move in this image alone is followed, as a light without a backdrop
  // follows its sky: told once a cube under way holds it (sliced), never at each image a cube made
  // whole at each follows a look that moves at each (the clouds' drift, the eye's adaptation).
  const owing = owed || handed
  if (now === 'realTime') {
    // What lies over the backdrop is looked at only while one is shown: a frame without one reads none of it.
    const moved = input.backdrop !== undefined ? held.look.moved(input) : 'still'
    // The backdrop's picture handed, taken back, written or moved, or what lies over it: the next
    // cube holds it whole. A picture handed is a change, a still one written into the same texture
    // as a film's frame: a barrier draws for it, and never chases a film, whose frames come after its
    // first answer (`cubesAwaited`).
    if (handed) oweCubes(held.state, 'change')
    else if (moved !== 'still') oweCubes(held.state, moved)
    // A sky of the backdrop whose look holds, its cubes made whole of it, is captured no more: a
    // camera that moves costs nothing, as a copied picture's (`captureLook.ts`).
    if (input.backdrop && held.state.complete && held.state.owed === 0) {
      // But the cap a mirror's sum is held to, which may move alone.
      if (followCapped(stage, encoder, t, held.state.ready)) held.landed()
      return
    }
  } else if (now === 'capturedScene' && held.scene.atRest && followCapped(stage, encoder, t, 0))
    held.landed()
  held.stepped = encodeFrame(held.parts, held.state, encoder, t, now, input)
  if (held.stepped && owing && held.state.owed === 0) held.landed()
}

/** The capture (`createSkyLightCapture`). */
export type SkyLightCapture = ReturnType<typeof createSkyLightCapture>
