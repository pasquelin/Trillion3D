import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { createTextOverlay, TEXT_LINE } from '../../../diagnostic/see/textOverlay.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createGpuPeriodicReadback } from '../../../gpu/core/periodicReadback.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { DEBUG_COLORS } from '../../../diagnostic/see/debugLines.ts'
import { viewProbeSettingsOf } from '../../bounce/screen/settingsOf.ts'
import {
  INTEGRATE_TILE_ARGS_WORDS,
  INTEGRATE_TILE_COUNTS_AT,
  integrateTileGrid,
} from '../../bounce/screen/viewProbeLayout.ts'
import { directUpdateTiles } from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import { heldTable, tableMoved, type HeldTable } from './heldTable.ts'
import type { GpuLines } from './gpuLines.ts'
import { drawProbeLines, type ProbeLineState } from './probeLines.ts'
import { createMaterialProperties, type MaterialProperties } from './materialProperties.ts'
import { createRadianceProbes, type RadianceProbes } from './radianceProbes.ts'
import { createRadiosityProbes, type RadiosityProbes } from './radiosityProbes.ts'
import { createSceneVisualize, type SceneLabel, type SceneVisualize } from './sceneVisualize.ts'
import { createCursorImprint, type CursorImprint } from './cursorImprint.ts'
import { createHistoryVisualize, type HistoryVisualize } from './historyVisualize.ts'
import { VISUALIZE_HISTORY_MODES } from '../visualizeModes.ts'
import {
  directLightCounts,
  directLightingStatsLines,
  type DirectLightCounts,
} from './directLightingStats.ts'
import {
  PROBE_COUNTER_WORDS,
  TILE_MODE_NAMES,
  probeDebugOf,
  probeDebugShown,
  probeCacheStatsLines,
  viewProbeCounterLines,
  tileStatsLines,
  type ProbeDebug,
} from './probeTables.ts'
import {
  CONTEXT_HEADER_READ_WORDS,
  lightingStatsLines,
  sceneDebugOf,
  sceneDebugShown,
  sceneStatsLines,
  type SceneCounts,
  type SceneDebug,
} from './views.ts'

/**
 * THE SURFACE ATLAS'S DEBUG VIEWS over the display image, drawn after the image is composed (`views.ts` says which): the table of an update of the lighting, read back from the
 * update context's header a few images late, the counts of the scene, and the box of every placement that has mesh imprints. Text and boxes go through the debug views' lines
 * (`../../../diagnostic/see/debugLines.ts`). Nothing, and every resource given back, while none is asked.
 */

/** The text starts a tenth of the display in from its top left corner; the count of the view probes, four fifths of the way along. */
const TABLE_AT = 0.1
const COUNTERS_AT = 0.8

/** The colours of the three modes' names in the legend of the tiles, in the order of `TILE_MODE_NAMES`. */
const TILE_LEGEND_COLORS = [DEBUG_COLORS.green, DEBUG_COLORS.orange, DEBUG_COLORS.cyan] as const

/** The legend's lines, one a mode, and the table of tiles not classified: made once. */
const TILE_LEGEND: readonly (readonly string[])[] = TILE_MODE_NAMES.map((name) => [name])
const NOT_CLASSIFIED: readonly string[] = ['Tiles are not classified']

/** The ops of a scene that counts none, before its first table. */
const NO_OPS: ArrayLike<number> = Object.freeze([0])

