import { readHairStrandsSetting } from '../../../../sdk-core/src/contracts/hairStrandsOptions.ts'
import type { DiagnosticMode } from '../../../../sdk-core/src/diagnostic/views.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawHairCull } from './debugCull.ts'
import { DEBUG_COLORS, createDebugLines, type DebugLines } from '../../diagnostic/see/debugLines.ts'
import { createDebugLinesGpu, type DebugGpuBoxes, type DebugLinesGpu } from './debugLinesPass.ts'
import {
  createDebugPanelsGpu,
  type DebugPanelsGpu,
  type DebugVoxelInputs,
} from './debugPanelsPass.ts'
import { HAIR_COMPONENT } from '../../lighting/direct/hairBsdfWgsl.ts'
import { lastMacroGroups } from './macroGroups.ts'
import type { HairViewGpu } from './viewGpu.ts'

/** The hair debug views by diagnostic mode, each with the name it is written under on the image. */
const VIEWS = {
  'hair-light-bounds': 'LightBounds',
  'hair-deep-opacity-maps': 'DeepOpacityMaps',
  'hair-macro-group-screen-rect': 'MacroGroupScreenRect',
  'hair-voxels-density': 'VoxelsDensity',
} as const satisfies Partial<Record<DiagnosticMode, string>>
type HairDebugView = keyof typeof VIEWS

/** The title each view writes at the bottom of the image. */
const TITLES = Object.fromEntries(
  Object.entries(VIEWS).map(([mode, name]) => [mode, `Hair Debug mode - ${name}`]),
) as Record<HairDebugView, string>

const viewOf = (rt: Pick<WebgpuPagesRuntime, 'run'>): HairDebugView | undefined =>
  rt.run.diagnostic in VIEWS ? (rt.run.diagnostic as HairDebugView) : undefined

/** The pixels from the display's edge a line of text starts at, and the pixels between two lines of the statistics (cells of 2 pixels). */
const LEFT = 50
const LINE = 14

/** The hair components the deep shadows' statistics list, each by its name and its bit. */
const COMPONENT_ROWS = [
  ['R', HAIR_COMPONENT.r],
  ['TT', HAIR_COMPONENT.tt],
  ['TRT', HAIR_COMPONENT.trt],
  ['Global Scatt.', HAIR_COMPONENT.globalScattering],
  ['Local Scatt.', HAIR_COMPONENT.localScattering],
] as const

/** The rows of the statistics that show a number, each held with its text (`valueRow`). */
const VALUE_ROW = {
  atlasResolution: 0,
  atlasSlots: 1,
  voxelSize: 2,
  pageResolution: 3,
  pageCount: 4,
  pageIndex: 5,
  pages: 6,
} as const

/** What an image of the views draws into, written in place by each: the encoder, the strands' view, the display, and the
 *  boxes the GPU writes, each kind a record held for it. */
interface DebugFrame {
  rt: WebgpuPagesRuntime
  encoder: GPUCommandEncoder
  view: HairViewGpu
  target: GPUTextureView
  size: readonly [number, number]
  readonly boxes: { -readonly [K in keyof DebugGpuBoxes]: DebugGpuBoxes[K] }
  readonly macro: { count: number; aabb: GPUBuffer }
  readonly frusta: { count: number; viewInfos: GPUBuffer }
  readonly nodes: { count: number; nodes: GPUBuffer }
  readonly voxels: { -readonly [K in keyof DebugVoxelInputs]: DebugVoxelInputs[K] }
}

/** What the debug views keep of a runtime: the lines of the image, the passes that draw them, made when a view is first shown,
 *  an image's record, and the rows of numbers with the value each was written for. */
interface DebugState {
  readonly lines: DebugLines
  linesGpu?: DebugLinesGpu
  panels?: DebugPanelsGpu
  frame?: DebugFrame
  readonly values: Float64Array
  readonly texts: string[]
}
const states = new WeakMap<object, DebugState>()

/** Whether this image draws a hair debug view: one is chosen (`hair-…`) or the culling of the grooms is asked (`hairCastShadowWhenOutOfViewDebug`), and the image has strands. */
export const hairDebugShown = (rt: WebgpuPagesRuntime) =>
  !!rt.gpu.hair?.visible &&
  readHairStrandsSetting(rt, 'hairStrands') &&
  (!!viewOf(rt) || readHairStrandsSetting(rt, 'hairCastShadowWhenOutOfViewDebug'))

