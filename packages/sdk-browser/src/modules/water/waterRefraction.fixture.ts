// The thin water's volume run over a flat bed, for the tests of where it shows what lies behind it (`waterRefraction.test.ts`): the
// uniforms the engine writes of a camera, the depth its copy holds, and where Snell's law bends the ray by the angles alone.
import assert from 'node:assert/strict'
import { viewProj } from '../../frame/backend/helpers.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { clipPixelX, clipPixelY } from '../../../../math/src/projection/clip.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { waterCamera, waterWords } from './waterCamera.fixture.ts'
import { WATER_VOLUME_WGSL } from './waterVolumeWgsl.ts'

/** The water's index. */
const IOR = 1.33
/** The shift the gather's place takes, in texels of the copy. */
const SHIFT = 0.5 / 256
type Vec = readonly number[]
const dot = (a: Vec, b: Vec) => a.reduce((sum, value, i) => sum + value * b[i]!, 0)
const along = (from: Vec, by: Vec, t: number) => from.map((value, i) => value + by[i]! * t)
const unit = (v: Vec) => v.map((c) => c / Math.sqrt(dot(v, v)))

export interface Shot {
  depth: number
  /** How far down the camera looks, in degrees. */
  pitch: number
  ior?: number
  /** How far the normal leans, in degrees, and to where about the vertical: 0 to the image's right, 90 toward the eye. */
  lean?: number
  turn?: number
  display?: readonly [number, number]
  scale?: number
  factor?: number
  flat?: boolean
  /** The place of the pixel in the image. */
  at?: Vec
  /** A nearer object over the whole copy but the pixel itself. */
  hidden?: boolean
  /** The bed stands only from this column of the copy on: nothing lies behind the water before it. */
  bedFrom?: number
  /** An object before the water hides the copy from this column on. */
  hiddenFrom?: number
  /** A pole standing through the water, facing the camera: its place on the bed (x, z), how much farther right each metre up takes it,
   *  its half width and how high above the water it ends, metres. */
  pole?: { x: number; z: number; lean: number; half: number; top: number }
  /** Another one hides it before this column. */
  hiddenBefore?: number
  /** The share of the light the surface reflects, and the water's reflection technique (`WATER_REFLECTION_CODE`). */
  fresnel?: number
  reflection?: number
}

/** The place of the image the world point `point` falls on, as a fraction of it. */
function placeOf(point: Vec) {
  const [x, y, , w] = [0, 1, 2, 3].map((row) =>
    [...point, 1].reduce((sum, value, i) => sum + value * viewProj[i * 4 + row]!, 0),
  )
  return [clipPixelX(x!, w!, 1), clipPixelY(y!, w!, 1)]
}

/** What the volume makes of `shot`: the pixels of the display the bed is read from its place without the water by, those
 *  Snell's law gives, and the water's path in centimetres with that of the law. */
