import type { BasicLightEntry } from '../../../../sdk-core/src/scene/light/simpleLights.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { SceneFog } from '../../../../sdk-core/src/scene/core/fog.ts'
import type { ResolvedAtmosphere } from '../../../../sdk-core/src/scene/core/atmosphere.ts'
import type { SceneToneMapping } from '../../../../sdk-core/src/scene/core/environment.ts'
import type { SceneExposure } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { ViewRect } from './views.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { openMeasuredWorld, MeasuredWorld } from '../explorer.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import type { OpeningHeard } from '../openWatch.ts'
import type { WorldLoading } from './loading/state.ts'
import type { Scene } from './scene.ts'
import type { worldDiagnostic } from './handles.ts'
import type { WorldModules } from './worldModules.ts'
import type { HeadlessParts } from './worldParts.ts'

/** What a world hands its runtime (`runtime.ts`): its canvas, scene and camera, the session
 *  options of the moment, and the hooks that hear each session and frame. */
export type WorldRuntimeInputs = {
  canvas: HTMLCanvasElement
  scene: Scene
  camera: () => Camera
  /** The rectangle of the canvas the main view is drawn over (`world.viewport`), none for the
   *  whole: the shape its camera is drawn at, or the frame of the camera's own (`drawnRect`). */
  viewport: () => ViewRect | undefined
  /** Before each frame, once the canvas is followed: the main view placed where its picture is
   *  drawn now (`views.ts`, `follow`). */
  placeMain?: () => void
  /** The session options of the moment: pools, loop and hooks — built anew at each read, a
   *  session's to open with (`../world/budget.ts`, `sessionPools`). */
  options: () => MeasuredWorldOptions
  /** The pages the world's decoded-page cache holds, read in place: what a reopen kept
   *  (`session-reopen`, `keptPages`). Never counted through `options`, whose building is a
   *  session's to open with. */
  cachedPages?: () => number
  /** Whether the world draws its frames (`world.drawing`): its held switch, read in place. */
  drawing: () => boolean
  /** The world's simple lights (`world.setSimpleLights`), read as a session opens. */
  simpleLights: () => readonly BasicLightEntry[]
  /** Runs on every new session, before its first frame: diagnostic mode, pools, the switches
   *  changed since it was `given` its options. */
  opened: (explorer: MeasuredWorld, given: MeasuredWorldOptions) => void
  frame: (metrics: FrameMetrics) => void
  /** What the page set: exposure, curve, sharpening, vignette, fog and atmosphere; the lights add
   *  their irradiance. */
  display: () => {
    exposure: SceneExposure
    toneMapping: SceneToneMapping
    sharpness?: number
    vignette?: number
    fog?: SceneFog
    atmosphere?: ResolvedAtmosphere
  }
  /** The world's modules: the sky module's lights and parts are read from them. */
  modules: WorldModules
  /** Whether the world has drawn a frame yet. */
  drawn: () => boolean
  /** Settles once the world's device is granted, a lost one asked again. */
  ready: () => Promise<unknown>
  /** Whether a device may be granted at all: one the world holds, or a WebGPU the browser exposes.
   *  None (`false`): nothing is fetched nor cut for a session before the refusal (`ready`) is said;
   *  unset, one may. */
  offered?: () => boolean
  /** The loads of models a session not yet opened waits for, none when none is (`loader.ts`). */
  loading?: () => Promise<unknown> | undefined
  /** Every model load in flight, until the scene holds its model; none when none is (`loader.ts`):
   *  what a wait for the world's image waits for (`readiness.ts`). */
  flying?: () => Promise<unknown> | undefined
  /** Hears what the world's first opening waits for before its session notes its own steps: the
   *  meshes read and cut (`contents`), the session about to open (`opening`) — its loading
   *  (`loading/steps.ts`, `stepOfNote`). */
  noted?: OpeningHeard
  /** What a person waits for now (`world.loading`): the words of a world that has drawn nothing. */
  loadingNow?: () => WorldLoading
  /** The world's notices; each opening, tried or not; a session or a scene that failed, kept. */
  diagnostic: Pick<ReturnType<typeof worldDiagnostic>, 'notices' | 'failed' | 'opening'>
  /** The objects the world names one by one — an outline's, a camera's hidden or only shown ones —:
   *  their placements draw themselves, merged into no assembly (`assemblies/`). */
  named?: () => readonly Object3D[]
  /** Opens a session; stands for the engine's own. */
  open?: typeof openMeasuredWorld
  /** Whether its sessions are handed their engine's factory (`MeasuredWorldOptions.engine`), read
   *  without building `options`: an opening then warms no renderer family (`warmOpening`). */
  ownEngine?: boolean
  /** A headless world's parts (`worldParts`): it opens no session and prepares nothing of its scene
   *  for one; a wait asked of it finds none, at once, and a frame is lived by them (`lived`). */
  headless?: HeadlessParts
  /** The real milliseconds its frames lived, in its slot `[0]`, for a world on a fixed time step
   *  (`WorldOptions.fixedTimeStep`, `frames/frames.ts`), its clock's pause and dilation aside: what its
   *  cells wait on (`assemblies/`), read in place every frame; unset, the wall clock. */
  clock?: Float64Array
}
