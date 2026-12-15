// The near blades coming and going (`seedWgsl.ts`, its twin `seed.ts`): a near blade near its
// level's share (`BladeSeed.fade` above 0) is placed in a fourth range, drawn with a coverage cut by
// the blue noise (`bladeWgsl.ts`), its tint's top byte that coverage; every other blade keeps its
// range and its record to the bit. The programs stay valid WGSL.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import {
  BLADE_ARGS_WGSL,
  BLADE_ARGS_WORDS,
  BLADE_COUNTERS,
  BLADE_DITHER_RANGE,
  BLADE_LOD_VERTICES,
  BLADE_NO_RECORD,
  BLADE_SEED_WGSL,
  bladeDitherPlaceWgsl,
  bladeDrawArgsOffset,
} from './seedWgsl.ts'
import { BLADE_DRAW_WGSL } from './bladeWgsl.ts'
import {
  bladeDitherPlace,
  bladeDithers,
  bladeLeaf,
  bladeLevelSeed,
  bladePlace,
  bladeSeedValues,
  bladeTint,
  ringRadius,
  type BladeSeed,
  type BladeSeedValues,
} from './seed.ts'
import { meadowAround, SEED, valuesAt, variety, view } from './seed.fixture.ts'

const EYE: [number, number, number] = [500.3, 1.7, 500.6]
const values = () =>
  bladeSeedValues(variety(), 1, SEED, view(EYE, [1, -0.2, 0.3], 600, { lift: EYE[1] }), [0, 0])!

/** Every blade within `reach` of the eye, with its level. */
function near(uni: BladeSeedValues, reach: number) {
  const ground = meadowAround(EYE[0], EYE[2]),
    out: { s: BladeSeed; k: number }[] = []
  for (let k = -uni.fine; k <= 0; k++) {
    const size = uni.cell * 2 ** k,
      half = Math.min(reach, k < 0 ? ringRadius(uni, k) : reach) + 2 * size
    for (let z = Math.floor((EYE[2] - half) / size); z <= Math.floor((EYE[2] + half) / size); z++)
      for (let x = Math.floor((EYE[0] - half) / size); x <= Math.floor((EYE[0] + half) / size); x++)
        if (bladeLeaf(uni, x, z, k)) {
          const s = bladeLevelSeed(uni, ground, x, z, k)
          if (s.kept && s.distance < reach) out.push({ s, k })
        }
  }
  return out
}

const NO_SURFACES = { depth: () => 0, albedo: () => [0, 0, 0] }

test('a near blade coming in is dithered, its coverage in its tint; the full ones and the variety’s own are not', () => {
  const uni = values()
  assert.ok(uni.fine > 0)
  let dithered = 0,
    full = 0
  for (const { s, k } of near(uni, uni.nearEnd)) {
    const dithers = bladeDithers(uni, s)
    assert.equal(dithers, s.fade > 0, `a blade of level ${k} of fade ${s.fade}`)
    if (k === 0) assert.equal(s.fade, 0, 'a blade of the variety’s own never fades in near')
    const tint = bladeTint(uni, s, NO_SURFACES)
    // The tint is the record's either way, to the bit: in the fourth range its top byte is read as
    // the share the blade is not yet drawn by.
    assert.equal(tint >>> 24, Math.trunc(Math.min(Math.max(s.fade, 0), 1) * 255 + 0.5))
    if (dithers) dithered++
    else full++
  }
  assert.ok(dithered > 100 && full > 100, `${dithered} dithered, ${full} full`)
})

