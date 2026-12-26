import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import {
  DEFAULT_SHARPNESS,
  DEFAULT_TONE_MAPPING,
  DEFAULT_VIGNETTE,
} from '../../../../sdk-core/src/scene/core/environment.ts'
import { DEFAULT_EXPOSURE } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { cameraAdopter } from './link.ts'
import { resolveWorldTarget, type WorldTarget } from './target.ts'
import { worldDevice, type WorldDevice } from './sharedDevice.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { createWorldFrames } from './frames/frames.ts'
import { Scene } from './scene.ts'
import { worldModelLoader } from './loader.ts'
import type { WorldOptions } from './options.ts'
import {
  controlsLoop,
  controlsAvatarSwitch,
  controlsInHand,
  worldControlsHandle,
} from './controls/controlsHandle.ts'
import { worldDiagnostic } from './handles.ts'
import { worldPools } from './budget.ts'
import { rangeStores } from '../../geometry/cluster/rangeStore.ts'
import { waterMoves } from '../../modules/water/world/engine.ts'
import { createWorldPhysics, type WaterSight } from '../../physics/engine.ts'
import { families } from '../host/families.ts'
import { worldSwitches, type WorldSwitches } from './switches.ts'
import { benchmarkLife, worldBenchmark as benchmarkOf } from '../../modules/benchmark/engine.ts'
import { worldMixerView } from './mixerView.ts'
import { createWorldViews } from './views.ts'
import { worldRuntimeOf, type WorldState } from './worldRuntime.ts'
import { createWorldModules, type SlotLife } from './worldModules.ts'
import {
  FILLED_MODULE_NAMES,
  SLOT_MODULES,
  SLOT_MODULE_NAMES,
  type FilledModule,
  type SlotModule,
} from './slotModules.ts'
import { createParticleSet } from '../../modules/particles/engine.ts'
import { WorldListener } from '../../modules/audio/engine.ts'
import { createWorldAnimation } from '../../modules/animation/engine.ts'
import { createEffectsLife } from '../../modules/effects/world/engine.ts'
import { createGuidesLife } from '../../modules/guides/engine.ts'
import { createDeformationLife } from '../../modules/deformation/world/engine.ts'
import { createFoliageLife } from '../../modules/foliage/life/engine.ts'
import { createPartitionLife } from '../../modules/worldGrid/life/engine.ts'
import { followSettingWord } from './settingWord.ts'
import { createSlotLife } from './slotLife.ts'
import type { PassSlotFamily } from '../../frame/slots/passSlot.ts'
import type { PartitionFeed } from '../../geometry/partition/sourceFeed.ts'
import { followWorldMarks } from '../../modules/marks/world/engine.ts'
import { whenFirstImageShown, type WorldLoadingState } from './loading/state.ts'
import { sessionLeases, type SessionLeases } from './pageLeave.ts'
import { worldLoadingOf } from './loading/follow.ts'
import { grassPushersOf } from './grassPushers.ts'
import {
  createVehicleSoundsLife,
  createWorldVehicleSounds,
  followWorldVehicleSounds,
} from '../../modules/vehicleSounds/world/engine.ts'

/** The state a world starts in: a perspective camera, the display defaults, nothing animating. */
/** No run-time field waited for: no session open to read them of. */
const NO_FIELDS = Object.freeze({ built: 0, waited: 0 })

const startingState = (): WorldState => ({
  camera: new Camera('perspective'),
  toneMapping: DEFAULT_TONE_MAPPING,
  exposure: DEFAULT_EXPOSURE,
  sharpness: DEFAULT_SHARPNESS,
  vignette: DEFAULT_VIGNETTE,
  animating: false,
  disposed: false,
})

/** The world's views (`views.ts`), over its canvas at its pixel ratio, handing its guides on, its
 *  main view placed by its camera's shape. */
const worldViewsOf = (
  canvas: HTMLCanvasElement,
  options: WorldOptions,
  invalidate: () => void,
  guides: () => WorldSwitches['guides'],
  camera: () => Camera,
) => createWorldViews({ canvas, pixelRatio: options.pixelRatio, invalidate, guides, camera })

