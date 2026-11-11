import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import {
  DEFAULT_SHARPNESS,
  DEFAULT_TONE_MAPPING,
  DEFAULT_VIGNETTE,
} from '../../../../sdk-core/src/scene/core/environment.ts'
import { DEFAULT_EXPOSURE } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { cameraAdopter } from './link.ts'
import { resolveWorldTarget, type WorldTarget } from './target.ts'
import { worldDevice, type WorldDevice } from './sharedDevice.ts'
import { createWorldFrames } from './frames/frames.ts'
import { Scene } from './scene.ts'
import { worldModelLoader } from './loader.ts'
import type { WorldOptions } from './options.ts'
import { controlsLoop, worldControlsHandle } from './controls/controlsHandle.ts'
import { worldDiagnostic } from './handles.ts'
import { worldPools } from './budget.ts'
import { createWorldPhysics } from '../../physics/worldPhysics.ts'
import { worldSwitches, type WorldSwitches } from './switches.ts'
import { worldBenchmark as benchmarkOf } from './benchmarkSource.ts'
import { worldMixerView } from './mixerView.ts'
import { createWorldViews } from './views.ts'
import { worldRuntimeOf, type WorldState } from './worldRuntime.ts'
import { createWorldModules } from './worldModules.ts'

/** The state a world starts in: a perspective camera, the display defaults, nothing animating. */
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

/** The world's model loader (`worldModelLoader`), on its device, signal and page cache, a model
 *  loading while its runtime holds a session. */
const worldLoaderOf = (
  device: WorldDevice,
  options: WorldOptions,
  pools: ReturnType<typeof worldPools>,
  runtime: () => ReturnType<typeof worldRuntimeOf>,
  switches: () => WorldSwitches,
) =>
  worldModelLoader(device.ready, options.signal, pools.pageCache, () => runtime().holdsSession, {
    // A model's manifest naming its scene's temporal anti-aliasing level: the `scene` setting, the
    // first such model deciding.
    added: (model) => {
      const level = model.metadata.temporalAntialiasing
      if (level !== undefined) switches().sceneTemporalAntialiasing(level)
    },
    // A manifest read while a session runs: what the model will draw with is asked of it now.
    foreseen: (metadata) => runtime().explorer?.foreseeManifest(metadata),
  })

/** The world's `world.controls` (`worldControlsHandle`) over its camera, its physics' character and
 *  its guides: a pawn's callback that throws is its `diagnostic.error`, never the end of a change. */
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

/** The parts of one world: its canvas, frames, pools, device (the page's, else the engine's one
 *  device of every world, `worldDevice`), scene, session runtime, physics and controls, built
 *  around one state. */
export function worldParts(target: WorldTarget, options: WorldOptions): WorldParts {
  const { canvas, release: releaseCanvas } = resolveWorldTarget(target)
  const invalidate = () => runtime.invalidate()
  const diagnostic = worldDiagnostic(
    () => runtime.explorer,
    options.debug,
    invalidate,
    () => runtime,
  )
  // Steps cause images (`world.diagnostic.why`); the world's time starts with its images' clock.
  const { why, time } = diagnostic,
    frames = createWorldFrames(why, time.clock.startMs, options.fixedTimeStep)
  const pools = worldPools(options)
  const state = startingState()
  const device = worldDevice(options.device, (lostAt) => runtime.renew('device-lost', lostAt))
  const loader = worldLoaderOf(
    device,
    options,
    pools,
    () => runtime,
    () => switches,
  )
  const scene = new Scene(loader)
  const guides = () => switches.guides
  const views = worldViewsOf(canvas, options, invalidate, guides, () => state.camera)
  const switches: WorldSwitches = worldSwitches(options, () => runtime, frames, benchmarkOf(device))
  const modules = createWorldModules({ canvas, changed: () => runtime.displayChanged() })
  const runtime = worldRuntimeOf({
    ...{ canvas, options, device, scene, state, frames, switches, pools, diagnostic, invalidate },
    views,
    modules,
    loading: loader.loading,
    flying: loader.flying,
    step: () => ahead(controls),
    pawns: () => loop,
  })
  const physics = createWorldPhysics(runtime, scene, () => state.camera, options.physics)
  const adopt = cameraAdopter(invalidate) // a camera outside the scene redraws when it moves
  adopt(state.camera)
  worldMixerView(scene, canvas, () => state.camera)
  const controls = worldControlsOf(options, state, canvas, invalidate, physics, guides, diagnostic)
  const loop = controlsLoop(controls)
  const ahead = (by: typeof controls | null) =>
    (state.animating = frames.step(by && loop, scene, physics))
  const live = () => {
    if (state.disposed) throw new Error('World disposed')
    return runtime.explorer
  }
  return {
    ...{ canvas, releaseCanvas, frames, pools, state, device, scene, invalidate, diagnostic },
    ...{ views, switches, modules, runtime, physics, adopt, controls, ahead, live },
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
}
