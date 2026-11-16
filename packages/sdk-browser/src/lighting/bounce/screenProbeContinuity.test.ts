// No probe grid in the image (`probesWgsl.ts`, `spInterpolation`; `integrateWgsl.ts`, `spPickProbes`, `spHandOver`): a pixel reads its
// four probes as they stand, no draw nor jitter a history averaged, and its light is continuous wherever its surface is — across every
// tile's border, at a crease where some of its probes stand on the other surface, where a corner's probe gives way to an adaptive one,
// where its weights fall under the minimum. Run on the shipped text over a 64 × 64 image of tiles of 16, its probes at their tiles'
// corners.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from './screen/integratePassWgsl.ts'

const code = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)

type Picked = { atlas: number[][]; weights: number[]; valid: boolean; estimated: boolean }
type Probe = { P: number[]; depth: number; N: number[]; speed: number }
type Surface = { P: number[]; N: number[] }
type Run = { spPickProbes: (pixel: number[], s: object, depth: number) => Picked }

const SP = {
  size: [64, 64, 16, 0],
  grid: [4, 4, 4, 0],
  mode: [0, 0, 0, 0],
  weights: [-10000, -1000, 0.005, 10],
  foliage: [0, 0, -2500, 0],
}

/** The pick over the uniform probes `probeOf(tile)`, the adaptive one `adaptiveOf(tile)` gives a tile (none unless named); every probe
 *  on the pixel's surface as the image shows it, the image's normal the shading one. */
function picker(
  probeOf: (tile: number[]) => Probe,
  adaptiveOf: (tile: number[]) => number[] | undefined = () => undefined,
) {
  return shaderRun<Run>(code, ['spPickProbes'], {
    sp: SP,
    spTileJitter: () => [0, 0],
    spCornerProbe: probeOf,
    spEyeNormal: (_pixel: unknown, _P: unknown, _z: unknown, N: number[]) => N,
    spAdaptiveCorner: (tile: number[]) => {
      const place = adaptiveOf(tile)
      return place
        ? { place, weight: [1, 1], found: true }
        : { place: tile, weight: [0, 0], found: false }
    },
    spProbeOnSurface: () => true,
  })
}

/** The light a pixel reads: its picked probes' values `valueOf(place)` by their weights. */
function readOf(
  run: Run,
  surfaceOf: (pixel: number[]) => Surface,
  valueOf: (at: number[]) => number,
) {
  return (pixel: number[]) => {
    const { P, N } = surfaceOf(pixel)
    const s = { lit: true, P, N, z: 0.1, hair: false, foliage: false, backface: false }
    const picked = run.spPickProbes(pixel, s, 10)
    assert.ok(picked.valid, `${pixel}`)
    return picked.weights.reduce((sum, w, k) => sum + w * valueOf(picked.atlas[k]!), 0)
  }
}

/** A flat wall facing the eye: a pixel's point, and a probe's at its tile's corner. */
const wall = (pixel: number[]): Surface => ({ P: [pixel[0]!, pixel[1]!, 0], N: [0, 0, 1] })
const wallProbe = (tile: number[]): Probe => ({
  P: [16 * tile[0]!, 16 * tile[1]!, 0],
  depth: 10,
  N: [0, 0, 1],
  speed: 0,
})
/** A smooth gradient of the probes' light along the wall. */
const gradient = (at: number[]) => 0.2 + 0.05 * at[0]! + 0.03 * at[1]!

/** The steps of `read` along the row `y` from the pixel 0 to the probes' last column (48), each less the one a pixel makes inside a
 *  tile of the gradient `slope` over a tile. */
function stepsAlong(read: (pixel: number[]) => number, y: number, slope: number) {
  const off: number[] = []
  for (let x = 0; x < 48; x++) off.push(read([x + 1, y]) - read([x, y]) - slope / 16)
  return off
}

test('a flat wall lit by a smooth gradient of probes reads it with no step at a tile’s border: each pixel’s step the same', () => {
  const read = readOf(picker(wallProbe), wall, gradient)
  for (const y of [3, 16, 27, 40]) {
    const off = stepsAlong(read, y, 0.05)
    const worst = Math.max(...off.map(Math.abs))
    assert.ok(worst < 1e-9, `row ${y}: a step off by ${worst}`)
  }
  // Down a column too, and the light at a probe's own pixel is that probe's.
  for (let y = 0; y < 48; y++) {
    const step = read([20, y + 1]) - read([20, y])
    assert.ok(Math.abs(step - 0.03 / 16) < 1e-9, `column 20, row ${y}: ${step}`)
  }
  assert.ok(Math.abs(read([32, 16]) - gradient([2, 1])) < 1e-12)
})

test('at a wall’s foot on the floor each side reads its own probes, continuous to the crease and across every tile’s border', () => {
  // The floor from row 24 down, facing up; the wall above it, facing the eye, both meeting at row 24. The probes of rows 0 and 16 stand
  // on the wall, those of rows 32 and 48 on the floor; the wall's light is one and more, the floor's under a half.
  const surface = (pixel: number[]): Surface =>
    pixel[1]! >= 24
      ? { P: [pixel[0]!, 0, pixel[1]!], N: [0, 1, 0] }
      : { P: [pixel[0]!, 24 - pixel[1]!, 24], N: [0, 0, -1] }
  const probe = (tile: number[]): Probe => ({
    ...surface([16 * tile[0]!, 16 * tile[1]!]),
    depth: 10,
    speed: 0,
  })
  const onWall = (at: number[]) => at[1]! < 2
  const light = (at: number[]) => (onWall(at) ? 1 : 0.3) + 0.02 * at[0]!
  const read = readOf(picker(probe), surface, light)
  for (let y = 0; y < 64; y++) {
    const own = y >= 24 ? 0.3 : 1
    for (let x = 0; x < 64; x++) {
      const expected = own + (0.02 * Math.min(x, 48)) / 16
      const got = read([x, y])
      assert.ok(Math.abs(got - expected) < 1e-9, `(${x}, ${y}): ${got}, its surface's ${expected}`)
    }
  }
  // The rows each side of the crease, which the tile's row of probes straddles: no step at the borders.
  for (const y of [23, 24, 31])
    assert.ok(Math.max(...stepsAlong(read, y, 0.02).map(Math.abs)) < 1e-9, `row ${y}`)
})