/** The session drawing the world now, read by its methods: a disposed world refuses them. */
const liveOf =
  (state: WorldState, runtime: { readonly explorer: WorldParts['runtime']['explorer'] }) => () => {
    if (state.disposed) throw new Error('World disposed')
    return runtime.explorer
  }

/** What a headless world (`headless()`) is made with in place of what draws: built by its family
 *  (`../../api/headlessCode.ts`), so none of it is in the core. */
export interface HeadlessParts {
  /** Its device: none, and none asked. */
  device: WorldDevice
  /** What a read of a session, or of the physics' session — a query, `world.physics.overlap`, an
   *  exact `world.raycast` —, is refused with (`HEADLESS_WORLD`). */
  refusal: () => Error
  /** Its frame, a tick with no session (`world.render`): `before` steps it, then `after` runs its
   *  hooks on metrics that measure nothing, which it returns. */
  lived: (before: () => void, after: (metrics: FrameMetrics) => void) => FrameMetrics
  /** Its ticks step its controller: it leads itself (`interactive`), as its loop would. */
  steps: boolean
}

/** The world's diagnostic (`worldDiagnostic`), on what its `runtime` draws now, a failed opening
 *  told to its `loading`. A headless world's
 *  refuses an inspection at once (`HeadlessParts.refusal`): no session will ever draw the image it
 *  reads. */
function diagnosticOf(
  options: WorldOptions,
  invalidate: () => void,
  runtime: () => WorldParts['runtime'],
  headless: HeadlessParts | undefined,
  loading: () => WorldLoadingState,
) {
  const diagnostic = worldDiagnostic(
    () => runtime().explorer,
    options.debug,
    invalidate,
    runtime,
    (error) => loading().failed(error),
  )
  if (headless) {
    const inspect = () => Promise.reject(headless.refusal())
    diagnostic.handle = joined(diagnostic.handle, { inspect })
  }
  return diagnostic
}

/** The world's loading (`worldLoadingOf`) on its `canvas`, `frames` and `device`: the fields its
 *  first image waits for, read through the session its `runtime` opened when its frames are heard,
 *  and whether it draws (`world.drawing`), read from its `switches` once that session is open —
 *  both made after it, so read late. */
function loadingOf(
  { canvas, frames, device }: Pick<WorldParts, 'canvas' | 'frames' | 'device'>,
  late: { runtime: () => WorldParts['runtime']; switches: () => WorldSwitches },
  options: WorldOptions,
  headless: HeadlessParts | undefined,
) {
  const fields = () => late.runtime().explorer?.engine.firstImageFields() ?? NO_FIELDS
  const drawing = () => late.switches().held.drawing
  return worldLoadingOf({ canvas, frames, device, fields, drawing }, options, headless)
}

/** What a world draws with: its device (the page's, else the engine's one, `worldDevice`), a loss
 *  of it renewing the `runtime`'s session, and the quality's hardware benchmark run on it, with the
 *  life its module (`modules`) stops and whose runs read its state — a world being disposed
 *  (`state`) ends them with its own end —, the run `'auto'` makes started once its `loading` says
 *  its first image shown; for a headless world, its own and none. A preparation's world
 *  (`prepares`, `prepareEngine`) shows its image to none: its `'auto'` run never measures — no code
 *  fetched, nothing kept — and its levels are those `'auto'` opens a world with; its sessions are
 *  none a preparation holds pipelines for (`worldDevice`). Each part made after it is read late. */