/** Gives the passes of a runtime's debug views back, retired with the image that may still name
 *  them (`DebugLinesGpu.dispose`, `DebugPanelsGpu.dispose`). Whether it held them. */
export function disposeHairDebug(owner: Pick<WebgpuPagesRuntime, 'gpu'>) {
  const state = states.get(owner)
  if (!state) return false
  state.linesGpu?.dispose(owner.gpu.device)
  state.panels?.dispose(owner.gpu.device)
  states.delete(owner)
  return true
}

/** Writes the row `text` at the pixel (`x`, `y`) in `color`; the pixel of the next row. */
function row(lines: DebugLines, x: number, y: number, color: number, text: string) {
  lines.text(text, x, y, color)
  return y + LINE
}

/**
 * The row `prefix` then `value` — `count` times between `separator`s —, then `suffix`, at the pixel (`LEFT`, `y`) in silver:
 * its text held in `state` at `slot`, made again only where the value moved, so a statistic shown at every image makes no text.
 * The pixel of the next row.
 */
function valueRow(
  state: DebugState,
  y: number,
  slot: number,
  prefix: string,
  value: number,
  { count = 1, separator = '', suffix = '' } = NO_REPEAT,
) {
  if (state.texts[slot] === undefined || state.values[slot] !== value) {
    let text = prefix + value
    for (let more = 1; more < count; more++) text += separator + value
    state.texts[slot] = text + suffix
    state.values[slot] = value
  }
  return row(state.lines, LEFT, y, DEBUG_COLORS.silver, state.texts[slot]!)
}

/** A value written once, with nothing after it (`valueRow`). */
const NO_REPEAT: { count?: number; separator?: string; suffix?: string } = {}
/** How the rows of a value written again or followed by a unit write it (`valueRow`). */
const SQUARE = { count: 2, separator: ' x ' }
const CUBE = { count: 3, separator: ' ' }
const CENTIMETRES = { suffix: ' CM' }

/** A row `name` and its boolean `value`, green or red, the value in the column after the name's. */
function flagRow(lines: DebugLines, x: number, y: number, name: string, value: boolean) {
  lines.text(name, x, y, DEBUG_COLORS.silver)
  lines.text(value ? 'TRUE' : 'FALSE', x + 23 * 8, y, value ? DEBUG_COLORS.green : DEBUG_COLORS.red)
  return y + LINE
}

/** The statistics of the deep shadows (the hair components, the voxelization, the atlas) and the choices of the bounds, from the pixel (`LEFT`, 40). */
function deepShadowInfo(state: DebugState, frame: DebugFrame) {
  const { rt, view } = frame
  const { lines } = state
  const components = view.inputs.components ?? 0
  const atlas = view.deepShadows
  let y = row(lines, LEFT, 40, DEBUG_COLORS.yellow, 'Hair Components')
  for (let at = 0; at < COMPONENT_ROWS.length; at++) {
    const component = COMPONENT_ROWS[at]!
    y = flagRow(lines, LEFT, y, component[0], (components & component[1]) !== 0)
  }
  y = row(lines, LEFT, y + LINE, DEBUG_COLORS.yellow, 'Misc')
  y = flagRow(lines, LEFT, y, 'Voxelization', !!view.inputs.voxel)
  y = flagRow(lines, LEFT, y, 'View rect optim.', true)
  y = row(lines, LEFT, y + LINE, DEBUG_COLORS.yellow, 'DOM')
  const side = atlas ? atlas.set.resolution : 0
  const resolution = 'Atlas resolution      : '
  y = valueRow(state, y, VALUE_ROW.atlasResolution, resolution, side, SQUARE)
  const slots = atlas?.slotCount ?? 0
  y = valueRow(state, y, VALUE_ROW.atlasSlots, 'Atlas slots           : ', slots)
  y = flagRow(lines, LEFT, y, 'GPU driven', true)
  y = row(lines, LEFT, y + LINE, DEBUG_COLORS.yellow, 'Bounds')
  const macro = readHairStrandsSetting(rt, 'hairDeepShadowDebugMacroBounds')
  const shadow = readHairStrandsSetting(rt, 'hairDeepShadowDebugShadowBounds')
  y = flagRow(lines, LEFT, y, 'Macro  AABB', macro)
  flagRow(lines, LEFT, y, 'Shadow AABB', shadow)
}

