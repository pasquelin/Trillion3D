import { DEBUG_COLORS, type DebugLines } from '../../diagnostic/see/debugLines.ts'

/** The half of the world's side the box of a directional light's bound has (200 km, in metres): the bound of a light that shines everywhere. */
const LIGHT_BOUND_RADIUS = 200_000
/** The depths of the clip box the view's frustum is drawn between. */
const FRUSTUM_NEAR = 0.0001
const FRUSTUM_FAR = 0.9999

/** A groom the sun's test was asked of, for the debug view: the sun (its rank among the lights that cast), its frame (nine numbers, the rows of its axes), the groom's box
 *  in that frame (extended along the sun's direction) and in the world (six numbers each), and whether the extended box reaches the camera's frustum. */
interface HairCullEntry {
  light: number
  readonly axes: Float64Array
  readonly inLight: Float64Array
  readonly inWorld: Float64Array
  /** The low and high corners of `inLight` and `inWorld`, views made with the entry: the drawing makes none. */
  readonly lightLow: Float64Array
  readonly lightHigh: Float64Array
  readonly worldLow: Float64Array
  readonly worldHigh: Float64Array
  reached: boolean
}

/** An entry of a trace, made only where the trace grows (`recordHairCull`). */
function blankCullEntry(): HairCullEntry {
  const inLight = new Float64Array(6)
  const inWorld = new Float64Array(6)
  return {
    light: 0,
    axes: new Float64Array(9),
    inLight,
    inWorld,
    lightLow: inLight.subarray(0, 3),
    lightHigh: inLight.subarray(3, 6),
    worldLow: inWorld.subarray(0, 3),
    worldHigh: inWorld.subarray(3, 6),
    reached: false,
  }
}

/**
 * THE TRACE OF THE SUN'S TEST OF THE GROOMS OUT OF VIEW (`hairCastShadowWhenOutOfViewDebug`): while `on`, the test
 * (`hairReachedByLight`) asks every sun, not only until one reaches the groom, and keeps what it found in `entries`
 * (`count` of them, refilled in place by each image). A view holds its own.
 */
export interface HairCullTrace {
  on: boolean
  count: number
  readonly entries: HairCullEntry[]
}

/** An empty trace, unarmed. */
export const createHairCullTrace = (): HairCullTrace => ({ on: false, count: 0, entries: [] })

/** Arms the trace for an image (`on`) and empties it. */
export function armHairCullTrace(trace: HairCullTrace, on: boolean) {
  trace.on = on
  trace.count = 0
}

/** Keeps what the test of the sun `light` found for a groom: its frame `axes`, its box in the frame (`inLight`) and in the world (`inWorld`), and whether it reached the frustum. */
export function recordHairCull(
  trace: HairCullTrace,
  light: number,
  axes: ArrayLike<number>,
  inLight: ArrayLike<number>,
  inWorld: ArrayLike<number>,
  reached: boolean,
) {
  const entry = (trace.entries[trace.count] ??= blankCullEntry())
  trace.count++
  entry.light = light
  for (let k = 0; k < 9; k++) entry.axes[k] = axes[k]!
  for (let k = 0; k < 6; k++) {
    entry.inLight[k] = inLight[k]!
    entry.inWorld[k] = inWorld[k]!
  }
  entry.reached = reached
}

/**
 * Draws the trace: the view's frustum in blue, the bound of each sun that tested a groom in purple, each groom's box in its sun's frame
 * green where it reaches the frustum and yellow where it does not, and in the world in red. `viewProjection` is the camera's clip from
 * the world. Nothing while no groom was tested.
 */
export function drawHairCull(
  lines: DebugLines,
  trace: HairCullTrace,
  viewProjection: ArrayLike<number>,
) {
  const { count, entries } = trace
  if (!count) return
  lines.frustum(viewProjection, FRUSTUM_NEAR, FRUSTUM_FAR, DEBUG_COLORS.blue)
  const stamp = ++drawing
  for (let at = 0; at < count; at++) {
    const entry = entries[at]!
    if (boundDrawnAt[entry.light] !== stamp) {
      boundDrawnAt[entry.light] = stamp
      lines.box(BOUND_LOW, BOUND_HIGH, DEBUG_COLORS.purple)
    }
    const color = entry.reached ? DEBUG_COLORS.green : DEBUG_COLORS.yellow
    lines.box(entry.lightLow, entry.lightHigh, color, entry.axes)
    lines.box(entry.worldLow, entry.worldHigh, DEBUG_COLORS.red)
  }
}

/** The corners of a sun's bound. */
const BOUND_LOW = [-LIGHT_BOUND_RADIUS, -LIGHT_BOUND_RADIUS, -LIGHT_BOUND_RADIUS] as const
const BOUND_HIGH = [LIGHT_BOUND_RADIUS, LIGHT_BOUND_RADIUS, LIGHT_BOUND_RADIUS] as const
/** The drawing a sun's bound was drawn in last, by the sun's rank (`drawHairCull`): a drawing draws each once, making no set. */
const boundDrawnAt: number[] = []
let drawing = 0