function worldDrawing(
  options: WorldOptions,
  headless: HeadlessParts | undefined,
  state: WorldParts['state'],
  {
    runtime,
    modules,
    loading,
  }: {
    runtime: () => WorldParts['runtime']
    modules: () => WorldParts['modules']
    loading: () => WorldLoadingState
  },
  prepares: boolean,
) {
  if (headless) return { device: headless.device, benchmark: undefined }
  const regranted = (lostAt: number) => runtime().renew('device-lost', lostAt)
  const device = worldDevice(options.device, regranted, prepares)
  const life = benchmarkLife(
    () => modules().page.state('benchmark'),
    () => state.disposed,
  )
  // A preparation's first image, which no one sees: a wait of its run's own, let go with it. Else
  // the first image shown, then every compile of the device done (`compilesDone`): no measure is
  // taken beside them. The renderer that drew the image holds them: the core reads it there.
  const shown = prepares
    ? () => new Promise<void>(() => {})
    : () =>
        whenFirstImageShown(loading()).then(() =>
          families.webgpu.get()?.compilesDone(device.gpuDevice),
        )
  return { device, benchmark: { life, quality: benchmarkOf(device, life, shown) } }
}

/** The world's model loader (`loader.ts`), on its device, its signal and its page cache, telling
 *  the world what it reads: a model's manifest naming its scene's temporal anti-aliasing level, the
 *  `scene` setting — the first such model deciding —, and a manifest read while a session runs,
 *  what the model will draw with asked of the session now; its models deform as the deformation
 *  module's word says (`deformationGate`), no code of it fetched ahead while it is off; each load
 *  told to the world's `loading`. */
function worldLoaderOf(
  {
    device,
    options,
    pools,
    loading,
  }: Pick<WorldParts, 'device' | 'pools' | 'loading'> & { options: WorldOptions },
  runtime: () => WorldParts['runtime'],
  switches: () => WorldSwitches,
) {
  return worldModelLoader(
    device.ready,
    options.signal,
    pools.pageCache,
    () => runtime().holdsSession,
    {
      added: (model) => {
        const level = model.metadata.temporalAntialiasing
        if (level !== undefined) switches().sceneTemporalAntialiasing(level)
      },
      foreseen: (metadata) => runtime().explorer?.foreseeManifest(metadata),
      deforms: () => switches().held.deformationGate.drawn,
      started: () => loading.started(),
    },
  )
}

/** The world's `world.controls` (`worldControlsHandle`) over its camera, its physics' character and
 *  its guides: an avatar's callback that throws is its `diagnostic.error`, never the end of a change. */
const worldControlsOf = (
  options: WorldOptions,
  state: WorldState,
  canvas: HTMLCanvasElement,
  invalidate: () => void,
  physics: ReturnType<typeof createWorldPhysics>,
  guides: () => WorldSwitches['guides'],
  diagnostic: ReturnType<typeof worldDiagnostic>,
) =>
  worldControlsHandle(
    options.controls ?? 'none',
    () => state.camera,
    canvas,
    invalidate,
    physics.character,
    guides,
    diagnostic.report,
  )

/** What the water's sight reads of its world. */
type SightedWorld = Parameters<
  NonNullable<ReturnType<typeof families.waterSight.get>>['createWaterSight']
>[0]

/** Whether a view shows the world's water move: never where nothing moves it (`waterMoves`), which
 *  leaves the world at rest and fetches nothing; else by the water's sight, fetched by the first ask.
 *  Until it lands, or while it is refused, water that moves is seen: it moves in every image, the
 *  first among them, and asks the next frame. */
function waterSightOf(world: SightedWorld): WaterSight {
  let sight: WaterSight | undefined
  return (meshes, surface) => {
    if (!waterMoves(meshes, surface.crest, world.switches)) return false
    sight ??= families.waterSight.get()?.createWaterSight(world)
    return sight?.(meshes, surface) ?? true
  }
}

/** The world's physics (`createWorldPhysics`) on its scene and camera, a headless world's
 *  simulating nothing; its life bound to its module, its switch the page's word on that module
 *  (`WorldModules.bindPhysics`), written at once where `options.physics` turns it on. */
const worldPhysicsOf = (
  world: SightedWorld & Pick<WorldParts, 'runtime' | 'scene' | 'state' | 'modules' | 'headless'>,
  options: WorldOptions,
) =>
  createWorldPhysics(
    world.runtime,
    world.scene,
    () => world.state.camera,
    options.physics,
    world.headless,
    world.modules.bindPhysics,
    waterSightOf(world),
  )