/** The volume's sizes and the choices of the voxel view, from the pixel (`LEFT`, 100). */
function voxelInfo(state: DebugState, rt: WebgpuPagesRuntime, view: HairViewGpu) {
  const set = view.voxel.encoded
  const settings = view.inputs.voxel
  if (!set || !settings) return
  const { lines } = state
  const side = settings.pageCountPerDim
  let y = flagRow(lines, LEFT, 100, 'Alloc. Feedback', settings.adaptive)
  const size = settings.worldSize * 100
  const voxel = 'CPU Min. Voxel Size   : '
  y = valueRow(state, y, VALUE_ROW.voxelSize, voxel, size, CENTIMETRES)
  const page = set.pageResolution
  y = valueRow(state, y, VALUE_ROW.pageResolution, 'Page Res              : ', page)
  y = valueRow(state, y, VALUE_ROW.pageCount, 'Page Count Res        : ', side, CUBE)
  const index = set.indexCapacity
  y = valueRow(state, y, VALUE_ROW.pageIndex, 'Total Page Index      : ', index)
  valueRow(state, y, VALUE_ROW.pages, 'Total Page            : ', set.pageCount)
  y = flagRow(
    lines,
    500,
    100,
    'Draw Voxels',
    readHairStrandsSetting(rt, 'hairVoxelDebugDrawVoxels'),
  )
  y = flagRow(lines, 500, y, 'Draw Pages', readHairStrandsSetting(rt, 'hairVoxelDebugDrawPages'))
  const forced = readHairStrandsSetting(rt, 'hairVoxelDebugForcedMip')
  flagRow(lines, 500, y, 'Force MIP', forced >= 0)
}

/** The macro groups' screen rectangles, and the one that holds them all, as green frames in the display's pixels. */
function screenRects(view: HairViewGpu, lines: DebugLines, display: readonly [number, number]) {
  const width = view.inputs.size[0]
  const height = view.inputs.size[1]
  const groups = lastMacroGroups()
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (let at = 0; at < groups.length; at++) {
    const rect = groups[at]!.screenRect
    lines.rect(
      (rect[0] * display[0]) / width,
      (rect[1] * display[1]) / height,
      (rect[2] * display[0]) / width,
      (rect[3] * display[1]) / height,
      DEBUG_COLORS.green,
    )
    left = Math.min(left, rect[0])
    top = Math.min(top, rect[1])
    right = Math.max(right, rect[2])
    bottom = Math.max(bottom, rect[3])
  }
  if (left <= right)
    lines.rect(
      (left * display[0]) / width,
      (top * display[1]) / height,
      (right * display[0]) / width,
      (bottom * display[1]) / height,
      DEBUG_COLORS.green,
    )
}

/** The state of the debug views of `rt`, made on first use. */
function stateOf(rt: WebgpuPagesRuntime): DebugState {
  let state = states.get(rt)
  if (!state)
    states.set(
      rt,
      (state = {
        lines: createDebugLines(),
        values: new Float64Array(Object.keys(VALUE_ROW).length),
        texts: [],
      }),
    )
  return state
}

/** The views of the deep shadows: the statistics, the bounds the settings ask for and, for the deep opacity maps, the atlases. */
function drawDeepShadowView(state: DebugState, frame: DebugFrame, mode: HairDebugView) {
  const { rt, view, boxes } = frame
  const { deepShadows } = view
  if (!deepShadows) return
  deepShadowInfo(state, frame)
  if (readHairStrandsSetting(rt, 'hairDeepShadowDebugMacroBounds')) {
    frame.macro.count = lastMacroGroups().length
    frame.macro.aabb = view.bounds.macroAabb
    boxes.macro = frame.macro
  }
  if (readHairStrandsSetting(rt, 'hairDeepShadowDebugShadowBounds')) {
    frame.frusta.count = deepShadows.slotCount
    frame.frusta.viewInfos = deepShadows.set.viewInfos
    boxes.frusta = frame.frusta
  }
  if (
    mode === 'hair-deep-opacity-maps' &&
    readHairStrandsSetting(rt, 'hairDeepShadowDebugIndex') < deepShadows.slotCount
  )
    state.panels!.encodeAtlas(
      frame.encoder,
      frame.target,
      deepShadows.set,
      readHairStrandsSetting(rt, 'hairDeepShadowDebugScale'),
    )
}

