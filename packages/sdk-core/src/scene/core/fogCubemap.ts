/**
 * THE FOG'S CUBEMAP: the colour the fog scatters toward the eye, by direction, read from a picture
 * of the sky around the scene instead of one colour.
 *
 * Far and heavily fogged elements then take the colours of the sky they stand against. A ray
 * reads the cubemap by its direction (rotated about the vertical by `turn`), twice: its sharpest
 * level, and its smallest — one texel a face, each the face's mean colour, which the sampler blends
 * across the faces' edges: the sky's average colour around the ray —, and blends the two by its
 * length: from the average at `averageUntil` and nearer to the sharp reading at
 * `sharpFrom` and farther. The result is multiplied by `tint`. With a cubemap, the fog's
 * own `color` is not read (the tint takes its place) and the sun's lobe is off: the cubemap says
 * the colours.
 *
 * The picture is data: `size` texels across a face and `texels`, the six faces in the order `+x, −x,
 * +y, −y, +z, −z` of a cube texture looked up by the scene's own direction (+y up), each row by row
 * from its top-left corner, three linear numbers per texel. The smallest level is made of the faces'
 * means (`faceAverages`). The data is not copied: it must not be written after it is set.
 */
import { isFiniteNumber } from '../../../../math/src/scalar/reals.ts'
import { colourOf, objectOf, rangedFields, refuse, type FogRange } from './fogChecks.ts'
import type { LinearRgb } from '../../contracts/material.ts'
import {
  atLeast,
  linearRgbSetting,
  nonNegativeSetting,
  numberSetting,
  rulesOf,
} from '../../contracts/settingRules.ts'

/** The fog's cubemap (`SceneHeightFog.cubemap`). */
export interface SceneFogCubemap {
  /** Texels across one face, from 1 to 1024. */
  size: number
  /** The six faces, `6 · size² · 3` linear numbers ≥ 0. */
  texels: ArrayLike<number>
  /** Factor the colour read from the cubemap is multiplied by, per channel, at least 0: white
   *  leaves it as it is. Takes an array of 3 finite numbers, each of at least 0. @defaultValue [1,
   *  1, 1] */
  tint?: LinearRgb
  /** Rotation of the cubemap about the vertical, in degrees, from 0 to 360. Takes a number from 0
   *  to 360. @defaultValue 0 */
  turn?: number
  /** Distance from the eye in metres from which a ray reads the cubemap at its sharpest; nearer, it
   *  blends toward the average colour. Takes a finite number of at least 0. @defaultValue 1000 */
  sharpFrom?: number
  /** Distance from the eye in metres up to which a ray reads only the average colour of the
   *  cubemap's faces around its direction. Takes a finite number of at least 0. @defaultValue 10 */
  averageUntil?: number
}

/** A cubemap with every field set. */
export interface ResolvedFogCubemap {
  size: number
  texels: ArrayLike<number>
  tint: LinearRgb
  turn: number
  sharpFrom: number
  averageUntil: number
}

/** The defaults of the cubemap's settings, the converted ones of the engines that fixed them:
 *  100 000 and 1 000 centimetres are 1000 and 10 metres. */
const CUBEMAP_DEFAULTS = {
  tint: [1, 1, 1],
  turn: 0,
  sharpFrom: 1000,
  averageUntil: 10,
} as const satisfies Omit<ResolvedFogCubemap, 'size' | 'texels'>

/** The most texels across a face: six faces of that size in half floats, with their levels, are
 *  about 60 MB, which every device holds. */
const CUBEMAP_MAX_SIZE = 1024

/** The levels of a cubemap of `size` texels a face: down to one texel. */
export const cubemapMipCount = (size: number) => Math.floor(Math.log2(size)) + 1

/** The cubemap a declaration is, every field set: the defaults for what it leaves out. */
export function resolveFogCubemap(cube: SceneFogCubemap): ResolvedFogCubemap {
  const d = CUBEMAP_DEFAULTS
  return {
    size: cube.size,
    texels: cube.texels,
    tint: cube.tint ?? d.tint,
    turn: cube.turn ?? d.turn,
    sharpFrom: cube.sharpFrom ?? d.sharpFrom,
    averageUntil: cube.averageUntil ?? d.averageUntil,
  }
}

/** The range of each number of the cubemap besides its picture. */
const CUBEMAP_RANGES = {
  turn: [0, 360],
  sharpFrom: [0, Infinity],
  averageUntil: [0, Infinity],
} as const satisfies Record<string, FogRange>