/** Runs `release` on the engine of the world's open session, which asks that session an image
 *  where it says the image changed (it gave back what it held, or follows a module's word). None
 *  open, nothing is run; a world being disposed releases nothing here: its session's close gives
 *  everything back. */
function giveBack(
  state: WorldState,
  runtime: () => WorldParts['runtime'],
  release: (engine: NonNullable<WorldParts['runtime']['explorer']>['engine']) => boolean,
) {
  if (state.disposed) return
  const session = runtime().explorer
  if (session && release(session.engine)) session.invalidate()
}

/** The world's particle emitters (`createParticleSet`) on its held pools, stepping with its frames,
 *  spawning at its effects quality; a change asks a frame as `world.invalidate` does, and their
 *  release gives back what its open session holds of them on the GPU, the image after drawn
 *  without them where it held some. A world being disposed releases nothing here: its session's
 *  close gives them back, its held image dropped first. Made ahead of the world's modules, whose
 *  particles module starts and stops their life from the modules' first start. */
function worldParticlesOf(
  {
    switches,
    frames,
    state,
    headless,
  }: Pick<WorldParts, 'switches' | 'frames' | 'state' | 'headless'>,
  runtime: () => WorldParts['runtime'],
) {
  return createParticleSet(
    switches.held.particles,
    {
      quality: switches.quality,
      clock: frames.worldClock,
      beforeFrame: frames.before,
      onFrame: frames.add,
      invalidate: () => runtime().ask(),
      release: () => giveBack(state, runtime, (engine) => engine.releaseParticles()),
    },
    !!headless,
  )
}

/** The life of the world's effect chain (`createEffectsLife`) over its gate (`effectsGate`): a
 *  kind turned off gives back what its open session holds of it on the GPU, the image after drawn
 *  without it where it held some — turned off while a session opens, as that session opens
 *  (`EffectsLife.opened`). A world being disposed releases nothing here: its session's close gives
 *  them back. */
const worldEffectsOf = (
  { switches, state }: Pick<WorldParts, 'switches' | 'state'>,
  runtime: () => WorldParts['runtime'],
) =>
  createEffectsLife(switches.held.effectsGate, switches.held.effects, (off) =>
    giveBack(state, runtime, (engine) => engine.releaseEffects(off)),
  )

/** The life of the world's guides (`createGuidesLife`) over its guide set: drawn no more — at the
 *  turn, or as a session opens after it —, they give back what its open session holds of them on
 *  the GPU, the image after drawn where it held some, so what was set aside goes with that image's
 *  submission even where the set holds no guide to ask one. A world being disposed releases
 *  nothing here: its session's close gives them back. */
const worldGuidesOf = (
  { switches, state }: Pick<WorldParts, 'switches' | 'state'>,
  runtime: () => WorldParts['runtime'],
) =>
  createGuidesLife(switches.held.guides, () =>
    giveBack(state, runtime, (engine) => engine.releaseGuides()),
  )

/** The life of the world's deformation (`createDeformationLife`) over its gate: at each turn, and
 *  as a session opens after a turn none heard, its open session follows the word
 *  (`Engine.followDeformation`) — off, its models held at rest and all the deformation's code holds
 *  given back; on, its models deformed again —, an image asked where that changed what it draws;
 *  none open, the turn is unheard. A world being disposed releases nothing here: its session's
 *  close gives it back. */
const worldDeformationOf = (
  { switches, state }: Pick<WorldParts, 'switches' | 'state'>,
  runtime: () => WorldParts['runtime'],
) =>
  createDeformationLife(switches.held.deformationGate, () => {
    if (state.disposed) return true
    const session = runtime().explorer
    if (!session) return false
    if (session.engine.followDeformation()) session.invalidate()
    return true
  })

