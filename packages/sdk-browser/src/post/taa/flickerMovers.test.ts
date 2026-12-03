// A mover leaves no flicker behind it (#1598): the flicker measure counts no flicker of a moving
// texel — its change is its motion's — nor spreads one from it to the still texels around, and
// keeps no gradient of it, so the surface it uncovers reads its change against none of the
// mover's. A dark car over a light road, whose arrival flips the sign of the gradient the road
// kept, marked the road beside it as flickering and left that mark behind it. Where every texel is
// still, the measure is the one it was, bit for bit. The measure runs in JavaScript from the
// shipped text, its lanes in lockstep over one tile.
// Mutants, each red here: the swing ungated (`swing[r]=…` without `*still[r]`: the road beside the
// car counts its flicker); the gradient kept (`newGradient` without `*still[r]`: the car's texels
// keep the arrival's gradient); either gated by motion where none moves (by `1 − still`: the still
// field's flicker drops).
import test from 'node:test'
import assert from 'node:assert/strict'
import { LANE_ROWS_GUARANTEED, REJECT_SHADING_OVERSCAN } from './rejectionNetworkWgsl.ts'
import { measureProgramOf } from './rejectionField.fixture.ts'
import { inLockstep, TILE } from './rejectionNetwork.fixture.ts'

const ROWS = LANE_ROWS_GUARANTEED

/** A texel as the measure reads it: its grey level now and in the history (the measurement space,
 *  as `rejectionField.fixture.ts` lays a field), and the gradient its flicker history kept. */
type Texel = { now: number; before: number; gradient: number }

/** The road, steady; the car, dark where the road was, over columns `CAR` — the gradient the road
 *  kept there, of a brightening, the opposite sign of the car's arrival. */
const ROAD: Texel = { now: 0.6, before: 0.6, gradient: 0 }
const CAR: Texel = { now: 0.2, before: 0.6, gradient: 0.3 }
const CAR_FROM = 14,
  CAR_TO = 17
const onCar = (x: number) => x >= CAR_FROM && x <= CAR_TO

type Lane = { blend: number[]; error: number[] }
type Flickers = {
  flickerHeldMeasured: (...args: unknown[]) => Lane
}

/** The cure's two gates taken out of `program`: the measure as it was. */
function ungated(program: string) {
  const swing =
    /(swing\[r\]=\w+\(min\(abs\(pg\),abs\(g\)\)\*flickered\[r\],flickered\[r\]\))\*still\[r\];/
  const gradient = /var newGradient=\((prevGradient\[r\]\*[^;]*\+gradient\[r\])\)\*still\[r\];/
  assert.match(program, swing)
  assert.match(program, gradient)
  return program.replace(swing, '$1;').replace(gradient, 'var newGradient=$1;')
}

const PROGRAM = measureProgramOf('rgba8unorm')
const BEFORE = ungated(PROGRAM)

/** The flicker history `program` writes over the tile whose texel at column `x` is `texelAt(x)`,
 *  the car's columns moving where `moving`, by texel (`x,y`), and the error it hands the
 *  rejection. */
function measure(program: string, texelAt: (x: number) => Texel, moving: boolean) {
  const stored = new Map<string, number[]>()
  const held = (v: number) => Math.min(Math.max(v, 0), TILE - 1)
  const scope = {
    view: {
      params: [0, 0, 0, 0],
      quality: [1, 0, 0, 0],
      preExposure: [1, 1, 0.25, 0.25],
      rates: [0, 1 / 65, 0, 0],
    },
    quadMeasuredLuma: (c: number[]) => texelAt(held(c[0])).now,
    quadMoving: (c: number[]) => (moving && onCar(held(c[0])) ? 255 : 0),
    flickerAt: (_uv: number[], c: number[]) => {
      const t = texelAt(held(c[0]))
      return [t.before, ((1 + t.gradient) * 127) / 255, 0, 0]
    },
    flickerOut: {},
    textureStore: (_t: unknown, p: number[], value: number[]) =>
      void stored.set(`${p[0]},${p[1]}`, [...value]),
  }
  // A lane's rows: the scene in the measurement space (`rejectionField.fixture.ts`), every texel
  // written by the workgroup.
  const lane = (run: Flickers, x: number, row: number) => {
    const pixel = Array.from({ length: ROWS }, (_, r) => [x, row + r])
    const texels = pixel.map(([px]) => texelAt(px))
    const grey = (g: number) => [g, g, g]
    const none = Array<number>(ROWS).fill(0)
    return run.flickerHeldMeasured(
      pixel,
      none,
      texels.map((t) => grey((0.17 * t.now) / (1 - t.now))),
      pixel.map(() => [0, 0, 0, 1]),
      pixel,
      pixel.map(() => true),
      none,
      texels.map((t) => grey(t.now * t.now)),
      texels.map((t) => grey(t.before * t.before)),
    )
  }
  const lanes = inLockstep<Flickers, Lane>(program, ['flickerHeldMeasured'], scope, lane)
  return { stored, errors: lanes.map(({ error }) => error) }
}

/** The texels of the tile's inside, which its workgroup writes, as `x,y`. */
const inside = Array.from({ length: TILE * TILE }, (_, at) => [at % TILE, Math.floor(at / TILE)])
  .filter((p) => p.every((v) => v >= REJECT_SHADING_OVERSCAN && v < TILE - REJECT_SHADING_OVERSCAN))
  .map(([x, y]) => ({ x, key: `${x},${y}` }))

const scene = (x: number) => (onCar(x) ? CAR : ROAD)

test('a car moving over a still road leaves it no flicker, and keeps no gradient of its arrival', () => {
  const was = measure(BEFORE, scene, true),
    is = measure(PROGRAM, scene, true)
  // The stored words: the gradient (signed, about 127/255) and the count.
  const gradient = (key: string, of: Map<string, number[]>) => (of.get(key)![1] * 255) / 127 - 1
  const count = (key: string, of: Map<string, number[]>) => of.get(key)![3]
  const marked = inside.filter(({ x, key }) => !onCar(x) && count(key, was.stored) > 0)
  assert.ok(marked.length > 0, 'the road beside the car was marked as flickering')
  for (const { x, key } of inside)
    if (onCar(x)) {
      assert.ok(Math.abs(gradient(key, was.stored)) > 0.01, `${key}: the arrival's gradient`)
      assert.ok(Math.abs(gradient(key, is.stored)) < 1e-6, `${key}: the car keeps no gradient`)
    } else assert.equal(count(key, is.stored), 0, `${key}: the road counts no flicker`)
})

test('where every texel is still the measure is the one it was, bit for bit', () => {
  const was = measure(BEFORE, scene, false),
    is = measure(PROGRAM, scene, false)
  assert.deepEqual([...is.stored], [...was.stored])
  assert.deepEqual(is.errors, was.errors)
  // A still surface whose gradient flips flickers as it did.
  assert.ok(
    inside.some(({ key }) => is.stored.get(key)![3] > 0),
    'the flicker is still counted',
  )
})
