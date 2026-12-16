import { drawnZoom, perspectiveSlope } from '../../../../math/src/projection/camera.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import type { World } from '../../session/world/world.ts'
import {
  drawnFromIn,
  lastFrameOf,
  mainRectIn,
  viewSightsIn,
  worldPartsOf,
} from '../../session/world/session.ts'
import { MAIN_THREAD_FRAME_MS } from '../../session/engine/common.ts'
import { createFrameBudget, type FrameClock } from '../../geometry/integration/frameBudget.ts'
import { canvasPixels } from '../../session/world/viewRect.ts'
import type { ViewRect } from '../../session/world/views.ts'
import { lodScale } from './lod.ts'
import { SOURCE_VALUES, terrainFrame, type TerrainSources } from './frame.ts'
import type { SourceRecord } from '../../geometry/partition/sourceFeed.ts'
import { shapePose } from '../../geometry/partition/sourcePose.ts'
import type { StreamingSourceShapeValues } from '../../../../sdk-core/src/contracts/streamingSourceOptions.ts'
import { Terrain, releaseTerrain, stateOf, type TerrainOptions } from './terrain.ts'
import { solidAbandoned } from './ground.ts'
import type { TerrainState, TerrainView } from './state.ts'
import { writeSaved } from './saved.ts'
import { checkSavedWrites } from './shape.ts'
import type { SavedTerrain } from '../../session/saved/format.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'

/**
 * THE TERRAIN FAMILY: the code of `terrain.create`, a chunk of its own that a page drawing no
 * terrain never downloads (`../../session/host/families.ts`).
 */

/** A view a world draws, as a terrain chooses its levels by (`TerrainView`), rewritten in place. */
type HeldView = { eye: Float64Array; scale: number; perspective: boolean }

const drawn: ViewRect = { x: 0, y: 0, width: 0, height: 0 }

/** `view` written from `camera`, drawn over `rect` of `canvas` (the whole of it for none): its eye,
 *  and the scale of an error on its picture at the world's `pixelError` (`lod.ts`), at the zoom the
 *  engine draws it with — its overscan widening it (`drawnZoom`). */
function readView(
  world: World,
  camera: Camera,
  canvas: HTMLCanvasElement,
  rect: ViewRect | undefined,
  view: HeldView,
) {
  // The eye through the camera contract, its rig resolved (`../../camera/world.ts`).
  const e = resolveCameraWorld(camera).matrixWorld.elements
  view.eye[0] = e[12]
  view.eye[1] = e[13]
  view.eye[2] = e[14]
  const height = Math.max(canvasPixels(canvas, rect, drawn).height, 1),
    zoom = drawnZoom(camera)
  view.perspective = camera.projection === 'perspective'
  const slope = view.perspective
    ? perspectiveSlope(camera.fov, zoom)
    : (camera.top - camera.bottom) / (2 * zoom)
  view.scale = lodScale(height, slope, world.pixelError)
}

/** `views` written from every view `world` draws — its main one, then each beside it
 *  (`world.addView`) —, one held view more made only when a view is added. */
function readViews(world: World, views: HeldView[]): readonly TerrainView[] {
  const sights = viewSightsIn(world)
  while (views.length < 1 + sights.length)
    views.push({ eye: new Float64Array(3), scale: 0, perspective: true })
  views.length = 1 + sights.length
  readView(world, world.camera, world.canvas, mainRectIn(world), views[0])
  for (let s = 0; s < sights.length; s++)
    readView(world, sights[s].camera, sights[s].canvas, sights[s].viewport, views[s + 1])
  return views
}

/** Whether a page's source streams a terrain: enabled, and asking the cells activated — a terrain
 *  has no component loaded and not drawn, so one that only loads builds none. */
const streamsTerrain = (record: SourceRecord) =>
  record.enabled && record.targetState === 'activated'

/** `sources` written from `world`'s streaming sources, as its partitioned models stream by them
 *  (`world.partition()`): the views' eyes while the camera is a source (`worldStreamingCameraSource`),
 *  and each shape of each source of the page's that streams a terrain (`streamsTerrain`) — none, its
 *  node — where it stands (`shapePose`, turned by its yaw: a terrain lies on the ground), reaching
 *  its terrain's loading range times its `rangeScale`, or its `radius` (`TerrainSources`); its
 *  sector and grids are a partition's. A world with no parts (a stand-in) streams by its views
 *  alone; the points grow only when more come. */
function readSources(world: World, sources: TerrainSources & { points: Float64Array }) {
  const parts = worldPartsOf(world)
  sources.views = parts?.switches.families.worldStreaming.get('worldStreamingCameraSource') ?? true
  const records = parts?.partition.sources ?? NO_RECORDS
  let count = 0
  for (let k = 0; k < records.length; k++)
    if (streamsTerrain(records[k])) count += records[k].shapes.length || 1
  if (sources.points.length < SOURCE_VALUES * count)
    sources.points = new Float64Array(SOURCE_VALUES * count)
  sources.count = count
  let at = 0
  for (let k = 0; k < records.length; k++) {
    const { object, shapes } = records[k]
    if (!streamsTerrain(records[k])) continue
    for (let s = 0; s < (shapes.length || 1); s++) {
      const shape = shapes[s] as StreamingSourceShapeValues | undefined
      shapePose(object, shape, true, centre, way)
      sources.points.set(centre, at)
      sources.points[at + 3] = !shape ? 1 : shape.useGridRange ? shape.rangeScale : NaN
      sources.points[at + 4] = shape?.radius ?? 0
      at += SOURCE_VALUES
    }
  }
  return sources
}
const NO_RECORDS: readonly SourceRecord[] = []
const centre = new Float64Array(3),
  way = new Float64Array(3)