/** What the life of a module behind a row of the pass slots is told at each turn (`on`): the
 *  world's open session asked an image — on, its views drawn again once first
 *  (`Engine.passSlotStarted`), so a view at rest, whose hold the gate's word does not move, reads
 *  the word again, the row's code asked where the image wants it —, and, off, made first to give
 *  back all that code holds (`Engine.releasePassSlot`), an image asked whether it held some or not:
 *  a still image's predicates read the row's word. A session told as it `opened` while the module
 *  is off read the gate as it was prepared: its views marked and an image asked only where it held
 *  some (`releasePassSlot`'s `mark` false). A world being
 *  disposed releases nothing here: its session's close gives it back. */
const slotTurned =
  (state: WorldState, runtime: () => WorldParts['runtime'], family: PassSlotFamily) =>
  (on: boolean, opened = false) => {
    if (state.disposed) return
    const session = runtime().explorer
    if (on) session?.engine.passSlotStarted()
    const held = !on && !!session?.engine.releasePassSlot(family, !opened)
    if (on || held || !opened) session?.invalidate()
  }

/** What the life of a module the renderer's own frame fills for — the light profiles', the light
 *  patterns', the rect light pictures', the virtual textures' streaming, the baked light's, which draw no row of the pass slots — is told at each turn:
 *  the world's open session follows the word of the module `name` (`Engine.followModule`) — off,
 *  what it holds of the module given back; on, its views drawn again where the module has
 *  something to draw — and is asked an image where the follow says it may change: a stop that held
 *  nothing, a start with nothing to wear, a session told as it `opened` while the module is off
 *  holding nothing ask none. A world being disposed releases nothing here: its session's close
 *  gives it back. */
const followTurned =
  (state: WorldState, runtime: () => WorldParts['runtime'], name: FilledModule) => () =>
    giveBack(state, runtime, (engine) => engine.followModule(name))

/** The lives of the world's slot modules over their gates on its sessions (`createSlotLife`,
 *  `SLOT_MODULES`): those behind a row of the pass slots, each turn told as a slot module's
 *  (`slotTurned`, the instruments' row being the debug views') — off also as a session opens after
 *  the stop (`SlotLife.opened`), the shadows' told to the quality too (`shadowsTurned`) —, and
 *  those the renderer's own frame fills for — the light profiles, the light patterns, the rect light
 *  pictures, the virtual textures' streaming and the baked light —, each turn followed by the open
 *  session (`followTurned`). One for every module of the table, in its order. */
const worldSlotLivesOf = (
  { switches, state }: Pick<WorldParts, 'switches' | 'state'>,
  runtime: () => WorldParts['runtime'],
): Record<SlotModule, SlotLife> => {
  const { held } = switches
  // Filled at once below, every module of the table: the rows, then those the frame fills for.
  const lives = {} as Record<SlotModule, SlotLife>
  for (const name of SLOT_MODULE_NAMES) {
    const module = SLOT_MODULES[name]
    if (!('family' in module)) continue
    const turned = slotTurned(state, runtime, module.family)
    lives[name] = createSlotLife(held[`${name}Gate`], (on, opened) => {
      turned(on, opened)
      if (name === 'shadows') switches.shadowsTurned()
    })
  }
  for (const name of FILLED_MODULE_NAMES)
    lives[name] = createSlotLife(held[`${name}Gate`], followTurned(state, runtime, name))
  return lives
}

/** The world's listener (`world.listener`) on its scene, camera, frames and clock, its
 *  line-of-sight queries asking its physics and its session once they exist; made idle — nothing
 *  of the sound runs before a sound plays —, ahead of the world's modules, whose audio module starts
 *  and stops its life from their first start. A headless world's plays nothing. */
const worldListenerOf = (
  { scene, frames, state, headless, physics }: ListenerParts,
  runtime: () => WorldParts['runtime'],
) =>
  new WorldListener({
    scene,
    camera: () => state.camera,
    frames,
    clock: frames.worldClock,
    physics: () => physics().session(),
    engine: () => runtime().explorer?.engine,
    silent: !!headless,
  })

/** What the world's listener is made of: its parts made before it, and its physics, made after. */
type ListenerParts = Pick<WorldParts, 'scene' | 'frames' | 'state' | 'headless'> & {
  physics: () => WorldParts['physics']
}

