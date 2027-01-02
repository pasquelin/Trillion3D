import type { JobProgress } from '../../../../sdk-core/src/runtime/jobs/jobs.ts'
import { worldSceneMethods } from './sceneMethods.ts'
import { awaitViewPages, recaptureWorldCubes } from './session.ts'
import { worldBudget } from './budget.ts'
import { worldTelemetry } from './telemetry.ts'
import { worldMaterialMethods } from './materials/materialMethods.ts'
import type { WorldParts } from './worldParts.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { stampCause } from '../../diagnostic/why/record.ts'
import { pageHidden, watchPageLeave } from './pageLeave.ts'
import type { WorldListener } from '../../modules/audio/engine.ts'
import { playSoundsThrough } from '../../../../sdk-core/src/modules/audio/engine.ts'
import { trackPointerPivot } from './controls/pointerPivot.ts'
import { worldGrid } from '../../api/partitionFamily.ts'
import { clearMarks } from '../../../../sdk-core/src/modules/marks/ring/engine.ts'

/** The world's listener (`world.listener`, made with its parts), filed under its scene's link, the
 *  runtime's: the sounds and audio volumes entering the scene ask it (`playSoundsThrough`). */
function worldListener({ scene, listener }: WorldParts) {
  // The runtime linked the scene before the world's methods are made (`worldParts`).
  playSoundsThrough(scene._link!, listener._player)
  return listener
}

/** The world's clock (`world.clock`), each change of it heard by its own parts: the physics stands
 *  with its pause, the sounds with the listener's (`WorldHearing`), and the next frame is asked,
 *  which draws the world at its time. */
function worldClock({ frames, physics, diagnostic, invalidate }: WorldParts) {
  const clock = frames.worldClock
  clock.onChange(() => {
    physics.hold(clock.paused)
    stampCause(diagnostic.why, CAUSE.invalidate)
    invalidate()
  })
  return clock
}

/** What the page does to the world's tyre marks (`world.marks` holds their settings). */
const worldMarks = ({ switches, invalidate }: WorldParts) => ({
  /** Lets go of every tyre mark the world's vehicles laid: the ground bare from the next frame,
   *  each wheel that marks beginning a new strip. */
  clearMarks() {
    clearMarks(switches.held.marksGate)
    invalidate()
  },
})

/** The world's parts and methods: physics, budget, diagnostic, guides, materials, nodes, frames,
 *  pages, and its disposal. */
export function worldMethods(parts: WorldParts) {
  const { canvas, frames, pools, state, invalidate, diagnostic, switches } = parts
  const { runtime, physics, live } = parts,
    { mainRect } = parts.views
  const nodes = worldSceneMethods(
    () => state.camera,
    canvas,
    physics.queried,
    runtime,
    mainRect,
    switches.guides,
    parts.modules.page,
    () => parts.modules.runs('foliage'),
  )
  // The orbit's pivot at a press, under the pointer, from the rays cast while it hovered
  // (`pointerPivot.ts`).
  const stopPivot = trackPointerPivot(canvas, parts.controls, (at) => nodes.raycast(at))
  const listener = worldListener(parts)
  const dispose = worldDisposal(parts, listener, stopPivot)
  return {
    /** Bodies, gravity and time of the physics (Jolt, in a worker). */ physics: physics.handle,
    /** The world's memory pools, read and set in bytes, and the physics envelopes. */
    budget: worldBudget(pools, runtime, frames, physics.budget),
    diagnostic: diagnostic.handle,
    /** Particle emitters spawning and stepping with the world's frames (`ParticleHandle`). What
     *  the page does to an effect asks a frame as `world.invalidate` does: a world that holds
     *  nothing else opens its session for it, and draws the particles alone. The particles module
     *  switched off (`world.modules.set('particles', false)`), an emitter is held declared and asks
     *  nothing. */
    particles: parts.particles.handle,
    /** Lines, points and helpers drawn over the image (`Guides`). */ guides: switches.guides,
    /** The world's ears and its sounds' clock and mix (`WorldListener`). */ listener,
    /** The world's partition (`WorldGrid`): streaming sources beside the camera, each grid's
     *  loading range, each cell's events, the streaming's completion; the same at every call, its
     *  code fetched by the first. Refused (`MODULE_OFF`) while the world grid module is off,
     *  before its code is fetched and as it arrives. @example const partition = await world.partition() */
    partition: () => worldGrid(parts),
    /** The world's simple lights, handed whole (`simpleLightsWriter`). */
    setSimpleLights: switches.setSimpleLights,
    /** The world's clock: its time, its pause and its dilation, which every clocked part
     *  of it steps by (`WorldClock`). */
    clock: worldClock(parts),
    ...worldMarks(parts),
    ...worldMaterialMethods(live, invalidate, parts.headless),
    /** The object a canvas point or a world ray meets, and a node reached by its name
     *  (`worldSceneMethods`): the world's methods over the nodes of its scene. */
    ...nodes,
    ...worldLoop(parts),
    ...worldTelemetry(live, () => state.disposed),
    ...worldWaits(parts),
    /** Stops the world and gives back all it took: GPU memory, loop, controls. */ dispose,
  }
}

