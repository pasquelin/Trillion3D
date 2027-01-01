import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { gpuOf } from '../../api/capability/capabilities.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { Outline } from '../../../../sdk-core/src/world/effect/outline.ts'
import type { ToneMapping } from '../../../../sdk-core/src/world/constants/index.ts'
import type { SceneExposure } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { WorldDevice } from './sharedDevice.ts'
import type { createWorldFrames } from './frames/frames.ts'
import { createWorldRuntime } from './runtime.ts'
import type { Scene } from './scene.ts'
import type { WorldModules } from './worldModules.ts'
import type { HeadlessParts } from './worldParts.ts'
import { sessionOptions, type WorldOptions } from './options.ts'
import type { worldDiagnostic } from './handles.ts'
import { sessionPools, type worldPools } from './budget.ts'
import type { worldSwitches } from './switches.ts'
import type { createWorldViews } from './views.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import type { PartitionFeed } from '../../geometry/partition/sourceFeed.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { MeasuredWorld } from '../explorer.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import type { OpeningHeard } from '../openWatch.ts'
import type { WorldLoading } from './loading/state.ts'

/** What a world shows of itself and its page sets: its camera, curve, exposure, sharpening and
 *  vignette, and whether it is gone. */
export type WorldState = {
  camera: Camera
  toneMapping: ToneMapping
  exposure: SceneExposure
  sharpness: number
  vignette: number
  /** A clip still plays: the frame drawn asks for the next. */
  animating: boolean
  disposed: boolean
}

/** What a world's session runtime is opened with (`worldRuntimeOf`). */
type RuntimeNeeds = {
  canvas: HTMLCanvasElement
  options: WorldOptions
  device: WorldDevice
  scene: Scene
  state: WorldState
  frames: ReturnType<typeof createWorldFrames>
  switches: ReturnType<typeof worldSwitches>
  pools: ReturnType<typeof worldPools>
  diagnostic: ReturnType<typeof worldDiagnostic>
  invalidate: () => void
  views: ReturnType<typeof createWorldViews>
  modules: WorldModules
  /** The loads the first session waits for: its models, not in the scene yet. */
  loading: () => Promise<unknown> | undefined
  /** Every model load in flight, until the scene holds its model. */
  flying: () => Promise<unknown> | undefined
  /** Moves what the frame steps ahead of the draw: controls, clips, physics. */
  step: () => void
  /** The world's controls' loop (`ControlsLoop`): its openings load the avatar family while they
   *  wait for it, never another world's; no frame waits for it. */
  avatars: () => { readonly waiting: boolean }
  /** A headless world's parts: it opens no session (`WorldRuntimeInputs.headless`). */
  headless: HeadlessParts | undefined
  /** What its sessions read of its streaming sources (`world.partition()`). */
  partition: PartitionFeed
  /** Hears each step its sessions' openings note: its loading (`world.loading`). */
  noted: OpeningHeard
  /** Where its loading stands now (`world.loading`). */
  loadingNow: () => WorldLoading
}

/** The objects the world names one by one — an outline's, a camera's hidden or only shown ones —:
 *  each draws itself, merged into no assembly (`assemblies/cells.ts`, `standsApart`). The outlines'
 *  are read again only once the chain changed. */
function namedObjects(effects: EffectChain, cameras: () => readonly Camera[]) {
  let seen = -1,
    outlined: readonly Object3D[] = []
  return () => {
    if (effects.revision !== seen) {
      seen = effects.revision
      outlined = effects.passes.flatMap((pass) => (pass instanceof Outline ? pass.objects : []))
    }
    const named = [...outlined]
    for (const camera of cameras()) {
      appendAll(named, camera.hidden)
      appendAll(named, camera.showOnly ?? [])
    }
    return named
  }
}

/** The objects a world names one by one: its outlines', its main camera's and its views'. */
const worldNamed = ({ switches, state, views }: RuntimeNeeds) =>
  namedObjects(switches.held.effects, () => [
    state.camera,
    ...views.list.map((view) => view.camera),
  ])

/** `device` once one is granted: a loss asks another (`pending`), waited for in turn. A grant
 *  that settled with none — the world gave its device back meanwhile — fails the opening by name:
 *  a session handed none would ask a device of its own, in the page's place or beside the
 *  engine's (`probeExplorerCapabilities`). */
async function grantedDevice(device: WorldDevice) {
  for (let asked = device.pending; !device.gpuDevice; asked = device.pending) {
    await asked
    if (!device.gpuDevice && device.pending === asked)
      throw new EngineError('WEBGPU_LOST', 'The world gave its device back while it opened')
  }
}

/** The device granted, and the models asked for meanwhile in the scene (`loader.ts`); the device
 *  waited for again last, so one lost during the other waits is granted anew before it is read
 *  (`grantedDevice`). */
async function worldReady({ device, switches, loading }: RuntimeNeeds) {
  await device.pending
  // The first session opens once the levels of its first image are written — an `auto` world's
  // benchmark measures once its first image is shown, never waited for — and the models are
  // loaded.
  await Promise.all([
    switches.decided(),
    (async () => {
      for (let base = loading(); base; base = loading()) await base
    })(),
  ])
  await grantedDevice(device)
}