/** The world's particles (`worldParticlesOf`), its listener (`worldListenerOf`) and its modules,
 *  made with their lives — its benchmark's, made with its device (`worldDrawing`), its guides'
 *  (`worldGuidesOf`), its deformation's (`worldDeformationOf`), those over a gate on its sessions
 *  (`worldSlotLivesOf`), its foliage's (`createFoliageLife`) and its partition's over the feed its
 *  sessions read (`createPartitionLife`, `partition`) among them —: a drawn module started, updated
 *  or stopped writes the lights again (`displayChanged`), a backdrop's picture written asks a frame
 *  (`pictured`). */
function modulesWithLives(
  parts: Pick<WorldParts, 'canvas' | 'switches'> &
    ListenerParts & { benchmark: ReturnType<typeof worldDrawing>['benchmark'] },
  runtime: () => WorldParts['runtime'],
  pictured: () => void,
) {
  const particles = worldParticlesOf(parts, runtime)
  const listener = worldListenerOf(parts, runtime)
  // What its vehicles are voiced in, found by its scene, which the vehicle sounds module turns.
  const vehicleSounds = createWorldVehicleSounds()
  // What its sessions read of its streaming sources, filled by `world.partition()`, and of its
  // partition module's word on the HLOD actors, which its life writes.
  const partition: PartitionFeed = { revision: 0 }
  const modules = createWorldModules({
    canvas: parts.canvas,
    changed: () => runtime().displayChanged(),
    pictured,
    // Started again, it asks a frame as a picture written does: the world's own ask. Held by its
    // scene, where the physics' ragdolls read it.
    animation: createWorldAnimation(pictured, parts.scene),
    lives: {
      particles: particles.life,
      audio: listener._life,
      vehicleSounds: createVehicleSoundsLife(vehicleSounds),
      effects: worldEffectsOf(parts, runtime),
      benchmark: parts.benchmark?.life,
      guides: worldGuidesOf(parts, runtime),
      deformation: worldDeformationOf(parts, runtime),
      ...worldSlotLivesOf(parts, runtime),
      // The copies that scale with the density written again at each turn, the surfaces its
      // models hold let go at its stop.
      foliage: createFoliageLife(
        parts.switches.settings,
        () => runtime().models,
        () => parts.state.disposed,
        () => modules.page.state('foliage').by,
      ),
      // The page's partition let go at its stop, the HLOD actors turned through the world's feed.
      worldGrid: createPartitionLife(
        partition,
        () => runtime().invalidate(),
        () => parts.state.disposed,
      ),
    },
  })
  return { particles, listener, modules, partition, vehicleSounds }
}

/** The parts of one world: its canvas, frames, pools, device (the page's, else the engine's one
 *  device of every world, `worldDevice`), scene, session runtime, physics and controls, built
 *  around one state. A `headless` world (`headless()`) holds no device and asks none, runs no
 *  benchmark, opens no session, starts no physics session and plays no sound: it holds what its
 *  page writes, and its page ticks it (`render`). This engine's render scene is a session on a WebGPU device, so a
 *  world with none opens none. A world an option refuses once its device was asked — a physics
 *  option, a setting — gives back what it took meanwhile: its share of the device, its timers, its
 *  hearing of the families' refusals, its loading and the indicator it would show, the canvas it
 *  made. One that `prepares` is a preparation's (`worldDrawing`). */
export function worldParts(
  target: WorldTarget,
  options: WorldOptions,
  headless?: HeadlessParts,
  prepares = false,
): WorldParts {
  const { canvas, release: releaseCanvas } = resolveWorldTarget(target)
  const taken: { dispose(): void }[] = [{ dispose: releaseCanvas }]
  try {
    return builtParts({ canvas, releaseCanvas }, options, headless, taken, prepares)
  } catch (error) {
    for (const part of taken.reverse()) part.dispose()
    throw error
  }
}

