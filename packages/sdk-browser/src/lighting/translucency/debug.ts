import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { createTextOverlay, TEXT_LINE } from '../../diagnostic/see/textOverlay.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { LandingGate } from '../deferred/compileLedger.ts'
import { autoKernel } from '../../gpu/core/computeStages.ts'
import { createGpuPeriodicReadback } from '../../gpu/core/periodicReadback.ts'
import { DEBUG_COLORS, debugColor } from '../../diagnostic/see/debugLines.ts'
import { FONT_CELLS } from '../../diagnostic/see/debugFont.ts'
import type { PublishedVolume } from '../../modules/translucentLightVolume/engine.ts'
import { bindBuffer, createGpuLines, type GpuLines } from '../surfaceAtlas/sceneDebug/gpuLines.ts'
import {
  DEBUG_BOXES_BINDING,
  DEBUG_COUNT_WORDS,
  DEBUG_CULL_PLANES,
  DEBUG_CULL_WORDS,
  TRANSLUCENT_LIGHT_VOLUME_DEBUG_BOXES_WGSL,
  TRANSLUCENT_LIGHT_VOLUME_DEBUG_CULL_WGSL,
  debugGroupSide,
} from './debugWgsl.ts'
import { translucentLightVolumeTableAsked } from '../../modules/instruments/engine.ts'
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import { TRANSLUCENCY_CASCADES } from './layout.ts'
import { heldTable, tableMoved, type HeldTable } from '../surfaceAtlas/sceneDebug/heldTable.ts'

const LABEL = 'Trillion3D translucent light volume'
/** The most groups a dispatch holds along an axis: a cube whose depth slabs stacked pass it is not counted nor boxed. */
const MOST_GROUPS = 65535
/** Where the table begins, pixels from the display's corner, and the pixels a character of it is wide. */
const TABLE_AT = 50
const CELL = 2
const ADVANCE = FONT_CELLS.advance * CELL
/** The planes the cells are counted against, in `EngineCamera.planesRelative`'s slots: the sides, then the near plane. */
const CULL_SLOTS = [0, 4, 8, 12, 20] as const
/** The edges of a cell's box. */
const BOX_EDGES = 12
/** The lines the boxes' buffer holds: the twelve edges of a tenth of the cells of a 64-cell cube, the room the boxes ask by default. */
const BOX_LINE_CAPACITY = 1 << 19
/** The table's backdrop: black, a quarter opaque. */
const BACKDROP = debugColor(0, 0, 0, 0.25)

const cullKernel = autoKernel(
  `${LABEL} debug cells`,
  TRANSLUCENT_LIGHT_VOLUME_DEBUG_CULL_WGSL,
  'lvDebugCull',
)
const boxesKernel = autoKernel(
  `${LABEL} debug boxes`,
  TRANSLUCENT_LIGHT_VOLUME_DEBUG_BOXES_WGSL,
  'lvDebugBoxes',
)

interface DebugState {
  readonly text: ReturnType<typeof createTextOverlay>
  readonly lines: GpuLines
  readonly counts: GPUBuffer
  /** The last counts read back: the cells in view of each cascade, then the cells marked of each. */
  readonly seen: Uint32Array<ArrayBuffer>
  /** The cells a side of the cube `seen` was counted over. */
  dim: number
  /** The cells a side of the cube the copy in flight counted: a copy of another cube than `dim` is stale when it returns. */
  counted: number
  readonly reader: ReturnType<typeof createGpuPeriodicReadback>
  /** The planes the cells are counted against, then the word that says whether the cells are marked. */
  readonly cull: Float32Array<ArrayBuffer>
  readonly cullWords: Uint32Array
  /** The table's rows, label then value, kept by the numbers they say (`writeTable`), and the
   *  widest row's pixels. */
  readonly table: HeldTable
  tableWidth: number
  /** A cascade's box corners, written in place at each image. */
  readonly low: Float64Array
  readonly high: Float64Array
}
const states = new WeakMap<WebgpuPagesRuntime, DebugState>()

/** Gives the boxes' and the table's buffers and text back, the counts retired with the image that
 *  may still name them; whether it held them. The spheres, drawn into the lit image, are the
 *  renderer's own (`debugSpheres.ts`). */
export function disposeTranslucentLightVolumeDebug(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  if (!state) return false
  state.text.dispose(rt.gpu.device)
  state.lines.dispose()
  retireOrDestroy(rt.gpu.device, state.counts)
  state.reader.dispose()
  return states.delete(rt)
}