interface DebugState extends ProbeLineState {
  readonly text: ReturnType<typeof createTextOverlay>
  readonly header: Uint32Array<ArrayBuffer>
  readonly reader: ReturnType<typeof createGpuPeriodicReadback>
  /** The spheres at the world's probes, made at the first image the view is shown. */
  spheres?: RadianceProbes
  /** The spheres at the radiosity probes of the imprints, made at the first image the view is shown. */
  radiosityProbes?: RadiosityProbes
  /** The scene seen from the camera, made at the first image the view is shown. */
  scene?: SceneVisualize
  /** The material of the pixel under the cursor, made at the first image the view is shown. */
  material?: MaterialProperties
  /** The view probes' history seen over the image, made at the first image the view is shown. */
  history?: HistoryVisualize
  /** The imprint under the cursor, its boxes and preview, made at the first image the view is shown. */
  cursorImprint?: CursorImprint
  /** The view probes' counters, read back like the header while a probe view asks: made at the first image that does. */
  probes?: {
    readonly words: Uint32Array<ArrayBuffer>
    readonly reader: ReturnType<typeof createGpuPeriodicReadback>
  }
  /** The tables, each kept with the numbers it was written from (`heldTable`): written again only
   *  where one moved — the lighting update's, the scene's, the world's probes', the view probes'
   *  count and the tiles' —, and the counts two of them read, rewritten in place. */
  readonly tables: Readonly<
    Record<'lighting' | 'scene' | 'radiance' | 'counters' | 'tiles', HeldTable>
  >
  readonly lightCounts: DirectLightCounts
  readonly sceneCounts: SceneCounts
}
/** The corners of the box being drawn, metres. */
const low = new Float64Array(3)
const high = new Float64Array(3)
const states = new WeakMap<object, DebugState>()

const stateOf = (rt: WebgpuPagesRuntime, device: GPUDevice): DebugState => {
  let state = states.get(rt)
  if (!state) {
    const header = new Uint32Array(CONTEXT_HEADER_READ_WORDS)
    const reader = createGpuPeriodicReadback(
      device,
      { label: 'Trillion3D surface atlas context header', bytes: header.byteLength, eager: true },
      (mapped) => header.set(new Uint32Array(mapped, 0, header.length)),
    )
    state = {
      text: createTextOverlay(device, rt.run.gate),
      header,
      reader,
      tables: {
        lighting: heldTable(),
        scene: heldTable(),
        radiance: heldTable(),
        counters: heldTable(),
        tiles: heldTable(),
      },
      lightCounts: {
        lights: 0,
        batched: 0,
        standalone: 0,
        rect: false,
        lightPatterns: false,
        ies: false,
      },
      sceneCounts: {
        placements: 0,
        meshImprints: 0,
        imprints: 0,
        addOps: NO_OPS,
        removeOps: NO_OPS,
      },
    }
    states.set(rt, state)
  }
  return state
}

/** Gives the passes of a runtime's surface atlas debug views back, each part retired with the
 *  image that may still name it; whether it held them. */
export function disposeSceneDebug(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  if (!state) return false
  const { device } = rt.gpu
  state.text.dispose(device)
  state.reader.dispose()
  state.probes?.reader.dispose()
  state.gpuLines?.dispose()
  state.traces?.dispose(device)
  state.reflection?.dispose(device)
  state.spheres?.dispose(device)
  state.radiosityProbes?.dispose(device)
  state.scene?.dispose(device)
  state.material?.dispose(device)
  state.history?.dispose(device)
  state.cursorImprint?.dispose(device)
  return states.delete(rt)
}

/** Requests mapping of the header, once the frame that copied it is submitted. */
export function sceneDebugSubmitted(rt: object) {
  const state = states.get(rt)
  state?.reader.submitted()
  state?.probes?.reader.submitted()
  state?.reflection?.submitted()
  state?.material?.submitted()
}

/** Writes the lines of a table `across` the display (a fraction of its width) from its tenth down, one under the other, starting at line `firstLine`, and returns the line after the last. */
function writeTable(
  state: DebugState,
  size: readonly [number, number],
  lines: readonly string[],
  firstLine: number,
  color: number = DEBUG_COLORS.white,
  across = TABLE_AT,
) {
  const x = Math.round(size[0] * across),
    top = Math.round(size[1] * TABLE_AT)
  for (let at = 0; at < lines.length; at++)
    state.text.lines.text(lines[at]!, x, top + (firstLine + at) * TEXT_LINE, color)
  return firstLine + lines.length
}

