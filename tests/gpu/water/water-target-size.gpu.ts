// Thin water drawn below its display, at a size whose sides are no multiple of eight: the image lies in the corner of
// targets a few texels wider and taller (`waterTargetSizePage.ts`). No device error, the water drawn, and the image with the
// water is the one without it, dimmed by the water's absorption: each flat part of its colour, the two bars near its right and
// bottom edges where they stand on the dry floor — a read that took the targets for the image would move them — and its
// outermost rows and columns, where the targets' margin would show. So does it after a change of scale that keeps the targets,
// under a fog, whose law gives the floor's colour, laid behind the water or not, and in targets of odd sides.
import { createHash } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { linearToSrgb8, srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { edgeOf, pixelOf } from './shownWater.ts'
import { CASES, VIEWS, TOLERANCE, floorSeen, throughAt } from './waterTargetSizeCases.ts'
import {
  WATER_MASK_PASS,
  WATER_SUN_SHADOW_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import type { Shown } from './waterTargetSizePage.ts'
import type { SunStep } from './waterSunSteps.ts'

interface Result extends PageProofResult {
  dry?: Shown[]
  wet?: Shown[]
  sun?: SunStep[]
}

/** The edges of the two bars in `shown`: the right one on the middle row, the bottom one on the middle column. */
function edgesOf(shown: Shown) {
  const [width, height] = shown.canvas!
  const row = height! >> 1,
    column = width! >> 1
  return [
    edgeOf((k) => pixelOf(shown, column + k, row), width! - column),
    edgeOf((k) => pixelOf(shown, column, row + k), height! - row),
  ]
}

/** What `wet` fails of its case against the dry floor, one line each. */
function failuresOf(wet: Shown, dry: Shown) {
  const failures: string[] = []
  if (wet.failed) return [`${wet.name}: no image: ${wet.failed}`]
  if (!wet.passes.length) failures.push(`${wet.name}: no water pass was encoded`)
  const [width, height] = wet.canvas!
  const expect = (x: number, y: number, want: readonly number[], what: string) => {
    const got = pixelOf(wet, x, y)
    if (got.some((value, i) => Math.abs(value - want[i]!) > TOLERANCE.levels))
      failures.push(`${wet.name}: ${what} (${x}, ${y}) shows ${got}, not ${want}`)
  }
  const kase = CASES[wet.name]!,
    { fog } = kase
  expect(width! >> 1, height! >> 1, floorSeen(kase).map(linearToSrgb8), 'the centre')
  // The outermost pixels show the floor past the bars, dimmed: every one of them is the dry image's, or, under a
  // fog, the pixel's four further in.
  const inward = (at: number, count: number) => Math.min(Math.max(at, 4), count - 5)
  for (const [x, y] of [
    [width! - 1, height! >> 1],
    [width! >> 1, height! - 1],
    [width! - 1, height! - 1],
    [0, height! - 1],
    [width! - 1, 0],
    [0, 0],
  ] as const) {
    const through = throughAt((2 * x + 1 - width!) / height!, (2 * y + 1) / height! - 1)
    expect(
      x,
      y,
      fog
        ? pixelOf(wet, inward(x, width!), inward(y, height!))
        : pixelOf(dry, x, y).map((c, i) => linearToSrgb8(srgbToLinear(c / 255) * through[i]!)),
      'the outermost pixel',
    )
  }
  const stood = edgesOf(dry)
  edgesOf(wet).forEach((edge, axis) => {
    if (Math.abs(edge - stood[axis]!) > TOLERANCE.pixels)
      failures.push(
        `${wet.name}: the ${axis ? 'bottom' : 'right'} bar stands ${edge} pixels from the centre, ${stood[axis]} dry`,
      )
  })
  return failures
}

/** The most a channel of `a` differs from the same of `b`, in display levels. */
const farthest = (a: Shown, b: Shown) =>
  a.pixels!.reduce((most, value, i) => Math.max(most, Math.abs(value - b.pixels![i]!)), 0)

test('thin water drawn at a size that is no multiple of eight lies on its floor to the edges of the image', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'waterTargetSizePage.ts'),
    'waterTargetSize',
    'run',
  )) as Result
  assert.equal(result.unavailable ?? null, null, String(result.unavailable))
  assert.equal(result.error ?? null, null, String(result.error))
  const { dry = [], wet = [] } = result
  assert.deepEqual(
    dry.map(({ name, failed }) => failed ?? name),
    Object.keys(VIEWS),
    'the dry floors',
  )
  const all = [...dry, ...wet]
  const viewOf = (name: string) => CASES[name]?.view ?? (name === 'odd' ? 'odd' : 'corner')
  // The digests: equal from one version of the engine to the next where no pixel moved.
  const digestOf = (pixels: number[] = []) =>
    createHash('sha256').update(Uint8Array.from(pixels)).digest('hex')
  console.log(
    JSON.stringify(all.map(({ pixels, ...said }) => ({ ...said, digest: digestOf(pixels) }))),
  )
  console.log(result.sun?.map((step) => JSON.stringify(step)).join('\n'))
  assert.deepEqual(
    all.flatMap(({ name, errors }) => errors.map((error) => `${name}: ${error}`)),
    [],
    'no device error',
  )
  assert.deepEqual(result.errors, [])
  assert.deepEqual(
    wet.map(({ name }) => name),
    Object.keys(CASES),
  )
  for (const { name, drawn, failed } of all)
    if (!failed) assert.deepEqual(drawn, VIEWS[viewOf(name)].image, name)
  assert.deepEqual(
    wet.flatMap((shown) =>
      failuresOf(
        shown,
        dry.find(({ name }) => name === viewOf(shown.name))!,
      ),
    ),
    [],
  )
  // The scale changed inside the same targets leaves the image a world opened at that scale draws: a size kept from
  // before the change would move it by less than an edge's tolerance.
  const shownAs = (name: string) => wet.find((shown) => shown.name === name)!
  const moved = farthest(shownAs('rescaled'), shownAs('masked'))
  assert.ok(moved <= 1, `the rescaled image is ${moved} levels off the one opened at its scale`)
  sunHolds(result.sun ?? [])
})