/** After the image's submit: the copy of the counts maps. */
export const translucentLightVolumeDebugSubmitted = (rt: object) =>
  states.get(rt as WebgpuPagesRuntime)?.reader.submitted()

/** The text, the lines and the counts of the debug path, made when it is first asked for, the text's landing told `gate`. */
function newState(device: GPUDevice, gate: LandingGate): DebugState {
  const seen = new Uint32Array(DEBUG_COUNT_WORDS)
  const cull = new Float32Array(DEBUG_CULL_WORDS)
  const state: DebugState = {
    text: createTextOverlay(device, gate),
    lines: createGpuLines(device, BOX_LINE_CAPACITY),
    counts: device.createBuffer({
      label: `${LABEL} debug counts`,
      size: DEBUG_COUNT_WORDS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    }),
    seen,
    dim: 0,
    counted: 0,
    reader: createGpuPeriodicReadback(
      device,
      { label: `${LABEL} debug counts readback`, bytes: DEBUG_COUNT_WORDS * 4, eager: true },
      (mapped) => {
        if (state.counted === state.dim) seen.set(new Uint32Array(mapped, 0, DEBUG_COUNT_WORDS))
      },
    ),
    cull,
    cullWords: new Uint32Array(cull.buffer),
    table: heldTable(),
    tableWidth: 0,
    low: new Float64Array(3),
    high: new Float64Array(3),
  }
  return state
}

/** The text of a row of the table: `label` in white, `value` after it in yellow. */
function row(state: DebugState, line: number, label: string, value = '') {
  const y = TABLE_AT + line * TEXT_LINE
  const { lines } = state.text
  lines.text(label, TABLE_AT, y, DEBUG_COLORS.white, CELL)
  if (value) lines.text(value, TABLE_AT + label.length * ADVANCE, y, DEBUG_COLORS.yellow, CELL)
}

/** `count / cells (share%)`, the share to a tenth of a percent. */
const countText = (count: number, cells: number) =>
  `${count} / ${cells} (${((count * 100) / cells).toFixed(1).padStart(4)}%)`

/** The rows of the table of the volume, label then value (`''` for none) for each row, from the
 *  cascades' boxes and the counts last read back. */
function tableRows(state: DebugState, published: PublishedVolume, marking: boolean) {
  const cells = published.dim ** 3
  const rows: string[] = ['Translucent Light Volume', '']
  let markedCells = 0
  for (let cascade = 0; cascade < TRANSLUCENCY_CASCADES; cascade++) {
    const side = (1 / published.scale[4 * cascade]!).toFixed(2)
    // Where the cells are not marked, every cell is lit: the marked count is the cube's.
    const marked = marking ? state.seen[TRANSLUCENCY_CASCADES + cascade]! : cells
    if (marking) markedCells += marked
    rows.push(
      `- Cascade ${cascade}:`,
      '',
      '    - Size = ',
      `${side}, ${side}, ${side}`,
      '    - # Visible Voxels = ',
      countText(state.seen[cascade]!, cells),
      '    - # Marked Voxels  = ',
      countText(marked, cells),
    )
  }
  // The boxes past the lines' room are dropped by the pass that appends them: said, so the missing ones are not taken for unmarked cells.
  const edges = BOX_EDGES * markedCells
  if (edges > state.lines.capacity)
    rows.push(
      '- Boxes dropped = ',
      `${ceilDiv(edges - state.lines.capacity, BOX_EDGES)} (lines full)`,
    )
  return rows
}

/** The table of the volume, its backdrop first and the text over it: its rows written again only
 *  where a number they say moved (`tableMoved`) — the cube's side, whether it is marked, each
 *  cascade's scale and the counts last read back. */
function writeTable(state: DebugState, published: PublishedVolume, marking: boolean) {
  const { table } = state
  const { next } = table
  next[0] = published.dim
  next[1] = marking ? 1 : 0
  let n = 2
  for (let cascade = 0; cascade < TRANSLUCENCY_CASCADES; cascade++)
    next[n++] = published.scale[4 * cascade]!
  for (let at = 0; at < state.seen.length; at++) next[n++] = state.seen[at]!
  next.length = n
  if (tableMoved(table)) {
    const rows = (table.lines = tableRows(state, published, marking))
    let width = 0
    for (let at = 0; at < rows.length; at += 2)
      width = Math.max(width, (rows[at]!.length + rows[at + 1]!.length) * ADVANCE)
    state.tableWidth = width
  }
  const rows = table.lines
  state.text.lines.filled(
    TABLE_AT - ADVANCE / 2,
    TABLE_AT - TEXT_LINE / 2,
    TABLE_AT + state.tableWidth + ADVANCE / 2,
    TABLE_AT + (rows.length / 2) * TEXT_LINE - TEXT_LINE / 2,
    BACKDROP,
  )
  for (let at = 0; at < rows.length; at += 2) row(state, at / 2, rows[at]!, rows[at + 1])
}

