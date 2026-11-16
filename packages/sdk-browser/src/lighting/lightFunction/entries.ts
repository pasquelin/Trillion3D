import { toHalf } from '../../../../math/src/float/half.ts'
import { crossVector3, dotVector3, normalizeVector3 } from '../../../../math/src/vector/vector.ts'
import { LIGHT_KIND, type SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import {
  lightFunctionConeTangentOf,
  lightFunctionDisabledOf,
  lightFunctionFadeOf,
  lightFunctionScaleOf,
} from '../../../../sdk-core/src/scene/light/lightFunction.ts'
import { ATLAS_NUMBERS_AT, ENTRY_VEC4S } from './layout.ts'

/** Floats of an entry of the table. */
const ENTRY_FLOATS = ENTRY_VEC4S * 4

/** The axes of a light, unit: the one it shines along, its right and its up. A rectangle's are its
 *  face's normal, its width axis and the third; any other light shines along its direction (down,
 *  where it names none), turned about it as a camera looking along it would be, the scene's up up.
 *  The projection's coordinates are `(up, right, along)` over the scale `(x, y, z)` the light names. */
const forward: [number, number, number] = [0, 0, 0],
  right: [number, number, number] = [0, 0, 0],
  up: [number, number, number] = [0, 0, 0]
/** The axes in the order the matrix's columns take them (`writeMatrix`). */
const AXES = [forward, right, up] as const
/** The direction of a light that names none, the scene's up and the scene's back. */
const DOWN = [0, -1, 0] as const,
  SCENE_UP = [0, 1, 0] as const,
  SCENE_BACK = [0, 0, -1] as const
/** `from`'s three numbers into `to`. */
function copy3(to: number[], from: ArrayLike<number>) {
  to[0] = from[0]!
  to[1] = from[1]!
  to[2] = from[2]!
}
function axesOf(light: SceneLight) {
  copy3(forward, light.direction ?? DOWN)
  if (light.right) {
    copy3(right, light.right)
  } else {
    // The scene's up, unless the light shines along it: then the scene's back.
    const tilted = Math.abs(forward[1]) > 0.9999
    crossVector3(right, forward, tilted ? SCENE_BACK : SCENE_UP)
    normalizeVector3(right)
  }
  crossVector3(up, right, forward)
  normalizeVector3(up)
}

/** The unit axes of `light`: the one it shines along, its right and its up (`axesOf`), in one
 *  record rewritten at each call, read before the next. */
const axes = { forward, right, up } as const
export function lightAxesOf(light: SceneLight) {
  axesOf(light)
  return axes
}

/** The tangent of the cone `light`'s function is projected through, negative for none: a spot's own
 *  cone; a rectangle's light function cone when it has one. */
function coneTangentOf(light: SceneLight) {
  if (light.kind === 'spot') return Math.tan(light.outerConeAngle!)
  return light.kind === 'rect' ? lightFunctionConeTangentOf(light) || -1 : -1
}

/** Writes the four rows of the matrix that takes a world point to `(along / scale.z, right / scale.y,
 *  up / scale.x)` of `light`, as a row vector times the matrix, at `out[at..]`. */
function writeMatrix(out: Float32Array, at: number, light: SceneLight) {
  axesOf(light)
  const scale = lightFunctionScaleOf(light)
  const place = light.position ?? ORIGIN
  for (let column = 0; column < 3; column++) {
    // The columns are along, right and up, over the scale's z, y and x.
    const axis = AXES[column],
      over = scale[2 - column]
    for (let row = 0; row < 3; row++) out[at + row * 4 + column] = axis[row] / over
    out[at + 12 + column] = -dotVector3(axis, place) / over
  }
  out[at + 15] = 1
}

/** Where a light that names no position stands. */
const ORIGIN = [0, 0, 0] as const

/** Where a slot starts in the atlas, as the head packs it: u then v, 16 bits each, of the texel's
 *  centre over the atlas's side. */
const cornerWord = (x: number, y: number, slot: number, side: number) =>
  Math.round(((x * slot + 0.5) / side) * 65536) |
  (Math.round(((y * slot + 0.5) / side) * 65536) << 16)

/**
 * Writes entry `index` of the table `out` (`layout.ts`) for `light`, whose function sits in the slot
 * at `(x, y)` of an atlas of `side` texels in slots of `slot`.
 */
export function writeEntry(
  out: Float32Array,
  index: number,
  light: SceneLight,
  at: { x: number; y: number; slot: number; side: number },
) {
  const base = index * ENTRY_FLOATS
  out.fill(0, base, base + ENTRY_FLOATS)
  const words = wordsOf(out)
  out[base] = lightFunctionFadeOf(light)
  words[base + 1] = LIGHT_KIND[light.kind] | (toHalf(lightFunctionDisabledOf(light)) << 8)
  words[base + 2] = cornerWord(at.x, at.y, at.slot, at.side)
  out[base + 3] = coneTangentOf(light)
  writeMatrix(out, base + 4, light)
}

/** The words over each table or block written, made at its first write and held for its life. */
const tableWords = new WeakMap<Float32Array, Uint32Array>()
const blockViews = new WeakMap<ArrayBuffer, { floats: Float32Array; words: Uint32Array }>()

/** The words over the floats of `out`. */
function wordsOf(out: Float32Array) {
  let words = tableWords.get(out)
  if (!words)
    tableWords.set(out, (words = new Uint32Array(out.buffer, out.byteOffset, out.length)))
  return words
}

/** The floats and the words over the whole of `out`. */
function viewsOf(out: ArrayBuffer) {
  let views = blockViews.get(out)
  if (!views)
    blockViews.set(out, (views = { floats: new Float32Array(out), words: new Uint32Array(out) }))
  return views
}

/** The bytes of a light's block for the pass that evaluates its function apart from the atlas (`writeStandaloneLight`). */
export const STANDALONE_LIGHT_BYTES = 96

/**
 * Writes the block of `light`, whose rank in the light buffer is `rank`, for the pass that evaluates its function apart from the
 * atlas (`standaloneMaskWgsl.ts`), at `base` bytes of `out`: the four rows of the matrix that takes a world point to the
 * light's axes (as the table's entries hold it), then the tangent of a spot's outer cone (1 for any other light, which uses none),
 * the fade distance and the disabled brightness, then the rank and the light's kind rank (`LIGHT_KIND`), as 16 bytes of words.
 */
export function writeStandaloneLight(
  out: ArrayBuffer,
  base: number,
  light: SceneLight,
  rank: number,
) {
  const { floats, words } = viewsOf(out)
  const at = base / 4
  writeMatrix(floats, at, light)
  floats[at + 16] = light.kind === 'spot' ? Math.tan(light.outerConeAngle!) : 1
  floats[at + 17] = lightFunctionFadeOf(light)
  floats[at + 18] = lightFunctionDisabledOf(light)
  floats[at + 19] = 0
  words[at + 20] = rank
  words[at + 21] = LIGHT_KIND[light.kind]
  words[at + 22] = 0
  words[at + 23] = 0
}

/** Writes entry 0, which no light reads as its own: white's head, and the atlas's numbers every
 *  entry shares (`ATLAS_NUMBERS_AT`): the slot's size in atlas coordinates, the sides, and whether
 *  the fog's local lights read the light functions. */
export function writeDefaultEntry(
  out: Float32Array,
  slot: number,
  side: number,
  fogLocals: boolean,
) {
  out[0] = out[1] = out[2] = 1
  out[3] = 0
  const at = ATLAS_NUMBERS_AT * 4
  out[at] = (slot - 1) / side
  out[at + 1] = side
  out[at + 2] = slot
  out[at + 3] = fogLocals ? 1 : 0
}