/** Copies the update context's header on the images a sample is due. */
function sampleHeader(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder, state: DebugState) {
  const context = rt.surfaceAtlas?.lighting?.resources?.context
  const { reader } = state
  if (
    context &&
    reader.due(rt.run.frame) &&
    reader.copy(encoder, context, 0, state.header.byteLength)
  )
    reader.sampled(rt.run.frame)
}

/** The readback of the view probes' counters, made at the first image a probe view asks for it. */
function probeReadback(state: DebugState, device: GPUDevice) {
  if (!state.probes) {
    const words = new Uint32Array(PROBE_COUNTER_WORDS)
    const reader = createGpuPeriodicReadback(
      device,
      { label: 'Trillion3D view probe counters', bytes: words.byteLength, eager: true },
      (mapped) => words.set(new Uint32Array(mapped, 0, words.length)),
    )
    state.probes = { words, reader }
  }
  return state.probes
}

/** Copies the view probes' counters on the images a sample is due: the count of adaptive probes, then the integration's tile buffer where the tiles are classified (its counts are in
 *  the words after the arguments of the three modes). */
function sampleProbes(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  probes: NonNullable<DebugState['probes']>,
) {
  const resources = rt.gpu.viewProbes?.resources
  const { reader } = probes
  if (!resources || !reader.due(rt.run.frame)) return
  const classified = resources.tileArgs.size >= INTEGRATE_TILE_ARGS_WORDS * 4
  if (
    reader.copy(encoder, resources.counts, 0, 4) &&
    (!classified || reader.copy(encoder, resources.tileArgs, 0, INTEGRATE_TILE_ARGS_WORDS * 4))
  )
    reader.sampled(rt.run.frame)
}

/** The lines the placements' boxes are written to while they are walked (`boxPlacement`). */
const boxed: { lines: ReturnType<typeof createTextOverlay>['lines'] | undefined } = {
  lines: undefined,
}

/** Writes the box of a placement that has mesh imprints (a walk of the placements, nothing made). */
const boxPlacement = ({
  meshImprints,
  bounds,
}: {
  meshImprints: number
  bounds: ArrayLike<number>
}) => {
  if (meshImprints < 0) return
  for (let k = 0; k < 3; k++) {
    low[k] = bounds[k]! / CM
    high[k] = bounds[3 + k]! / CM
  }
  boxed.lines!.box(low, high, DEBUG_COLORS.white)
}

/** The table of the lighting update `stats` names (1 the direct light's, 2 the indirect's, 3 the
 *  lights and atlas of the direct light's), kept by value (`tableMoved`): the header read back, the
 *  lights counted and the figures of the atlas it is written from. */
function lightingTable(rt: WebgpuPagesRuntime, state: DebugState, stats: number, side: number) {
  const settings = rt.surfaceAtlas!.settings
  const table = state.tables.lighting
  const { next: key } = table
  const { header } = state
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  let n = 0
  key[n++] = stats
  for (let at = 0; at < header.length; at++) key[n++] = header[at]!
  const counts = state.lightCounts
  if (stats === 3) {
    directLightCounts(rt, settings, counts)
    key[n++] = counts.lights
    key[n++] = counts.batched
    key[n++] = counts.standalone
    key[n++] = +counts.rect
    key[n++] = +counts.ies
    key[n++] = +counts.lightPatterns
    key[n++] = side
    key[n++] = directUpdateTiles(settings, side)
    key[n++] = settings.surfaceAtlasDirectLightingUpdateFactor
    key[n++] = +settings.surfaceAtlasDirectLightingHardwareRayTracing
  }
  if (key.length !== n) key.length = n
  if (tableMoved(table))
    table.lines =
      stats === 3
        ? directLightingStatsLines(counts, side, settings, header)
        : lightingStatsLines(header, stats === 1 ? 0 : 1)
  return table.lines
}