/** The cells in view (and marked) counted, and the marked cells' boxes appended, over the cube of the volume. */
function describeCells(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: DebugState,
  published: PublishedVolume,
  cam: EngineCamera,
  marking: boolean,
) {
  // Counts of another cube are no counts of this one, nor is a copy still in flight of the other cube's.
  if (state.dim !== published.dim) {
    state.seen.fill(0)
    state.dim = published.dim
  }
  const x = debugGroupSide(published.dim),
    y = x * x
  if (y > MOST_GROUPS) return
  const planes = cam.planesRelative
  for (let at = 0; at < CULL_SLOTS.length; at++)
    for (let k = 0; k < 4; k++) state.cull[at * 4 + k] = planes[CULL_SLOTS[at]! + k]!
  state.cullWords[DEBUG_CULL_PLANES * 4] = marking ? 1 : 0
  encoder.clearBuffer(state.counts)
  // Each kernel's bindings, kept with the lines and written in place: its group kept with them.
  const { lines } = state
  const cells = lines.bindings('cells')
  bindBuffer(cells, 0, published.frame)
  bindBuffer(cells, 1, lines.uniform('planes', state.cull.buffer))
  cells.list[2] = published.marks
  bindBuffer(cells, 3, state.counts)
  lines.run(encoder, cullKernel(device), cells.list, x, y)
  if (
    state.reader.due(rt.run.frame) &&
    state.reader.copy(encoder, state.counts, 0, state.seen.byteLength)
  ) {
    state.reader.sampled(rt.run.frame)
    state.counted = published.dim
  }
  // Where the cells are not marked there are no marked cells to box.
  if (!marking) return
  const boxes = lines.bindings('boxes')
  bindBuffer(boxes, DEBUG_BOXES_BINDING.frame, published.frame)
  boxes.list[DEBUG_BOXES_BINDING.marks] = published.marks
  bindBuffer(boxes, DEBUG_BOXES_BINDING.lines, lines.lines)
  bindBuffer(boxes, DEBUG_BOXES_BINDING.count, lines.count)
  lines.run(encoder, boxesKernel(device), boxes.list, x, y)
}

/**
 * THE TRANSLUCENT LIGHT VOLUME'S BOXES AND TABLE OVER THE IMAGE (`translucentLightVolumeDebug`), from the volume this image built: the box of
 * each cascade, the box of each marked cell and a table of each cascade's size, cells in view and cells marked (`TRANSLUCENT_LIGHT_VOLUME_DEBUG_CULL_WGSL`, read back
 * a few images late). Its spheres are drawn into the lit image (`debugSpheres.ts`). Nothing is drawn, and nothing is held, while it is not
 * asked or the volume is not made.
 */
export function encodeTranslucentLightVolumeDebug(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const published = gpu.translucentLightVolume?.gpu?.published
  const target = gpu.displayView
  if (!translucentLightVolumeTableAsked(rt)) return void disposeTranslucentLightVolumeDebug(rt)
  // The volume is not made this image (its pipelines compile, a cascade holds nothing): the view waits, what it holds is kept.
  if (!published?.view || !target) return
  let state = states.get(rt)
  if (!state) states.set(rt, (state = newState(device, rt.run.gate)))
  // Whether the volume published is the marked one: the setting may be on while the image fell back to lighting every cell.
  const marking = published.marked
  state.text.begin(cam)
  state.lines.begin(encoder)
  const { low, high } = state
  for (let cascade = 0; cascade < TRANSLUCENCY_CASCADES; cascade++) {
    const size = 1 / published.scale[4 * cascade]!
    for (let axis = 0; axis < 3; axis++) {
      low[axis] = published.corner[4 * cascade + axis]!
      high[axis] = low[axis]! + size
    }
    state.text.lines.box(low, high, cascade === 0 ? DEBUG_COLORS.green : DEBUG_COLORS.yellow)
  }
  describeCells(rt, device, encoder, state, published, cam, marking)
  writeTable(state, published, marking)
  state.lines.end(encoder)
  state.text.encode(encoder, target, gpu.displaySize, cam, state.lines.appended)
}