/** The cubemap's settings by rule, its picture apart (`size`, `texels`: data a host gives, no
 *  setting): their defaults (`CUBEMAP_DEFAULTS`) and the ranges a declaration is checked against,
 *  what the sky's schema publishes (`../../llm/skySchema.ts`). */
export const FOG_CUBEMAP_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Factor the colour read from the cubemap is multiplied by, per channel, at least 0: white
     *  leaves it as it is. Takes an array of 3 finite numbers, each of at least 0. @defaultValue
     *  [1, 1, 1] */
    tint: linearRgbSetting('tint', CUBEMAP_DEFAULTS.tint, atLeast(0)),
    /** Rotation of the cubemap about the vertical, in degrees, from 0 to 360. Takes a number from 0
     *  to 360. @defaultValue 0 */
    turn: numberSetting('turn', CUBEMAP_DEFAULTS.turn, CUBEMAP_RANGES.turn),
    /** Distance from the eye in metres from which a ray reads the cubemap at its sharpest; nearer,
     *  it blends toward the average colour. Takes a finite number of at least 0. @defaultValue
     *  1000 */
    sharpFrom: nonNegativeSetting('sharpFrom', CUBEMAP_DEFAULTS.sharpFrom),
    /** Distance from the eye in metres up to which a ray reads only the average colour of the
     *  cubemap's faces around its direction. Takes a finite number of at least 0. @defaultValue
     *  10 */
    averageUntil: nonNegativeSetting('averageUntil', CUBEMAP_DEFAULTS.averageUntil),
  }))()

/** A cube as data: `size` texels across a face, and its `texels` array. */
type CubeTexels = { readonly size: number; readonly texels: ArrayLike<number> }

/** The cube each texels array was read through into: a cube written again with the same array is
 *  not read through again, and is one cube — what the engine makes of it is kept by it — until it
 *  is given again (`renewCube`). The fog's cubemap and the sky light's (`skyLightCubemap.ts`). */
const cubes = new WeakMap<object, CubeTexels>()

/** The cube of `size` texels a face whose `texels` — of the length that size asks, checked by the
 *  caller — are finite numbers ≥ 0, read through once while the array is the same; none where one
 *  is not. The texels are kept, not copied. */
export function checkedCube(size: number, texels: ArrayLike<number>): CubeTexels | undefined {
  const known = cubes.get(texels)
  if (known) return known
  for (let i = 0; i < texels.length; i++) {
    const value = texels[i]
    if (!isFiniteNumber(value) || value < 0) return undefined
  }
  const cube = { size, texels }
  cubes.set(texels, cube)
  return cube
}

/** `texels`, written in place since they were given, are read through again at their next check:
 *  another cube. */
export const renewCube = (texels: ArrayLike<number>) => void cubes.delete(texels)

/** A cubemap checked: a whole number of texels a face, the faces' numbers finite and ≥ 0 — read
 *  through once while the array is the same (`checkedCube`) —, the colours of three, the distances
 *  and the turn within their ranges. The texels are kept, not copied. */
export function validateFogCubemap(cube: unknown, fog: unknown): SceneFogCubemap {
  const c = objectOf<SceneFogCubemap>(cube, 'cubemap', fog)
  if (!Number.isInteger(c.size) || c.size < 1 || c.size > CUBEMAP_MAX_SIZE)
    refuse(`cubemap.size must be a whole number from 1 to ${CUBEMAP_MAX_SIZE}`, fog)
  const need = 6 * c.size * c.size * 3
  const { texels } = c
  if (!texels || texels.length !== need)
    refuse(`cubemap.texels expects ${need} numbers, six faces of ${c.size}² texels`, fog)
  if (!checkedCube(c.size, texels)) refuse('cubemap.texels expects finite numbers ≥ 0', fog)
  const out: SceneFogCubemap = { size: c.size, texels }
  if (c.tint !== undefined) out.tint = colourOf(c.tint, 'cubemap.tint', fog)
  rangedFields(c, out, CUBEMAP_RANGES, fog, 'cubemap.')
  return out
}

/** The smallest level of the cubemap, the one the fog blends toward with the ray's length: one texel
 *  a face, the mean of the face's texels — what the chain of two-by-two box means down to one texel
 *  holds, for a face whose side is a power of two. Six colours of three numbers, in the faces' order. */
export function faceAverages(cube: Pick<ResolvedFogCubemap, 'size' | 'texels'>): Float32Array {
  const texels = cube.size * cube.size
  const sums = new Float64Array(6 * 3)
  for (let i = 0; i < 6 * texels; i++)
    for (let c = 0; c < 3; c++) sums[Math.floor(i / texels) * 3 + c] += cube.texels[i * 3 + c]
  return Float32Array.from(sums, (sum) => sum / texels)
}