/** Draws the surface atlas's tables and boxes, from the line the first table begins at; returns the line after them. */
function drawCacheViews(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  state: DebugState,
  view: SceneDebug,
) {
  const { gpu } = rt
  const atlas = rt.surfaceAtlas!
  const { lines } = state.text
  let next = 0
  if (view.lightingStats > 0) {
    sampleHeader(rt, encoder, state)
    if (state.reader.ready && atlas.lighting?.resources && atlas.atlases) {
      const table = lightingTable(rt, state, view.lightingStats, atlas.atlases.side)
      next = writeTable(state, gpu.displaySize, table, next)
    }
  }
  if (view.sceneStats && atlas.metrics) {
    const counts = Object.assign(state.sceneCounts, atlas.metrics, atlas.cache.stats)
    const table = state.tables.scene
    const { next: key } = table
    // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
    // next write made one, at each image.
    let n = 0
    key[n++] = counts.placements
    key[n++] = counts.meshImprints
    key[n++] = counts.imprints
    key[n++] = -1
    for (let at = 0; at < counts.addOps.length; at++) key[n++] = counts.addOps[at]!
    key[n++] = -1
    for (let at = 0; at < counts.removeOps.length; at++) key[n++] = counts.removeOps[at]!
    if (key.length !== n) key.length = n
    if (tableMoved(table)) table.lines = sceneStatsLines(counts)
    next = writeTable(state, gpu.displaySize, table.lines, next)
  }
  if (view.primitiveGroups) {
    boxed.lines = lines
    atlas.cache.placements.forEach(boxPlacement)
    boxed.lines = undefined
  }
  return next
}

/** Draws the probes' tables: the world's probes update statistics and the integration's tiles from line `next` down, the view probes' count at the right; returns the line after them. */
function drawProbeViews(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: DebugState,
  view: ProbeDebug,
  first: number,
) {
  const size = rt.gpu.displaySize
  let next = first
  const counters = view.gatherCounters || view.tileStats ? probeReadback(state, device) : undefined
  if (counters) sampleProbes(rt, encoder, counters)
  const radiance = rt.bounce.probes
  if (view.probeCacheStats && radiance) {
    const { stats } = radiance
    const table = state.tables.radiance
    const { next: key } = table
    key[0] = radiance.cascades.probes
    key[1] = stats.live
    key[2] = stats.unfilled
    key[3] = stats.refreshing
    key[4] = stats.refused
    key[5] = stats.queued
    key[6] = stats.marked
    if (key.length !== 7) key.length = 7
    if (tableMoved(table)) table.lines = probeCacheStatsLines(stats, radiance.cascades.probes)
    next = writeTable(state, size, table.lines, next)
  }
  const screen = rt.gpu.viewProbes
  if (!counters?.reader.ready || !screen?.image) return next
  if (view.gatherCounters) {
    const { geometry } = screen.resources
    const table = state.tables.counters
    const { next: key } = table
    key[0] = geometry.uniform
    key[1] = Math.min(counters.words[0]!, geometry.maxAdaptive)
    if (key.length !== 2) key.length = 2
    if (tableMoved(table)) table.lines = viewProbeCounterLines(key[0]!, key[1]!)
    writeTable(state, size, table.lines, 0, DEBUG_COLORS.white, COUNTERS_AT)
  }
  if (view.tileStats) {
    const classified = screen.resources.tileArgs.size >= INTEGRATE_TILE_ARGS_WORDS * 4
    const { integrateDownsample } = viewProbeSettingsOf(rt)
    const table = state.tables.tiles
    const { next: key } = table
    key[0] = +classified
    key[1] = screen.image.width
    key[2] = screen.image.height
    key[3] = integrateDownsample
    const counted = 1 + INTEGRATE_TILE_COUNTS_AT
    for (let mode = 0; mode < TILE_MODE_NAMES.length; mode++)
      key[4 + mode] = counters.words[counted + mode]!
    if (key.length !== 4 + TILE_MODE_NAMES.length) key.length = 4 + TILE_MODE_NAMES.length
    if (tableMoved(table))
      table.lines = classified
        ? tileStatsLines(integrateTileGrid(screen.image, integrateDownsample), counters.words)
        : NOT_CLASSIFIED
    next = writeTable(state, size, table.lines, next, DEBUG_COLORS.silver)
    if (classified)
      for (let mode = 0; mode < TILE_LEGEND.length; mode++)
        next = writeTable(state, size, TILE_LEGEND[mode]!, next, TILE_LEGEND_COLORS[mode])
  }
  return next
}

