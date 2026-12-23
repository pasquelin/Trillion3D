// Thin water drawn below its display, at a size whose sides are no multiple of eight: the image lies in the corner of
// targets a few texels wider and taller (`waterTargetSizePage.ts`). No device error, the water drawn, and the image with the
// water is the one without it, dimmed by the water's absorption: each flat part of its colour, the two bars near its right and
// bottom edges where they stand on the dry floor — a read that took the targets for the image would move them — and its
// outermost rows and columns, where the targets' margin would show. So does it after a change of scale that keeps the targets,
// under a fog, whose law gives the floor's colour, laid behind the water or not, and in targets of odd sides.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { linearToSrgb8, srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { edgeOf, pixelOf } from './shownWater.ts'
import { CASES, VIEWS, TOLERANCE, floorSeen, throughAt } from './waterTargetSizeCases.ts'
import type { Shown } from './waterTargetSizePage.ts'

interface Result extends PageProofResult {
  dry?: Shown[]
  wet?: Shown[]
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
    const [across, down] = [(2 * x + 1 - width!) / height!, (2 * y + 1) / height! - 1],
      through = throughAt(across!, down!)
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
  console.log(JSON.stringify(all.map(({ pixels: _, ...said }) => said)))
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
})