test('the fourth range takes the dithered blades from its base; past its room, the blade’s own range as before', () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // Rooms of 2, 1 and 2 blades, then 2 for the dithered ones.
  uni.ranges.splice(0, 4, 0, 2, 3, 5)
  uni.ditherEnd = 7
  const run = (counters: number[]) =>
    shaderRun<{ bladeDitherPlace(range: number): number }>(
      wgslModule(bladeDitherPlaceWgsl),
      ['bladeDitherPlace'],
      { uni, counters },
    )
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const placed: number[] = []
  for (const range of [0, 2, 0, 1]) {
    const place = bladeDitherPlace(uni, twin, range)
    assert.equal(run(shader).bladeDitherPlace(range), place)
    placed.push(place)
  }
  assert.deepEqual(shader, twin)
  // Two in the fourth room, then range 0's own room, then range 1's.
  assert.deepEqual(placed, [5, 6, 0, 2])
  assert.deepEqual(twin, [0, 1, 1, 0, 4, 0])
  // A normal blade's place is as before.
  const counters = [0, 0, 0, 0, 0, 0]
  assert.equal(bladePlace(uni, counters, 2, 3), 3)
  assert.equal(BLADE_DITHER_RANGE, 3)
  assert.equal(bladeDitherPlace(uni, [0, 2, 1, 2, 2, 0], 0), BLADE_NO_RECORD, 'every room full')
})

test('the fourth room: half the near rings’ room past the three, none without near rings', () => {
  const uni = values()
  const nearRoom = uni.ranges[3] - (4 / 3) * uni.ranges[2]
  assert.ok(nearRoom > 0)
  assert.equal(uni.ditherEnd - uni.ranges[3], Math.ceil(nearRoom / 2 / 4096) * 4096)
  // The dithered blades of the whole near zone, every way about the eye, fit in it.
  const dithered = near(uni, uni.nearEnd).filter(({ s }) => bladeDithers(uni, s)).length
  assert.ok(dithered <= uni.ditherEnd - uni.ranges[3], `${dithered} dithered`)
  const high = bladeSeedValues(
    variety(),
    1,
    SEED,
    view([500, 40, 500], [1, -0.2, 0.3], 600, { lift: 40 }),
    [0, 0],
  )!
  assert.equal(high.fine, 0)
  assert.equal(high.ditherEnd, high.ranges[3])
})

test('the fourth draw: 13 vertices, its blades no more than its room', () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  uni.ranges.splice(0, 4, 0, 2, 3, 5)
  uni.ditherEnd = 7
  const args = new Array<number>(BLADE_ARGS_WORDS).fill(0)
  const run = shaderRun<{ bladeDrawArgs(): void }>(BLADE_ARGS_WGSL, ['bladeDrawArgs'], {
    uni,
    counters: [0, 5, 1, 9, 9, 0],
    args,
  })
  run.bladeDrawArgs()
  const at = (r: number) => bladeDrawArgsOffset(r) / 4
  assert.deepEqual(args.slice(at(0), at(0) + 4), [BLADE_LOD_VERTICES[0], 2, 0, 0])
  assert.deepEqual(args.slice(at(2), at(2) + 4), [BLADE_LOD_VERTICES[2], 2, 0, 0])
  assert.deepEqual(args.slice(at(3), at(3) + 4), [BLADE_LOD_VERTICES[0], 2, 0, 0])
  // The fifth: none of the surplus in the nearest's room, its own blades filling it.
  assert.deepEqual(args.slice(at(4), at(4) + 4), [BLADE_LOD_VERTICES[0], 0, 0, 0])
  assert.equal(BLADE_ARGS_WORDS, 3 + 4 * 5)
})

test('the seeding, its arguments and the raster are valid WGSL (naga, where installed)', (t) => {
  const naga = spawnSync('naga', ['--version'])
  if (naga.error) return t.skip('naga is not installed')
  const dir = mkdtempSync(join(tmpdir(), 'blades-dither-'))
  try {
    for (const [name, text] of [
      ['seed', BLADE_SEED_WGSL],
      ['args', BLADE_ARGS_WGSL],
      ['draw', BLADE_DRAW_WGSL],
    ] as const) {
      const file = join(dir, `${name}.wgsl`)
      writeFileSync(file, text)
      const run = spawnSync('naga', [file], { encoding: 'utf8' })
      assert.equal(run.status, 0, `${name}: ${run.stderr}`)
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})