/** The labels of an image the scene view does not draw: one list, shared and never written. */
const NO_LABELS: readonly SceneLabel[] = Object.freeze([])

/** The scene seen from the camera, or the view probes' history, over the image as the probe view
 *  asks — each made at the first image it is shown and given back once it is not —; the scene's
 *  labels to write over it. The scene replaces the image, so it is drawn first and the other views
 *  lie over it; the history modes draw over the composed image, not the scene. */
function drawSceneOrHistory(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: DebugState,
  probeView: ProbeDebug,
  display: GPUTextureView,
) {
  let sceneLabels = NO_LABELS
  const historyShown =
    probeView.sceneVisualization && VISUALIZE_HISTORY_MODES.includes(probeView.sceneMode)
  if (probeView.sceneVisualization && !historyShown) {
    state.scene ??= createSceneVisualize(device)
    sceneLabels = state.scene.encode(rt, encoder, display, rt.gpu.displaySize, probeView)
  } else if (state.scene) {
    state.scene.dispose(device)
    state.scene = undefined
  }
  if (historyShown) {
    state.history ??= createHistoryVisualize(device)
    state.history.encode(rt, encoder, probeView.sceneMode)
  } else if (state.history) {
    state.history.dispose(device)
    state.history = undefined
  }
  return sceneLabels
}

/** The imprint view's draw of this image (`appendCursorImprint`): rewritten at each image that shows it,
 *  read while its lines are appended, let go of at a session's close (`frameRecord`). */
const imprintDraw = frameRecord({
  imprint: undefined as CursorImprint | undefined,
  rt: undefined as WebgpuPagesRuntime | undefined,
  encoder: undefined as GPUCommandEncoder | undefined,
  display: undefined as GPUTextureView | undefined,
  probeView: undefined as ProbeDebug | undefined,
  cacheView: undefined as SceneDebug | undefined,
})

/** Appends the imprint under the cursor to `lines` and draws its preview, as `imprintDraw` says. */
const appendCursorImprint = (lines: GpuLines) => {
  const { rt, encoder, display, probeView, cacheView } = imprintDraw
  // Its type written, which the pass-site scan reads its `encode` by (`passSites.fixture.ts`).
  const imprint: CursorImprint = imprintDraw.imprint!
  const size = rt!.gpu.displaySize
  return imprint.encode(rt!, encoder!, lines, display!, size, probeView!.cursor, cacheView!)
}

/** The draw of the imprint under the cursor where a view of the imprints is shown (`cacheView`, shown),
 *  its part made at the first image that asks it; none, and the part given back, where none is. */
function cursorImprintDraw(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: DebugState,
  cacheView: SceneDebug | undefined,
  probeView: ProbeDebug,
  display: GPUTextureView,
) {
  const imprints =
    cacheView && (cacheView.viewImprints || cacheView.viewTiles || cacheView.cursorImprint)
  if (imprints) {
    imprintDraw.imprint = state.cursorImprint ??= createCursorImprint(device)
    imprintDraw.rt = rt
    imprintDraw.encoder = encoder
    imprintDraw.display = display
    imprintDraw.probeView = probeView
    imprintDraw.cacheView = cacheView
    return appendCursorImprint
  }
  if (state.cursorImprint) {
    state.cursorImprint.dispose(device)
    state.cursorImprint = undefined
  }
  return undefined
}