/** The view of the voxels: the sizes of the volume, the boxes of its nodes and the strands' count along each pixel's ray. */
function drawVoxelView(state: DebugState, frame: DebugFrame, depth: GPUTextureView) {
  const { rt, view, boxes, voxels } = frame
  const set = view.voxel.encoded
  const settings = view.inputs.voxel
  if (!set || !settings) return
  voxelInfo(state, rt, view)
  frame.nodes.count = lastMacroGroups().length
  frame.nodes.nodes = set.nodes
  boxes.nodes = frame.nodes
  voxels.set = set
  voxels.viewBuffer = view.viewBlock.buffer
  voxels.depth = depth
  voxels.mipmap = readHairStrandsSetting(rt, 'hairVoxelDebugTraversal') === 'mip'
  voxels.densityScale = readHairStrandsSetting(rt, 'hairVoxelDensityScale')
  voxels.stepping = settings.steppingScaleShadow
  voxels.forcedMip = readHairStrandsSetting(rt, 'hairVoxelDebugForcedMip')
  voxels.drawPages = readHairStrandsSetting(rt, 'hairVoxelDebugDrawPages')
  voxels.drawVoxels = readHairStrandsSetting(rt, 'hairVoxelDebugDrawVoxels')
  voxels.frame = rt.run.frame
  voxels.jitterMode = settings.jitterMode
  state.panels!.encodeVoxels(frame.encoder, frame.target, frame.size, voxels)
}

/** What a field of the image's record names before the image writes it: nothing. */
const NONE = undefined as unknown

/** @internal `state`'s record of an image, written for this one: the boxes emptied, and what an image before named — the nodes,
 *  the boxes' buffers, the volume, its view block and the depth — let go, written again by the image that draws it. */
export function frameOf(
  state: DebugState,
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  view: HairViewGpu,
  target: GPUTextureView,
) {
  const frame = (state.frame ??= {
    rt,
    encoder,
    view,
    target,
    size: rt.gpu.displaySize,
    boxes: {},
    macro: { count: 0, aabb: NONE as GPUBuffer },
    frusta: { count: 0, viewInfos: NONE as GPUBuffer },
    nodes: { count: 0, nodes: NONE as GPUBuffer },
    voxels: { mipmap: false } as DebugFrame['voxels'],
  })
  frame.rt = rt
  frame.encoder = encoder
  frame.view = view
  frame.target = target
  frame.size = rt.gpu.displaySize
  frame.boxes.macro = frame.boxes.frusta = frame.boxes.nodes = undefined
  frame.macro.aabb = frame.frusta.viewInfos = frame.nodes.nodes = NONE as GPUBuffer
  const { voxels } = frame
  voxels.set = NONE as DebugFrame['voxels']['set']
  voxels.viewBuffer = NONE as GPUBuffer
  voxels.depth = NONE as GPUTextureView
  return frame
}

/**
 * THE HAIR DEBUG VIEWS over the display image, drawn after the image is composed: the lines of the culling of the grooms out of view
 * (`hairCastShadowWhenOutOfViewDebug`) in every view, and those of the chosen view (`hair-light-bounds`, `hair-deep-opacity-maps`,
 * `hair-macro-group-screen-rect`, `hair-voxels-density`) with the name of the mode written at the bottom. Nothing, and the passes given
 * back, while neither is asked or the image holds no strands. An image makes no record: what it draws with is held by the view's
 * state and written in place.
 */
export function encodeHairDebug(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const view = gpu.hair
  const mode = viewOf(rt)
  if (!hairDebugShown(rt) || !view?.visible || !gpu.displayView) {
    disposeHairDebug(rt)
    return
  }
  const state = stateOf(rt)
  state.panels ??= createDebugPanelsGpu(device, rt.run.gate)
  const frame = frameOf(state, rt, encoder, view, gpu.displayView)
  const { lines } = state
  lines.begin(cam.eye)
  if (readHairStrandsSetting(rt, 'hairCastShadowWhenOutOfViewDebug'))
    drawHairCull(lines, view.lists.plan.trace, cam.viewProjection)
  if (mode) {
    lines.text(TITLES[mode], 40, frame.size[1] - 2 * LINE, DEBUG_COLORS.yellow)
    if (mode === 'hair-macro-group-screen-rect') screenRects(view, lines, frame.size)
    else if (mode === 'hair-voxels-density') {
      if (gpu.depthView) drawVoxelView(state, frame, gpu.depthView)
    } else drawDeepShadowView(state, frame, mode)
  }
  const linesGpu = (state.linesGpu ??= createDebugLinesGpu(device, rt.run.gate))
  linesGpu.encode(encoder, frame.target, frame.size, cam.viewProjectionRelative, lines, frame.boxes)
}