/** The budget a world's terrains build in (`builds.ts`), and how many of them spend it. */
type TerrainBudget = { clock: FrameClock; terrains: number; stop: () => void }
const clocks = new WeakMap<World, TerrainBudget>()

/**
 * The one budget `world`'s terrains build in, made with its first: the engine's main-thread share
 * of a frame (`MAIN_THREAD_FRAME_MS`), opened before each frame's terrains, stopped between them.
 * Until the world drew its first frame nothing is on screen to keep smooth, and it is the whole
 * frame, as a session's own clock is (`../../geometry/integration/frameBudget.ts`, `widen`).
 */
function terrainBudget(world: World) {
  let held = clocks.get(world)
  if (!held) {
    const clock = createFrameBudget(MAIN_THREAD_FRAME_MS)
    const stop = world.beforeFrame(() => {
      if (lastFrameOf(world)) clock.narrow()
      else clock.widen(Infinity)
      clock.open()
      clock.pause()
    })
    clocks.set(world, (held = { clock, terrains: 0, stop }))
  }
  held.terrains++
  return held
}

/** One terrain of `world` let go: the last one takes its budget with it. */
function dropClock(world: World, held: TerrainBudget) {
  if (--held.terrains > 0) return
  held.stop()
  clocks.delete(world)
}

/** The terrain `state` holds bound to `world`: its levels and its streaming followed at each frame the world
 *  draws — before the frame, its levels from every view it draws, its components streamed by the
 *  world's streaming sources (`readSources`, `frame.ts`), its builds in the world's terrain budget
 *  (`terrainBudget`); still views and sources cost a comparison each. Its components are chosen
 *  again at the next frame; `detach` lets the world go (`releaseTerrain`). */
function bind(world: World, state: TerrainState) {
  const views: HeldView[] = []
  const sources = { views: true, points: new Float64Array(0), count: 0 }
  const held = terrainBudget(world)
  const stop = world.beforeFrame(() => {
    held.clock.resume()
    terrainFrame(state, readViews(world, views), readSources(world, sources), held.clock)
    held.clock.pause()
    // A build left, or a level waiting on its hand-over, asks the frame that goes on with it.
    if (state.pending) world.invalidate()
  })
  state.clock = held.clock
  state.detach = () => {
    stop()
    dropClock(world, held)
  }
  state.pending = true
}

/**
 * A terrain of `options` in `world`, added to its scene: held among the world's terrains, which its
 * module builds and releases (`WorldTerrains`), and bound to the world (`bind`) while the module
 * runs — made while it is off, it stands declared until it starts. Released by the module's stop,
 * every component, mesh, texture, body, frame step and the budget are let go, its samples and what
 * was written into them kept: built again at its start, it loads its components again, levels and
 * collision as they were. A world with no modules (a stand-in) binds it for good.
 * `terrain.dispose()` lets it go, and its world's terrains forget it. Its world disposed, what waits
 * for its collision is refused (`solidAbandoned`); a stop alone keeps it, its start loading it again.
 */
export function createTerrain(world: World, options: TerrainOptions) {
  const terrain = new Terrain(options, (mesh) => drawnFromIn(world, mesh))
  const state = stateOf(terrain)
  const terrains = worldPartsOf(world)?.modules?.terrains
  if (terrains)
    state.forget = terrains.hold({
      build() {
        bind(world, state)
        world.invalidate()
      },
      release: () => releaseTerrain(state),
      end: () => solidAbandoned(state),
    })
  if (!terrains || terrains.on) bind(world, state)
  world.scene.add(terrain)
  world.invalidate()
  return terrain
}

/** The terrain a saved scene holds (`SavedTerrain`), made again in `world` wearing `material`, what
 *  was written into it written again (`../../session/saved/read.ts`): a saved form its terrain
 *  refuses is refused as one read while the terrain module is off is (`checkSavedTerrain`,
 *  `saved/declared.ts`), its shape and range by its constructor, what was written into it after
 *  (`checkSavedWrites`), the terrain let go then. */
export function readTerrain(world: World, saved: SavedTerrain, material: Material) {
  const { components, grain, quad, heights, layers, physicalMaterial, loadingRange } = saved
  // Its shape left to its constructor's checks: each height walked once.
  const terrain = createTerrain(world, {
    ...{ components, grain, quad, heights, layers, physicalMaterial, material },
    // `null`, an old save's infinite range, is no range said.
    loadingRange: loadingRange ?? undefined,
    collision: saved.collision ?? true,
  })
  try {
    checkSavedWrites(saved, terrain.grid, terrain.layers.length)
  } catch (error) {
    terrain.dispose()
    throw error
  }
  writeSaved(stateOf(terrain), saved)
  return terrain
}

/** The state of `land` where it is a terrain, none for anything else (`heldStateOf`): what grows on a
 *  terrain reads through the family (`grass/grassCode.ts`). */
export { heldStateOf } from './terrain.ts'
