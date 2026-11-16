// A moving texel keeps the gradient its flicker history kept, as the reference keeps it: motion
// drops only the total and the count it held, and its error. Its own swing counts and spreads by
// the 3×3 maxima as a still texel's does, so where it held no totals, motion changes no word of the
// history it writes. The measure runs in JavaScript from the shipped text, its lanes in lockstep
// over one tile.
// Mutants, each red here: the gradient gated by motion (`newGradient` times `still[r]`: the car keeps
// none); the swing gated by motion (`swing[r]` times `still[r]`: the road beside the car counts none
// of its flicker); the held totals kept where the texel moves (`prev[r].z`, `prev[r].w` without
// `still[r]`); the error kept where it moves (`error` without `still[r]`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { LANE_ROWS_GUARANTEED, REJECT_SHADING_OVERSCAN } from './rejectionNetworkWgsl.ts'
import { measureProgramOf } from './rejectionField.fixture.ts'
import { inLockstep, TILE } from './rejectionNetwork.fixture.ts'

const ROWS = LANE_ROWS_GUARANTEED

/** A texel as the measure reads it: its grey level now and in the history (the measurement space,
 *  as `rejectionField.fixture.ts` lays a field), and its flicker history: the gradient it kept, its
 *  total, and its count of flickers. */
type Texel = { now: number; before: number; gradient: number; total: number; count: number }

/** The flickers the count's word holds over its whole range. */
const COUNT_RANGE = 20

/** The road, steady, its flicker history empty. */
const ROAD: Texel = { now: 0.6, before: 0.6, gradient: 0, total: 0, count: 0 }
/** A dark car over columns `CAR`, steady, whose history kept a gradient and counted twelve flickers,
 *  swings of a sixtieth. */
const PARKED: Texel = { now: 0.2, before: 0.2, gradient: 0.3, total: 0.2, count: 12 }
/** The car arriving where the road was — the gradient the road kept there, of a brightening, the
 *  opposite sign of the car's arrival. */
const ARRIVING: Texel = { now: 0.2, before: 0.6, gradient: 0.3, total: 0, count: 0 }
const CAR_FROM = 14,
  CAR_TO = 17
const onCar = (x: number) => x >= CAR_FROM && x <= CAR_TO

type Lane = { blend: number[]; error: number[] }
type Flickers = {
  flickerHeldMeasured: (...args: unknown[]) => Lane
}

const PROGRAM = measureProgramOf('rgba8unorm')

/** The flicker history `program` writes over the tile whose texel at column `x` is `texelAt(x)`,
 *  the car's columns moving where `moving`, and the error it hands the rejection, both by texel
 *  (`x,y`). */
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
      return [t.before, ((1 + t.gradient) * 127) / 255, t.total, t.count / COUNT_RANGE]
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
    const { error } = run.flickerHeldMeasured(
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
    return { x, row, error }
  }
  const errors = new Map<string, number>()
  for (const { x, row, error } of inLockstep(program, ['flickerHeldMeasured'], scope, lane))
    error.forEach((e, r) => errors.set(`${x},${row + r}`, e))
  return { stored, errors }
}

/** The texels of the tile's inside, which its workgroup writes, as `x,y`. */
const inside = Array.from({ length: TILE * TILE }, (_, at) => [at % TILE, Math.floor(at / TILE)])
  .filter((p) => p.every((v) => v >= REJECT_SHADING_OVERSCAN && v < TILE - REJECT_SHADING_OVERSCAN))
  .map(([x, y]) => ({ x, key: `${x},${y}` }))

/** The gradient a stored word keeps (`127 + 127·g` in 255ths). */
const gradientOf = (word: number) => (word * 255) / 127 - 1

test('a moving texel keeps the gradient its history kept, faded as a still one’s, and drops the total and count it held; its error is none', () => {
  const scene = (x: number) => (onCar(x) ? PARKED : ROAD)
  const still = measure(PROGRAM, scene, false),
    moving = measure(PROGRAM, scene, true)
  for (const { x, key } of inside) {
    if (!onCar(x)) continue
    const [, kept, total, count] = moving.stored.get(key)!
    const [, keptStill, totalStill, countStill] = still.stored.get(key)!
    assert.equal(kept, keptStill, `${key}: the gradient kept as a still texel keeps it`)
    assert.ok(
      Math.abs(gradientOf(kept) - 0.95 * PARKED.gradient) < 1e-4,
      `${key}: faded by a twentieth (${gradientOf(kept)})`,
    )
    assert.equal(total, 0, `${key}: no total`)
    assert.equal(count, 0, `${key}: no count`)
    assert.ok(totalStill > 0 && countStill > 0, `${key}: a still texel keeps them, faded`)
    assert.equal(moving.errors.get(key), 0, `${key}: no error where it moves`)
    assert.ok(still.errors.get(key)! > 0, `${key}: a still texel's error`)
  }
})

test('a moving texel’s flicker counts and spreads as a still one’s: where it held no totals, motion changes no word of the history it writes', () => {
  const scene = (x: number) => (onCar(x) ? ARRIVING : ROAD)
  const still = measure(PROGRAM, scene, false),
    moving = measure(PROGRAM, scene, true)
  assert.deepEqual([...moving.stored], [...still.stored])
  // The car's arrival flips the sign of the gradient the road kept there: a flicker, which the 3×3
  // maxima spread over the road beside it.
  assert.ok(
    inside.some(({ x, key }) => !onCar(x) && moving.stored.get(key)![3] > 0),
    'the road beside the car counts its flicker',
  )
  for (const { x, key } of inside)
    if (onCar(x)) {
      const kept = gradientOf(moving.stored.get(key)![1])
      assert.ok(Math.abs(kept) > 0.01, `${key}: the car keeps a gradient (${kept})`)
      assert.equal(moving.errors.get(key), 0, `${key}: no error where it moves`)
    }
})