/** The views at points of the image, each made at the first image it is shown and given back once
 *  it is not: the material of the pixel under the cursor, its table from line `line` down, the
 *  spheres at the world's probes, and those at the radiosity probes of the imprints (`cacheView`,
 *  shown). */
function drawPointViews(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  state: DebugState,
  probeView: ProbeDebug,
  cacheView: SceneDebug | undefined,
  line: number,
  display: GPUTextureView,
) {
  const { gpu } = rt
  if (probeView.materialProperties) {
    state.material ??= createMaterialProperties(device)
    if (state.material.encode(rt, encoder, probeView.cursor, gpu.displaySize))
      writeTable(state, gpu.displaySize, state.material.text(), line)
  } else if (state.material) {
    state.material.dispose(device)
    state.material = undefined
  }
  const relative = cam.viewProjectionRelative
  if (probeView.radianceProbes) {
    state.spheres ??= createRadianceProbes(device)
    state.spheres.encode(rt, encoder, display, gpu.displaySize, relative, probeView)
  } else if (state.spheres) {
    state.spheres.dispose(device)
    state.spheres = undefined
  }
  if (cacheView?.radiosityProbes) {
    state.radiosityProbes ??= createRadiosityProbes(device)
    state.radiosityProbes.encode(rt, encoder, display, gpu.displaySize, relative, cacheView)
  } else if (state.radiosityProbes) {
    state.radiosityProbes.dispose(device)
    state.radiosityProbes = undefined
  }
}

/** The views the image shows, read into one record each at every image (`sceneDebugOf`,
 *  `probeDebugOf`): numbers and switches alone, read before the next image. */
const cacheViewHeld = {} as SceneDebug
const probeViewHeld = { cursor: [0, 0] } as unknown as ProbeDebug

/** Draws the surface atlas's and the probes' debug views over the display image of `rt`; where none
 *  is shown, gives back what they hold (`disposeSceneDebug`). Asked at every image the debug views'
 *  code runs: an image that shows none makes nothing. */
export function encodeSceneDebug(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const surface = rt.surfaceAtlas
  const mode = rt.run.diagnostic
  const cacheView = surface && sceneDebugOf(surface.settings, mode, cacheViewHeld)
  const probeView = probeDebugOf(viewProbeSettingsOf(rt).values, mode, probeViewHeld)
  const cacheShown = !!cacheView && sceneDebugShown(cacheView)
  if (!(cacheShown || probeDebugShown(probeView)) || !gpu.displayView)
    return void disposeSceneDebug(rt)
  const state = stateOf(rt, device)
  state.text.begin(cam)
  const display = gpu.displayView
  const sceneLabels = drawSceneOrHistory(rt, device, encoder, state, probeView, display)
  const shownCache = cacheShown ? cacheView : undefined
  const next = shownCache ? drawCacheViews(rt, encoder, state, shownCache) : 0
  const after = drawProbeViews(rt, device, encoder, state, probeView, next)
  const cursorImprint = cursorImprintDraw(
    rt,
    device,
    encoder,
    state,
    shownCache,
    probeView,
    display,
  )
  const appended = drawProbeLines(rt, device, encoder, state, probeView, cursorImprint)
  const line = state.reflection
    ? writeTable(state, gpu.displaySize, state.reflection.text(), after)
    : after
  drawPointViews(rt, device, encoder, cam, state, probeView, shownCache, line, display)
  for (let at = 0; at < sceneLabels.length; at++) {
    const { text, x, y } = sceneLabels[at]!
    state.text.lines.text(text, x, y, DEBUG_COLORS.yellow)
  }
  state.text.encode(encoder, display, gpu.displaySize, cam, appended)
}
