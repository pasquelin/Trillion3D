import type { SettingOptions } from '../settingOptions.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import type { WorldControls } from './camera.ts'
import type { WorldPhysicsOptions } from '../../physics/engine.ts'
import type { RenderScale } from '../../frame/scale/renderScaleOption.ts'
import type { WorldQualityOptions } from './quality.ts'
import { EXPLORER_ONLY_OPTIONS } from '../../../../sdk-core/src/runtime/explorerSwitches.ts'

/** The explorer's options a world hands every session it opens as the page gave them
 *  (`sessionOptions`): the texture copy's budget, the preloading, the stage profile, the
 *  diagnostics' detail and the reference mode, each as `MeasuredWorldOptions` documents it. */
type SessionOptionsGiven = Pick<
  MeasuredWorldOptions,
  'maxTextureUploadMsPerFrame' | 'preload' | 'stageProfile' | 'diagnosticDetail' | 'reference'
>

/** What a page may set when it creates a world; saying nothing is the normal case. Beside the
 *  options below, every setting of the engine's families — the streaming of a partitioned scene's
 *  cells, the HLOD warm-up, the cut, the dynamic resolution, the animation, the shading, the
 *  shadows, the lights, the sky and the rest — is named here by its field. Each holds over the
 *  quality preset; its name, default and range are documented by its own contract
 *  (`../settingOptions.ts`), and `world.<family>` changes it later, from the next frame. A value a
 *  setting does not take is refused. */
export interface WorldOptions extends SettingOptions, SessionOptionsGiven {
  /** The geometry pool the world starts with, in bytes: what `world.budget.geometryPool` reads
   *  until the page sets it, held to what the GPU total leaves it; left out, the share the GPU
   *  total gives it. */
  geometryPoolBytes?: number
  /** The texture pool the world starts with, in bytes: what `world.budget.texturePool` reads
   *  until the page sets it, held to what the GPU total leaves it; left out, the share the GPU
   *  total gives it. */
  texturePoolBytes?: number
  /**
   * Whether the world runs its own loop: it draws when something changes and rests after 120
   * frames with nothing new. `false` lets the page call `world.render()` itself.
   * @defaultValue true
   */
  interactive?: boolean
  /** How many image pixels per screen pixel; left out, the screen's own density. */
  pixelRatio?: number
  /** The controller that moves the camera from the canvas; `world.controls.kind` changes it later.
   *  `'vehicle'` throws `NO_VEHICLE` here: no vehicle is set before the world exists — set
   *  `world.controls.vehicle`, then `kind`; `'avatar'` throws `NO_AVATAR`, an avatar being taken by
   *  `world.controls.possess`. @defaultValue "none" */
  controls?: WorldControls
  /** Stops the world's loads when the signal is aborted. */
  signal?: AbortSignal
  /** The WebGPU device the world draws on, the page's own: every world given it shares it, each
   *  with its own scene, sky, exposure and controls, and none destroys it. Lost, the engine asks
   *  for no other in the page's place: the world fails by name (`WEBGPU_LOST`). Ask it with
   *  `probeWorldDevice()`, which asks for the features and limits the engine draws with. Left
   *  out, the engine's one device, shared by every world that names none and given back when the
   *  last of them is disposed. */
  device?: GPUDevice
  /** Turns the physics on (`world.physics`): `true`, or gravity and budgets — the page's word on
   *  the physics module, written at the world's creation (`world.modules.state('physics')`). Jolt
   *  is fetched only then. @defaultValue false */
  physics?: boolean | WorldPhysicsOptions
  /** Temporal antialiasing: sub-pixel jitter accumulated over frames, at a quality level —
   *  `'off'`, `'low'`, `'medium'`, `'high'`, `'max'` —, `true` the default level. `false` or
   *  `'off'` draws each pixel at its centre, with no history, what a pixel-exact capture asks.
   *  Named here, it holds over the quality preset and a scene's level; switched later by
   *  `world.temporalAntialiasing`. Left out, the preset's level, else the first loaded scene's,
   *  else `'max'`. */
  temporalAntialiasing?: import('../../../../sdk-core/src/contracts/materialOptions.ts').TemporalAntialiasingOption
  /** The fraction of the display per axis the image is drawn at, before temporal antialiasing
   *  rebuilds it to the display: absent, the display's default — 0.5 on a 3840×2160 drawing
   *  buffer, 1 on a 720-tall one, `displayResolutionFraction` —, fixed: the image is drawn at the same scale whether the camera moves or stands, so
   *  stopping it changes nothing. `'auto'` lets the frame budget choose it between `min` and `max`
   *  (`{ min, max }`; by default the controller's floor, `autoFloor`, and that default), a number
   *  fixes it, 1 the display's own size; a third of the display at least (`MIN_RENDER_SCALE`).
   *  Changed later by `world.renderScale`. */
  renderScale?: RenderScale
  /** The most frames a second the world draws, even while its scene moves: a frame is drawn on a
   *  whole number of display refreshes, the fastest such rate at or under it (12 on a 60 Hz
   *  display: one refresh in five), each image shown for the same time; the ticks between draw
   *  and count nothing. A page of several worlds caps those out of focus. Changed later by
   *  `world.maxFrameRate`. Left out, none: the display's rate. */
  maxFrameRate?: number
  /** The quality: a preset, groups at levels of their own or within bounds, the resolution
   *  (`world.quality`). Left out, the preset `'auto'` and the engine's own resolution, the
   *  display's default fraction, held while it shows 30 images a second. */
  quality?: WorldQualityOptions
  /** Debug mode, a development build's tools against a shipping build: the frames are filed
   *  into the CPU step profile (`world.cpuSteps`) and the frame report only in it. It is the
   *  page's, as `?profile` in its address turns it on; `world.diagnostic.debug` switches it later.
   *  @defaultValue false */
  debug?: boolean
  /** A test setting: the noise's image index and the temporal antialiasing's sample no longer
   *  advance, so every image is drawn on one phase of the sequences and two worlds of one pose
   *  compare. Everything else keeps running. @defaultValue false */
  freezeTemporalSequences?: boolean
  /** A test setting, a fixed time step: each frame, the world lives
   *  this many milliseconds, whatever the wall clock — its clips, controllers and physics, the
   *  time its materials and its exposure read, how long a placement has stood still before its cell
   *  is merged, the steps of the distance field's update —, so two runs of one
   *  sequence of frames live one sequence of times. A finite number above zero
   *  (`INVALID_FIXED_TIME_STEP` else). Left out, the wall clock. */
  fixedTimeStep?: number
  /** The engine's loading indicator over the canvas, while a person waits on it: from the world's
   *  creation to its first image presented, a veil with the step under way in plain words, its
   *  count in figures and a bar where it counts, and no time counted; for a load begun after, or a
   *  session opening again, a line on the canvas' lower edge; a fault, its words and its code, till
   *  a session opens again or an image is drawn. Only over a canvas a document holds; it never
   *  moves the page's layout. `false` turns it off — a page that draws its own reads
   *  `world.loading` and hears `world.onLoading` —; `{ words }` gives this world's words in the
   *  page's language (`LoadingWords`: by step id, `LOADING_WORDS`, and `fault`), which win key by
   *  key over those the page gave every world (`setLoadingWords`), English for a word neither
   *  gives. @defaultValue true */
  loadingIndicator?: import('./loading/state.ts').LoadingIndicatorOptions
}