/** What the world's display is drawn with now: its exposure, curve, finish, and its sky's fog and
 *  atmosphere. */
const worldDisplay = (state: RuntimeNeeds['state'], modules: RuntimeNeeds['modules']) => ({
  exposure: state.exposure,
  toneMapping: state.toneMapping,
  sharpness: state.sharpness,
  vignette: state.vignette,
  fog: modules.sky.resolved?.fog,
  atmosphere: modules.sky.resolved?.atmosphere,
})

/** Whether the world's controls wait for the avatar family, read by each opening through `avatars`
 *  (`sessionFamilies`), which loads it with its scene — no frame waits for it: they are made after
 *  the world's runtime. */
const waitingOf = (avatars: RuntimeNeeds['avatars']) => ({
  get waiting() {
    return avatars().waiting
  },
})

/** A session the world opened: its device told, the switches changed since it was `given` its
 *  options applied, what it holds of a module off now given back by that module's life
 *  (`WorldModules.opened`), the world's diagnostic mode and views attached to it. */
function openedIn(parts: RuntimeNeeds, explorer: MeasuredWorld, given: MeasuredWorldOptions) {
  parts.device.opened()
  parts.switches.apply(explorer, given)
  parts.modules.opened()
  parts.diagnostic.apply(explorer)
  parts.views.attach(explorer)
}

/** A frame the world's session drew: the views it drew told, the world's hooks run before the
 *  views', and the next asked while a clip plays. */
function frameDrawn(parts: RuntimeNeeds, metrics: FrameMetrics) {
  // The frame's metrics carry the views it drew; their hooks run after the world's.
  parts.views.drawnIn(metrics)
  parts.frames.dispatch(metrics)
  parts.views.dispatch()
  // A clip still playing asks for the next; the last pauses.
  if (parts.state.animating) parts.invalidate()
}

/** The options a session of the world opens with, read at each opening: the world's device and
 *  switches of the moment, its pools, and the hooks that run the world's frame in the session's,
 *  which read the runtime once it exists. */
function worldSessionOptions(
  parts: RuntimeNeeds,
  runtime: () => ReturnType<typeof createWorldRuntime>,
) {
  const { options, device, frames, switches, pools, views, modules } = parts
  return sessionOptions(options, {
    gpuDevice: device.gpuDevice, // the world's device: a session never asks another
    ...switches.held,
    // Every family by rule, the page's settings included: a session reads some once, as it opens.
    ...switches.ruled(),
    ...switches.raster,
    ...switches.streaming,
    ...switches.worldStreaming,
    ...switches.cut,
    ...switches.animation,
    ...switches.shading,
    ...sessionPools(pools),
    avatars: waitingOf(parts.avatars),
    // What its animation module lets its frames wait for, read live.
    animation: modules.animation,
    // The blades its terrains' growing grass holds, read live.
    grassBlades: modules.terrains.blades,
    // The session's own loop runs the world's frame: its prologue and epilogue, as `render`.
    beforeFrame: () => runtime().beforeFrame(parts.step),
    worldClock: frames.clock,
    realClock: frames.real,
    // Why each image was drawn or held: every session the world opens records into it.
    why: parts.diagnostic.why,
    // The frame's time: every session the world opens files into it while it is read.
    time: parts.diagnostic.time,
    drawViews: views.draw,
    partition: parts.partition,
    // What a person waits for as the session opens: the world's loading says it.
    onOpeningStep: parts.noted,
    onFrame: (metrics) => runtime().afterDraw(metrics),
  })
}

/** The session runtime of a world (`runtime.ts`), opened with its options of the moment. */
export function worldRuntimeOf(parts: RuntimeNeeds) {
  const { canvas, options, device, scene, state, frames, switches, pools, diagnostic } = parts
  const { views, modules } = parts
  const runtime = createWorldRuntime({
    canvas,
    ready: () => worldReady(parts),
    offered: () => device.gpuDevice !== undefined || gpuOf({}) !== undefined,
    loading: parts.loading,
    flying: parts.flying,
    scene,
    camera: () => state.camera,
    viewport: views.mainRect,
    placeMain: views.follow,
    drawing: () => switches.held.drawing,
    simpleLights: () => switches.held.simpleLights,
    cachedPages: () => pools.pageCache.pageCount,
    // A bench page's factory (`MeasuredWorldOptions.engine`), passed through `sessionOptions`.
    ownEngine: 'engine' in options,
    options: () => worldSessionOptions(parts, () => runtime),
    opened: (explorer, given) => openedIn(parts, explorer, given),
    frame: (metrics) => frameDrawn(parts, metrics),
    drawn: () => frames.last !== null,
    clock: frames.quietClock,
    named: worldNamed(parts),
    display: () => worldDisplay(state, modules),
    modules,
    diagnostic,
    noted: parts.noted,
    loadingNow: parts.loadingNow,
    headless: parts.headless,
  })
  return runtime
}
