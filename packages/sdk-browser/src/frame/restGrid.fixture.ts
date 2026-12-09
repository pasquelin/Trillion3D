// THE REST GRID'S SESSION: the engine's own frame entry on the kit's fake device, driven as a page's
// world drives it at each tick of its loop — the main view's image (`webgpuPagesEngine`'s `render`:
// the views it draws aside, then `renderWebgpuPages`), then every page view due (its handle's
// `render`, as `world.addView`'s `drawDue` does), then the device's answers land, no flush. The
// grid writes through the session's own APIs (`restGridSession.fixture.ts`). The session's
// context is tracked as a session's is (`trackSettings`, every family's settings resolved at the
// opening, `resolvedFamilies`), and every image is recorded with its view, its verdict and the
// causes it names by the world's own record (`world.diagnostic.why`). A tick lives one fixed step of
// the real clock, and of the world's while it runs: a world on a fixed time step (`worldImageClock`).
import type { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { trackSettings } from '../../../sdk-core/src/contracts/settingRules.ts'
import { createSceneLightStore } from '../../../sdk-core/src/scene/light/store.ts'
import type { SceneLight } from '../../../sdk-core/src/scene/light/contracts.ts'
import { createSceneCubeCaptureStore } from '../../../sdk-core/src/scene/cubeCapture/store.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
// The device first: the kit's device loads the SDK module before any engine module.
import { forgetLogs, gridDevice, type GridDevice } from './restGridPool.fixture.ts'
import { camera } from './backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime } from './backend/runtime.ts'
import { webgpuPagesEngine } from './backend/pages.ts'
import type { WebgpuView } from './backend/state/view.ts'
import type { PresentRect } from '../gpu/core/presentAt.ts'
import { resolvedFamilies } from '../session/engine/familySettings.ts'
import type { EngineContext, EngineView } from '../session/engine/types.ts'
import { sessionApis } from './restGridSession.fixture.ts'
import type { EngineDiagnostic } from '../diagnostic/events/types.ts'
import { canvasOf } from '../session/world/engineWorldCore.fixture.ts'
import { createTextureCaches } from '../materials/texture/textureCaches.ts'
import { createPageCache } from '../geometry/streaming/pageCache.ts'
import { createWhyRecord } from '../diagnostic/why/record.ts'
import { openWhy } from '../diagnostic/why/window.ts'
import type { GridScene } from './restGridScenes.fixture.ts'

/** The ticks a second of the real clock holds: a 60 Hz display's frames. */
export const TICK_RATE = 60
/** The seconds a tick lives. */
const STEP_S = 1 / TICK_RATE
/** The ticks every grid of the process has drawn (`tick`): what a file spent, counted. */
export const ticked = { count: 0 }
/** The turns of the event loop a tick leaves the device's answers after its images: what a display
 *  frame's gap holds. A turn is the loop's own (`setImmediate`): the kit's device answers by
 *  promises, which land within it, and a timer's turn would wait a millisecond more each time — a
 *  third of a grid's run spent idle. */
const ANSWER_TURNS = 3
/** The main view's size, and a page view's rectangle of the main canvas: another size. */
const MAIN_SIZE: [number, number] = [32, 32]
const SIDE_RECT: PresentRect = { x: 4, y: 4, width: 16, height: 8 }

/** A page view of the grid (`world.addView`): the session's handle the world draws, resizes and
 *  releases it by (`Engine.addView`), the engine's record of it (read for its history and its
 *  hold), its camera, and whether the world draws it at each tick — a view the world leaves
 *  undrawn is parked by its frame cap. */
export interface GridSide {
  handle: EngineView
  view: WebgpuView
  camera: Camera
  drawn: boolean
}

/** How a grid opens: its lights, the settings it opens with beside every family's default, its
 *  main view's temporal antialiasing (the world's option, on unless `temporal` is false), and its
 *  device (`gridDevice`): a session's already open on it (a second world on the device), or one
 *  whose pool answers other asks; a device of its own otherwise. */
export interface GridOptions {
  lights?: readonly SceneLight[]
  settings?: Record<string, unknown>
  temporal?: boolean
  device?: GridDevice
}

/** The main camera: the scene's front view, every member in it. */
const mainCamera = () => camera()

/** A page view's camera: beside the main one, the same scene in view. */
function sideCamera() {
  const side = camera()
  side.position.x += 0.5
  side.updateMatrixWorld()
  return side
}

/** A session of `scene` opened on the fake device, prepared, no image drawn yet; its world's clock
 *  standing at 0 until a test runs it (`clock.runs`). The world's time and the real seconds lived
 *  are each in its slot, as a world's frames write them at each step (`EngineContext.worldClock`,
 *  `realClock`). */
export async function openGrid(scene: GridScene, options: GridOptions = {}) {
  installGpuGlobals()
  const device = options.device ?? gridDevice(scene),
    { gpu } = device
  const lights = createSceneLightStore()
  for (const light of options.lights ?? []) lights.add(light)
  const clock = { world: new Float64Array(1), real: new Float64Array(1), runs: false }
  const record = createWhyRecord()
  // What the engine says while it opens (no trace: `summary`), named if the opening fails; then dropped.
  const said: EngineDiagnostic[] = []
  const context = trackSettings({
    ...resolvedFamilies(options.settings ?? {}),
    textureCaches: createTextureCaches(createPageCache()),
    ...{ source: scene.source, metadata: scene.metadata, indices: scene.indices },
    ...{ draws: scene.draws, gpuDevice: gpu.device, maxResidentPages: 16 },
    ...{ viewport: [...MAIN_SIZE] as [number, number], renderScale: 1 },
    ...(options.temporal === false && { temporalAntialiasing: false }),
    sceneLights: lights,
    sceneCubeCapture: createSceneCubeCaptureStore(),
    ...{ why: record, worldImageClock: true, diagnosticDetail: 'summary' as const },
    onDiagnostic: (event: EngineDiagnostic) => void (said.length < 64 && said.push(event)),
    worldClock: clock.world,
    realClock: clock.real,
  }) as EngineContext
  const rt = createWebgpuPagesRuntime(context)
  const engine = webgpuPagesEngine(context, rt)
  const sides: GridSide[] = [],
    eye = mainCamera()
  // The pool's status answered for this world from its first frame (`gridDevice`).
  device.watch({ rt, sides })
  await prepared(engine, said)
  said.length = 0
  return {
    scene,
    device,
    gpu,
    clock,
    context,
    rt,
    engine,
    /** What the grid writes through: the session's own writers, as a page's world calls them. */
    session: sessionApis(engine, context, eye, canvasOf(gpu.device)),
    why: openWhy(record),
    sides,
    camera: eye,
    /** The other worlds of the page each tick draws after this one's (`drawBeside`). */
    beside: [] as { draw(): void }[],
    /** Why no row plays on this session any more, its row named — one that allocated without end
     *  (`observe`) —: a file that can opens a fresh one. */
    stopped: undefined as string | undefined,
    /** Why a row that asks the world at rest before its write is not played on this session — the
     *  world did not rest before the row named (`gridRow`) —: a write that follows it all the same
     *  (`before` false), a family written back, or a fresh session clears it. */
    unrested: undefined as string | undefined,
  }
}

/** `engine` prepared; a preparation that fails is thrown with the failures the engine said while
 *  it prepared (`said`, its `…-failed` diagnostics), the one place a refused build is named. */
async function prepared(engine: { prepare(): Promise<void> }, said: readonly EngineDiagnostic[]) {
  try {
    await engine.prepare()
  } catch (error) {
    const failures = said
      .filter(({ phase }) => phase.endsWith('-failed') || phase.endsWith('-error'))
      .map(({ phase, context }) => `${phase} ${JSON.stringify(context)}`)
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`the session did not open: ${message} [${failures.join('; ')}]`, {
      cause: error,
    })
  }
}