/** The world's settings followed: the path tracer's and the sampled lighting's, the page's words on
 *  their modules — each life asks the runtime an image —, then its marks and its vehicles' sounds. */
function followSettings({
  switches,
  modules,
  scene,
  frames,
  vehicleSounds,
}: Pick<WorldParts, 'switches' | 'modules' | 'scene' | 'frames'> & {
  vehicleSounds: ReturnType<typeof modulesWithLives>['vehicleSounds']
}) {
  followSettingWord(switches.settings, modules.page, 'pathTracing')
  followSettingWord(switches.settings, modules.page, 'sampledLights')
  followWorldMarks(switches.held.marksGate, scene, switches.settings, frames.clock)
  followWorldVehicleSounds(vehicleSounds, scene, switches.settings, frames.clock)
}

/** A world's switches: its `'auto'` quality measured by `benchmark`, a headless world's by none,
 *  and its loading told of each change of `drawing`. */
function switchesOf(
  options: WorldOptions,
  { frames, loading }: Pick<WorldParts, 'frames' | 'loading'>,
  runtime: () => WorldParts['runtime'],
  benchmark: ReturnType<typeof worldDrawing>['benchmark'],
): WorldSwitches {
  return worldSwitches(options, runtime, frames, benchmark?.quality, loading.drawingChanged)
}

/** The world's `modules` told of its `physics`, its `controls` and its `runtime`: the blades'
 *  pushers and the objects that clear them, the avatar the controls hold. */
function bindModules(
  modules: WorldParts['modules'],
  physics: WorldParts['physics'],
  controls: WorldParts['controls'],
  runtime: WorldParts['runtime'],
) {
  // The blades' pushers beside the page's: the physics' bodies, or the character in hand.
  modules.terrains.blades.pushers = grassPushersOf(physics, () => controlsInHand(controls))
  // The models and the meshes that clear the blades under them: the scene's at each image of the
  // world, its sets themselves — no list made an image.
  modules.terrains.blades.models = () => runtime.models
  modules.terrains.blades.meshes = () => runtime.meshes
  modules.bindAvatar(controlsAvatarSwitch(controls))
}

/** The ranges the world reads, kept across visits while its `loadingRangeStore` says so. */
function keepRanges(pools: WorldParts['pools'], switches: WorldSwitches) {
  const loadingDisplay = switches.families.loadingDisplay
  pools.pageCache.rangeStore = () =>
    loadingDisplay.get('loadingRangeStore') ? rangeStores.page() : undefined
}

/** The camera's adopter, the world's camera adopted and the mixer's view of it: a camera outside
 *  the scene redraws when it moves. */
function viewedCamera(
  scene: Scene,
  canvas: HTMLCanvasElement,
  state: WorldParts['state'],
  invalidate: () => void,
) {
  const adopt = cameraAdopter(invalidate)
  adopt(state.camera)
  worldMixerView(scene, canvas, () => state.camera)
  return adopt
}