export function seen(shot: Shot) {
  const { depth, ior = IOR, display = [640, 360], scale = 1, factor = 1 } = shot,
    [lean, turn] = [shot.lean ?? 0, shot.turn ?? 0].map((degrees) => degrees * DEG2RAD),
    camera = waterCamera(shot.pitch, display, shot.flat),
    at = shot.at ?? [0.5, 0.5]
  const size = display.map((side) => side * scale) as [number, number]
  const { water, copy } = waterWords(camera, size, factor),
    { depthRow, scene } = water

  // The ray of the image's place `uv`, and where it meets the height `y`.
  const { world, projection, eye } = camera
  const axis = (column: number) => [...world.subarray(column * 4, column * 4 + 3)]
  const rayOf = (uv: Vec) => {
    const [x, y] = [(uv[0]! * 2 - 1) / projection[0]!, (1 - uv[1]! * 2) / projection[5]!],
      across = along(along([0, 0, 0], axis(0), x), axis(1), y),
      back = axis(2)
    return shot.flat
      ? { from: along([...eye], across, 1), by: back.map((c) => -c) }
      : { from: [...eye], by: unit(along(across, back, -1)) }
  }
  const meets = (uv: Vec, y: number) => {
    const { from, by } = rayOf(uv)
    return along(from, by, (y - from[1]!) / by[1]!)
  }
  /** Where the ray along `by` from `from` meets the pole, if it does. */
  const poleOn = ({ from, by }: { from: Vec; by: Vec }) => {
    if (!shot.pole) return undefined
    const { x, z, lean, half, top } = shot.pole,
      far = (z - from[2]!) / by[2]!,
      point = along(from, by, far),
      middle = x + lean * (point[1]! + depth)
    const met =
      far > 0 && Math.abs(point[0]! - middle) < half && point[1]! < top && point[1]! > -depth
    return met ? point : undefined
  }
  const poleAt = (uv: Vec) => poleOn(rayOf(uv))
  const sceneAt = (uv: Vec) => poleAt(uv) ?? meets(uv, -depth)
  const depthOf = (point: Vec) => dot(depthRow, [...point, 1])
  const P = meets(at, 0),
    toEye = rayOf(at).by.map((c) => -c),
    tilt = Math.sin(lean!),
    N = [tilt * Math.cos(turn!), Math.cos(lean!), tilt * Math.sin(turn!)]

  // The surface's depth across the pixel, as the fragment's derivatives give it.
  const slope = maxOf(
    [0, 1].map((axis) => {
      const beside = at.map((c, i) => c + (i === axis ? 1 / size[i]! : 0))
      return Math.abs(depthOf(meets(beside, 0)) - depthOf(P))
    }),
  )
  const places: number[][] = [],
    waterDepth = {},
    waterColor = {}
  let shown: number[] = []
  const { waterVolume } = shaderRun<{
    waterVolume: (...args: unknown[]) => { depth: number; luminance: number[] }
  }>(WATER_VOLUME_WGSL, ['waterVolume'], {
    uni: {
      viewProj: new Mat([...viewProj]),
      clipW: [3, 7, 11, 15].map((i) => viewProj[i]!),
      viewport: size,
      preExposure: 1,
    },
    water: { ...water, modes: [shot.reflection ?? 0, 0, 0, factor] },
    ...{ waterDepth, waterColor, waterMask: {}, waterPoint: null },
    textureGather: (channel: number, from: object, __: unknown, uv: number[]) => {
      if (from !== waterDepth && from !== waterColor) return [1, 1, 1, 1]
      const [x, y] = uv.map((c, i) => Math.floor(c * copy[i]! - 0.5)) as [number, number]
      const texels = [
        [x, y + 1],
        [x + 1, y + 1],
        [x + 1, y],
        [x, y],
      ]
      const placeOfTexel = (texel: Vec) => texel.map((c, i) => ((c + 0.5) * factor) / size[i]!)
      if (from === waterColor) {
        shown = uv
        // What the copy shows: its light, how much of it is the pole's, and the pole's above the water.
        return texels.map((texel) => {
          const pole = poleAt(placeOfTexel(texel))
          return channel === 0 || (pole && (channel === 1 || pole[1]! > 0)) ? 1 : 0
        })
      }
      places.push(uv)
      if (shot.hidden && places.length > 1) return Array(4).fill(depthOf(P) - 1)
      return texels.map((texel) =>
        texel[0]! >= (shot.hiddenFrom ?? Infinity) || texel[0]! < (shot.hiddenBefore ?? -Infinity)
          ? depthOf(P) - 1
          : texel[0]! < (shot.bedFrom ?? -Infinity)
            ? 1e30
            : depthOf(sceneAt(placeOfTexel(texel))),
      )
    },
  })
  const none = [0, 0, 0],
    light = { illuminance: none, toward: N, shadow: 1, color: none },
    pixel = { position: [...at.map((c, i) => c * size[i]!), 0.5, 1], view: P }
  const out = waterVolume(
    ...[pixel, depthOf(P), slope, N, toEye, 0.5, ior],
    ...[none, none, 0, [1, 1, 1], light, none, Array(3).fill(shot.fresnel ?? 0), 1, false],
  )
  const read = shown.map((c, i) => (c / scene[2 + i]! - SHIFT) / scene[i]!)

  // Snell's law by angles: in the plane of the eye's ray and the normal, the angle to the normal shrinks.
  const cosine = dot(toEye, N),
    side = along(N, toEye, -1 / Math.max(cosine, 1e-9)).map((c) => c * cosine),
    lies = Math.sqrt(dot(side, side)),
    refracted = Math.asin(Math.sin(Math.acos(Math.min(cosine, 1))) / ior)
  const ray = along(
    N.map((c) => -c * Math.cos(refracted)),
    side,
    lies > 1e-9 ? Math.sin(refracted) / lies : 0,
  )
  const length = -depth / ray[1]!,
    want = placeOf(along(P, ray, length))
  const pixels = (uv: Vec) => uv.map((c, i) => (c - at[i]!) * display[i]!)
  const to = along(meets(read, -depth), P, -1)
  return {
    ...{ got: pixels(read), want: pixels(want), path: out.depth, length: length * 100 },
    ...{ read, reads: places.length, light: out.luminance[0]! },
    /** How much of what is shown is the pole, and its part above the water; whether the pole stands there before the water;
     *  whether the ray Snell's law bends meets it. */
    pole: out.luminance[1]!,
    above: out.luminance[2]!,
    covered: (poleAt(at)?.[1] ?? -1) > 0,
    meets: poleOn({ from: P, by: ray }) !== undefined,
    /** The way from the surface to the bed where it is read, in centimetres. */
    way: Math.sqrt(dot(to, to)) * 100,
  }
}

/** Holds the bed read in `shot` to Snell's law, by half a pixel of the display; returns where it is read. */
export function holds(shot: Shot) {
  const { got, want, path, length } = seen(shot),
    said = JSON.stringify(shot)
  const off = Math.hypot(got[0]! - want[0]!, got[1]! - want[1]!)
  assert.ok(off < 0.5, `read ${got} pixels away, not ${want}: ${said}`)
  assert.ok(Math.abs(path / length - 1) < 0.01, `a path of ${path} cm, not ${length}: ${said}`)
  return got
}