/** An open grid (`openGrid`). */
export type Grid = Awaited<ReturnType<typeof openGrid>>

/** The grid of `scene` opened with `options` (`openGrid`), `play` given it, its session disposed
 *  after, whether `play` passed or threw. */
export async function onGrid(
  scene: GridScene,
  options: GridOptions,
  play: (grid: Grid) => Promise<void>,
) {
  const grid = await openGrid(scene, options)
  try {
    await play(grid)
  } finally {
    await grid.engine.dispose()
  }
}

/** A page view added to `grid` (`world.addView`) looking through `eye`: over `rect` of the main
 *  canvas, or on a canvas of its own (64 × 64) with `canvas`; drawn at each tick unless `drawn` is
 *  false; its temporal antialiasing the default level unless `temporal` says otherwise. */
export async function addSide(
  grid: Grid,
  {
    rect = SIDE_RECT,
    canvas = false,
    drawn = true,
    eye = sideCamera(),
    temporal = undefined as boolean | undefined,
  } = {},
) {
  const where = canvas ? { canvas: canvasOf(grid.gpu.device) } : { rect }
  const handle = await grid.engine.addView({
    ...where,
    renderScale: 1,
    temporalAntialiasing: temporal,
  })
  // The record the handle drew from: the persistent view it made last.
  const view = grid.rt.views.persistent.at(-1)!
  const side: GridSide = { handle, view, camera: eye, drawn }
  grid.sides.push(side)
  return side
}