test('a corner’s probe off the wall gives way to its tile’s adaptive probe at the corner’s own place: no step where the pixels leave that tile', () => {
  // The uniform probe of the tile (2, 1) stands half a depth in front of the wall (a pole); the tile holds an adaptive probe on the wall,
  // whose light is the gradient's there. Read at the corner's place, the wall reads the gradient as if the pole were not there — up to
  // the column 48, where the pixels' four leave the tile (2, 1).
  const pole = (tile: number[]): Probe =>
    tile[0] === 2 && tile[1] === 1 ? { ...wallProbe(tile), P: [32, 16, 5] } : wallProbe(tile)
  const ADAPTIVE = [9, 9]
  const run = picker(pole, (tile) => (tile[0] === 2 && tile[1] === 1 ? ADAPTIVE : undefined))
  const light = (at: number[]) =>
    at[0] === ADAPTIVE[0] && at[1] === ADAPTIVE[1] ? gradient([2, 1]) : gradient(at)
  const read = readOf(run, wall, light)
  for (const y of [8, 16, 20, 31]) {
    const worst = Math.max(...stepsAlong(read, y, 0.05).map(Math.abs))
    assert.ok(worst < 1e-9, `row ${y}: a step off by ${worst}`)
  }
})

/** The light of a pixel whose four uniform probes weigh `w` by plane and place (`fallback` by the gentler plane, `near` by place alone,
 *  `blend` the place), the adaptive probe `adaptive` in the first corner's tile where named; the values by atlas place `valueOf`. */
function weighed(
  weights: { w: number[]; fallback: number[]; near: number[]; blend: number[] },
  valueOf: (at: number[]) => number,
  adaptive?: number[],
) {
  const run = shaderRun<Run>(code, ['spPickProbes'], {
    sp: SP,
    spInterpolation: () => ({ ...weights, tile: [0, 0] }),
    spEyeNormal: () => [0, 0, 1],
    spAdaptiveCorner: (tile: number[]) =>
      adaptive && tile[0] === 0 && tile[1] === 0
        ? { place: adaptive, weight: [1, 1], found: true }
        : { place: tile, weight: [0, 0], found: false },
    spProbeOnSurface: () => true,
  })
  const s = { lit: true, P: [0, 0, 0], N: [0, 0, 1], z: 0.1, hair: false, foliage: false }
  const picked = run.spPickProbes([3, 3], s, 10)
  return picked.weights.reduce((sum, w, k) => sum + w * valueOf(picked.atlas[k]!), 0)
}

test('as a pixel’s weights fall under the minimum it is handed over to the gentler plane’s: no step at the threshold', () => {
  // The first corner's probe (light 1) alone on the plane, its weight falling from 0.03 to none; the second's (light 0) the gentler
  // plane's alone. Over twice the minimum it is read whole; under, the gentler plane's takes the share it leaves.
  const value = (at: number[]) => (at[0] === 0 && at[1] === 0 ? 1 : 0)
  let last = 1
  for (let k = 60; k >= 0; k--) {
    const t = k * 0.0005
    const got = weighed(
      { w: [t, 0, 0, 0], fallback: [0, 1, 0, 0], near: [1, 1, 1, 1], blend: [1, 1, 1, 1] },
      value,
    )
    assert.ok(Math.abs(got - Math.min(t / 0.02, 1)) < 1e-9, `weight ${t}: ${got}`)
    assert.ok(Math.abs(got - last) <= 0.0005 / 0.02 + 1e-9, `weight ${t}: a step from ${last}`)
    last = got
  }
})

test('a corner’s probe leaving the plane hands its place to the adaptive probe as it goes: no step where its weight crosses the minimum', () => {
  // The first corner's uniform probe (light 0) by the plane from 0.02 to none, the other three on it (light a half); the corner's tile
  // holds an adaptive probe on the plane (light 1).
  const ADAPTIVE = [9, 9]
  const value = (at: number[]) =>
    at[0] === ADAPTIVE[0] && at[1] === ADAPTIVE[1] ? 1 : at[0] === 0 && at[1] === 0 ? 0 : 0.5
  let last: number | undefined
  let worst = 0
  for (let k = 200; k >= 0; k--) {
    const plane = k * 0.0001
    const got = weighed(
      {
        w: [0.25 * plane, 0.25, 0.25, 0.25],
        fallback: [0.25 * plane, 0.25, 0.25, 0.25],
        near: [0.25, 0.25, 0.25, 0.25],
        blend: [0.25, 0.25, 0.25, 0.25],
      },
      value,
      ADAPTIVE,
    )
    if (last !== undefined) worst = Math.max(worst, Math.abs(got - last))
    last = got
  }
  assert.ok(worst < 0.005, `the largest step ${worst}`)
  assert.ok(Math.abs(last! - 0.625) < 1e-9, `the adaptive probe whole at none: ${last}`)
})