/** The world's options no session types, which the world acts on itself: the camera's controller,
 *  the device (a session is handed the world's as `gpuDevice`), the physics, the quality, the
 *  debug mode and the loading indicator. */
const WORLD_OWN = [
  'controls',
  'device',
  'physics',
  'quality',
  'debug',
  'loadingIndicator',
] as const satisfies readonly Exclude<keyof WorldOptions, keyof MeasuredWorldOptions>[]

/** The settings of the measured worlds' tests, no page's: a script that names one is not heard. */
const TEST_ONLY = ['slotFloor'] as const satisfies readonly (keyof MeasuredWorldOptions)[]

/** The page's options a session is not handed as the page gave them: the explorer's own
 *  (`EXPLORER_ONLY_OPTIONS`), the world's and the tests'. */
const HELD_BACK: ReadonlySet<string> = new Set([
  ...EXPLORER_ONLY_OPTIONS,
  ...WORLD_OWN,
  ...TEST_ONLY,
])

/**
 * The options of every session a world opens: what the page set at creation — every option but
 * those held back (`HELD_BACK`), so a new one reaches the sessions as it reaches the world's schema
 * (`WORLD_OPTIONS_SCHEMA`) —, and over them what the world holds at the moment — its device, its
 * settings, its pools, its hooks. No imported light and no controller of the session's own: a
 * model's lights are nodes of the scene (`LoadedModel.lights`) and the camera's controller is the
 * world's, both written by the world itself. Unset, the pixel ratio is the screen's density,
 * followed as it changes whoever leads (`canvasFollower`).
 */
export const sessionOptions = (
  options: WorldOptions,
  held: Partial<MeasuredWorldOptions>,
): MeasuredWorldOptions => ({
  ...(Object.fromEntries(
    Object.entries(options).filter(([name]) => !HELD_BACK.has(name)),
  ) as Partial<MeasuredWorldOptions>),
  manifestUrl: '',
  importedLights: false,
  interactive: options.interactive !== false,
  ...held,
})