/** `worldParts` on its canvas, each part that holds something once made filed in `taken`. */
function builtParts(
  { canvas, releaseCanvas }: Pick<WorldParts, 'canvas' | 'releaseCanvas'>,
  options: WorldOptions,
  headless: HeadlessParts | undefined,
  taken: { dispose(): void }[],
  prepares: boolean,
): WorldParts {
  const invalidate = () => runtime.invalidate()
  // The runtime and the modules as they stand when read: what is made before them reads them late.
  const lateRuntime = () => runtime
  const diagnostic = diagnosticOf(options, invalidate, lateRuntime, headless, () => loading)
  taken.push({ dispose: () => diagnostic.close() }) // it hears every family's refusal until closed
  // Steps cause images (`world.diagnostic.why`); the world's time starts at its first step.
  const frames = createWorldFrames(diagnostic.why, options.fixedTimeStep)
  const pools = worldPools(options)
  const state = startingState()
  const drawn = { runtime: lateRuntime, modules: () => modules, loading: () => loading }
  const late = { runtime: lateRuntime, switches: () => switches }
  const { device, benchmark } = worldDrawing(options, headless, state, drawn, prepares)
  taken.push(device)
  const loading = loadingOf({ canvas, frames, device }, late, options, headless)
  taken.push({ dispose: () => loading.close() }) // its indicator, frames' hook, device's hearing
  const loader = worldLoaderOf({ device, options, pools, loading }, lateRuntime, () => switches)
  const scene = new Scene(loader)
  const guides = () => switches.guides
  const views = worldViewsOf(canvas, options, invalidate, guides, () => state.camera)
  const switches: WorldSwitches = switchesOf(options, { frames, loading }, lateRuntime, benchmark)
  taken.push(switches)
  keepRanges(pools, switches)
  const { particles, listener, modules, partition, vehicleSounds } = modulesWithLives(
    { canvas, switches, frames, state, headless, scene, physics: () => physics, benchmark },
    () => runtime,
    invalidate,
  )
  const runtime = worldRuntimeOf({
    ...{ canvas, options, device, scene, state, frames, switches, pools, diagnostic, invalidate },
    ...{ views, modules, partition, noted: loading.noted, loadingNow: loading.read },
    loading: loader.loading,
    flying: loader.flying,
    step: () => ahead(controls),
    avatars: () => loop,
    headless,
  })
  taken.push(runtime)
  const simulated = { runtime, scene, state, modules, headless, canvas, views, switches }
  const physics = worldPhysicsOf(simulated, options)
  followSettings({ switches, modules, scene, frames, vehicleSounds })
  const adopt = viewedCamera(scene, canvas, state, invalidate)
  const controls = worldControlsOf(options, state, canvas, invalidate, physics, guides, diagnostic)
  const loop = controlsLoop(controls)
  bindModules(modules, physics, controls, runtime)
  const ahead = (by: typeof controls | null) =>
    (state.animating = frames.step(by && loop, scene, physics, modules.animation))
  const live = liveOf(state, runtime)
  return {
    ...{ canvas, releaseCanvas, frames, pools, state, device, scene, invalidate, diagnostic },
    ...{ views, switches, modules, runtime, physics, adopt, controls, ahead, live, headless },
    ...{ partition, particles, listener, loading, loader, leases: sessionLeases() },
  }
}
/** What `worldParts` builds, each part by the type of what builds it. */
export interface WorldParts {
  canvas: HTMLCanvasElement
  releaseCanvas(): void
  frames: ReturnType<typeof createWorldFrames>
  pools: ReturnType<typeof worldPools>
  state: WorldState
  device: WorldDevice
  scene: Scene
  invalidate(): void
  diagnostic: ReturnType<typeof worldDiagnostic>
  views: ReturnType<typeof createWorldViews>
  switches: WorldSwitches
  modules: ReturnType<typeof createWorldModules>
  runtime: ReturnType<typeof worldRuntimeOf>
  physics: ReturnType<typeof createWorldPhysics>
  adopt: ReturnType<typeof cameraAdopter>
  controls: ReturnType<typeof worldControlsHandle>
  ahead(by: ReturnType<typeof worldControlsHandle> | null): boolean
  live(): ReturnType<typeof worldRuntimeOf>['explorer']
  /** What the world is made with in place of what draws, sounds and simulates, a headless one's. */
  headless: HeadlessParts | undefined
  /** What its sessions read of its streaming sources (`world.partition()`). */
  partition: PartitionFeed
  /** Its particle emitters and their life (`createParticleSet`). */
  particles: ReturnType<typeof createParticleSet>
  /** Its ears (`world.listener`), whose life the audio module starts and stops. */
  listener: WorldListener
  /** What reads the models its scene loads (`worldModelLoader`): the folders of the models
   *  compiled in the page it holds are let go with the world. */
  loader: ReturnType<typeof worldLoaderOf>
  /** What a person in front of it waits for (`world.loading`, `loading/state.ts`). */
  loading: WorldLoadingState
  /** The operations in flight that draw through its session over many frames, which keep it a
   *  while its page is hidden (`pageLeave.ts`, `leasedSessions`). */
  leases: SessionLeases
}