/** The pixels a step may lie a display level from the world's first: a dozen, as two draws of one image do. A sun split into two
 *  half-float targets with no filter to read it moved 3,000 by that level. */
const STEADY_PIXELS = 60

/** The steps of the separated sun and the refraction mask (`waterSunSteps.ts`): each turned on and off again gives the image the world
 *  opened with, a filter with no shadow to lay moves none, nor the field shadow's switch where no cascade runs, and the passes
 *  are those the settings of the step ask. */
function sunHolds(steps: readonly SunStep[]) {
  const of = (world: string, step: string) =>
    steps.find((read) => read.world === world && read.step === step)!
  assert.deepEqual(
    steps.flatMap(({ errors }) => errors),
    [],
    'no device error',
  )
  const drew = ({ passes }: SunStep, pass: string) => passes.includes(pass)
  assert.ok(drew(of('default', 'masked'), WATER_MASK_PASS), 'the mask drawn')
  assert.ok(!drew(of('default', 'back'), WATER_MASK_PASS), 'and no more')
  const filtered = of('filtered', 'on')
  assert.ok(drew(filtered, WATER_SUN_SHADOW_PASS), 'the shadow laid on the separated sun')
  assert.ok(filtered.pixels > 0, 'the full trace is seen')
  for (const [world, step] of [
    ['filtered', 'back'],
    ['unshadowed', 'on'],
  ] as const)
    assert.ok(!drew(of(world, step), WATER_SUN_SHADOW_PASS), `${world} ${step}: no sun shadow`)
  for (const read of steps)
    if (read !== filtered)
      assert.ok(
        read.levels <= 1 && read.pixels <= STEADY_PIXELS,
        `${read.world} ${read.step}: ${read.pixels} pixels ${read.levels} levels off the image it opened with`,
      )
}