/** `side` taken out of `grid` (`WorldView.dispose`: its handle released). */
export async function removeSide(grid: Grid, side: GridSide) {
  grid.sides.splice(grid.sides.indexOf(side), 1)
  await side.handle.release()
}

/** The key a view's images are recorded under: its role and its index (`WhyImage`). */
export const MAIN_KEY = 'main:0'
export const sideKey = (index: number) => `pageView:${index}`

/** One tick of the world, as a session's frame draws it (`createDrawFrame`,
 *  `../schedule/draw.ts`): its clocks step, the main view's image, each page view due drawn at its
 *  index, the CPU frame closed; then the device's answers land, as between two display frames. No
 *  flush: that is the wait for pages (`awaitPages`), which draws the pose again inside it
 *  (`../render/flush.ts`), never a step of a world's loop. The device's logs are emptied after it
 *  (`forgetLogs`). Returns the images it recorded, every view's. */
export async function tick(grid: Grid) {
  ticked.count++
  drawFrame(grid)
  for (const other of grid.beside) other.draw()
  for (let turn = 0; turn < ANSWER_TURNS; turn++) await new Promise((next) => setImmediate(next))
  forgetLogs(grid.device.gpu)
  return grid.why.read()?.images ?? []
}

/** The images of one tick of `grid`, its answers not waited for. */
function drawFrame(grid: Grid) {
  const { clock } = grid
  clock.real[0] += STEP_S
  if (clock.runs) clock.world[0] += STEP_S
  grid.engine.render(grid.camera)
  grid.sides.forEach((side, index) => {
    if (side.drawn) side.handle.render(side.camera, index)
  })
  grid.engine.cpuFrameEnd()
}

/** `other`, a second world of the page, drawn in each tick of `grid` after its own images, as a
 *  page draws its worlds in one display frame; what it records is its own. */
export function drawBeside(grid: Grid, other: Grid) {
  grid.beside.push({
    draw() {
      drawFrame(other)
      other.why.read()
    },
  })
}

/** The image each view of `grid` last changed at, by key, numbered among the view's own images
 *  (`run.viewImages`, as the record numbers them, `WhyImage.viewImage`): the engine's own record of
 *  it (`changedAt`, `../render/noiseFrame.ts`), from which its temporal history forgets the view
 *  before and its noise cycles to the final image. -Infinity for a view that never changed. */
export function lastChanges(grid: Grid) {
  const { rt } = grid
  const changed: Record<string, number> = { [MAIN_KEY]: rt.run.gate.hold.noise.changedAt }
  grid.sides.forEach((side, index) => {
    changed[sideKey(index)] = side.view.hold?.hold.noise.changedAt ?? -Infinity
  })
  return changed
}