/** What a page waits for of its world's image: the pages its view reads, and its cube captures made again. */
function worldWaits({ runtime, live, invalidate }: WorldParts) {
  return {
    /** Resolves once the world has drawn what it will draw: its session open on what its scene
     *  holds — one opened if need be, an empty scene's included —, every change and model load
     *  asked so far in it, the pages the current view reads resident, each mesh given new triangles
     *  or another material drawn from them (`awaitViewPages`).
     *  @param options - `onProgress` hears `pages`, `completed` of `total`, as they land. */
    awaitPages: (options?: { onProgress?: (event: JobProgress) => void }) =>
      awaitViewPages(runtime, live, options?.onProgress),
    /** Captures again every cube capture of the scene (`object.cubeCapture`), once: after a change
     *  the engine does not follow by itself, or to be sure of the image. A planar reflection is
     *  drawn at each image and asks none.
     *  @returns Kept once an image was drawn with every new cube, or once none will be made: the last
     *  capture removed, their code's load refused, the world disposed; with nothing to capture — no
     *  capture placed, the captures or their module off —, at once. A page hidden draws nothing: it
     *  waits until the page is shown. A world its page leads (`interactive: false`) draws its images
     *  itself meanwhile: no `render()` is owed.
     *  @example await world.recaptureCubeCaptures() */
    recaptureCubeCaptures: () => recaptureWorldCubes(runtime, live, invalidate),
  }
}

/** The world's frames as its page asks them: its hooks, a frame asked of its loop or drawn at once,
 *  and its canvas's size. A headless world (`worldParts`) has no loop: its `render()` is its tick, its controller
 *  stepped as a loop steps it — never where its page leads it (`HeadlessParts.steps`) —, then its
 *  clips and hooks, drawing nothing. */
function worldLoop(parts: WorldParts) {
  const { canvas, frames, invalidate, diagnostic, runtime, ahead, live } = parts
  return {
    /** Runs a function after every drawn frame, with its time and metrics — the world's own,
     *  rewritten in place each frame: copy what is kept (`FrameMetrics`); returns its remover. None
     *  runs while the world does not draw (`world.drawing`): the first after is handed the seconds
     *  lived since the last. */
    onFrame: frames.add,
    /** Runs a function ahead of every frame, with `{ delta, time }`; returns its remover. A frame
     * the world lives without drawing (`world.drawing`) runs them too: the world still ticks.
     * A frame runs: the camera's controller (unless `controls.autoUpdate` is false or the host
     * leads, `render()`), the clips, the physics, these hooks in their order, the draw, then the
     * `onFrame` hooks. What a hook places — a body on the camera, a cockpit — is drawn in this
     * very frame, never one late. A hook calling `invalidate()` keeps frames coming. */
    beforeFrame: frames.before,
    /** Asks the world's own loop for a new frame after a change it could not see; a world its
     *  page leads draws at its next `render()`. A world that draws nothing yet opens its session on
     *  what its scene holds, nothing included: its background and sky are drawn. A cause of the
     *  next image (`world.diagnostic.why`). */
    invalidate: () => (stampCause(diagnostic.why, CAUSE.invalidate), runtime.ask()),
    /** Draws one frame, whoever leads the loop: clips and physics step with it. One the world
     *  cannot draw yet — its session opening, a part of the engine on its way — is drawn once it
     *  can, once however many were asked meanwhile; a world that draws nothing yet opens its
     *  session for it, on what its scene holds, nothing included. A headless world's frame is
     *  lived at once and draws nothing; its controller steps with it, unless its page leads it. */
    render() {
      live()
      runtime.render(() => ahead(parts.headless?.steps ? parts.controls : null))
    },
    /** Tells the world the canvas changed size; unset, it reads the canvas's own size.
     *  @param width - New width, CSS pixels. @param height - New height, CSS pixels. */
    resize(width = canvas.clientWidth, height = canvas.clientHeight) {
      live()?.resize(Math.floor(width), Math.floor(height))
      invalidate()
    },
  }
}

/** The world's disposal, which stops the watch of its page (`pageLeave.ts`): hidden a while with
 *  nobody waiting on it (`loading`) and no operation in flight holding it (`leases`, at most
 *  `HIDDEN_LEASE_MS`), the world closes its session — its GPU memory given back — and
 *  opens it again once the page is shown (`openSession`); unloaded, the world is disposed. */
function worldDisposal(parts: WorldParts, listener: WorldListener, stopPivot: () => void) {
  const { frames, pools, state, diagnostic, runtime, physics, controls } = parts
  function dispose() {
    if (state.disposed) return
    state.disposed = true
    stopLeave()
    listener._dispose()
    stopPivot()
    for (const part of [parts.views, controls, physics, runtime, parts.switches, parts.loader])
      part.dispose()
    pools.pageCache.clear()
    diagnostic.close()
    parts.loading.close()
    frames.clear()
    parts.device.dispose()
    parts.releaseCanvas()
  }
  const release = () => {
    if (state.disposed || !pageHidden()) return
    if (runtime.explorer) return runtime.renew('hidden')
    // An opening that passed the page's gate before it was hidden is closed once it opened; one
    // that waits on the gate opens once the page is shown, and is kept.
    if (runtime.holdsSession) void runtime.settled().then(release)
  }
  const stopLeave = watchPageLeave({
    release,
    dispose,
    loading: parts.loading,
    leases: parts.leases,
  })
  return dispose
}
