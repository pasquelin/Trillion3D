// The motion the water's pass writes for a texel that shows the bed (`waterBedMotionWgsl.ts`): from where the last image drew the very
// point of the bed the texel shows now, the ripple's lean and the camera's move both told, by Snell's law alone. The water's
// surface keeps its own vector everywhere else, and wherever nothing moved.
// Mutants, each red here: the slide left out or taken the other way; a bed half as deep, or as deep as under the texel; the slide
// divided by the bed's own depth; the last image's eye taken for this one's; the jitters' difference left out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { type BedView, bedMotion, bedSeen, IOR, pixelShowing } from './waterBedMotion.fixture.ts'

const DEPTH = 0.5
const TEXEL = [16, 14]
const CENTRE = TEXEL.map((c) => c + 0.5)
/** The most the vector may be off, render pixels. */
const NEAR = 0.01
/** And where the bed moves by itself: its own vector is told at the texel the way ends in, not between two. */
const NEAR_MOVING = 0.02

const DOWN: BedView = { eye: [0, 2, 0], pitch: Math.PI / 2, normal: [0, 1, 0] }
const ASLANT: BedView = { ...DOWN, pitch: 0.8 }
const LOW: BedView = { ...DOWN, eye: [0, 0.8, 0], pitch: 0.4 }

const CASES: Record<string, [now: BedView, before: BedView]> = {
  'a ripple, seen from straight above': [{ ...DOWN, normal: [0.05, 1, 0] }, DOWN],
  'a ripple, seen aslant': [{ ...ASLANT, normal: [0.05, 1, 0.03] }, ASLANT],
  'level water, the camera moving aside': [{ ...ASLANT, eye: [0.05, 2, 0] }, ASLANT],
  'a ripple under a low camera that moves': [
    { ...LOW, eye: [0.05, 0.8, 0.02], normal: [0.05, 1, 0.02] },
    { ...LOW, normal: [-0.02, 1, 0] },
  ],
}

for (const [name, [now, before]] of Object.entries(CASES))
  test(`the history of the bed comes from where the bed was drawn: ${name}`, () => {
    const from = pixelShowing(before, bedSeen(now, CENTRE, DEPTH, IOR), CENTRE, DEPTH, IOR)
    const motion = bedMotion(now, before, TEXEL, { depth: DEPTH })
    assert.ok(motion?.own, 'the texel moves by itself')
    motion.pixels.forEach((moved, axis) => {
      const want = CENTRE[axis]! - from[axis]!
      assert.ok(Math.abs(moved - want) < NEAR, `axis ${axis}: ${moved}, not ${want}`)
    })
  })

/** And where a wave leans the surface otherwise from texel to texel. */
const NEAR_WAVE = 0.003
test('under a wave the history comes from where the bed was drawn, its surface leaning otherwise there', () => {
  for (const curl of [-0.1, 0.1])
    for (const lean of [-0.06, 0.06]) {
      const [now, before] = [
        { ...ASLANT, normal: [lean, 1, 0], curl },
        { ...ASLANT, curl },
      ]
      const from = pixelShowing(before, bedSeen(now, CENTRE, DEPTH, IOR), CENTRE, DEPTH, IOR)
      const off = bedMotion(now, before, TEXEL, { depth: DEPTH })!.pixels.map(
        (moved, axis) => moved - (CENTRE[axis]! - from[axis]!),
      )
      assert.ok(Math.hypot(...off) < NEAR_WAVE, `curl ${curl}, lean ${lean}: ${off} pixels off`)
    }
})

const MOVED = [0.03, 0, -0.02]
for (const [name, [now, before]] of Object.entries({
  ...CASES,
  'nothing else moving': [ASLANT, ASLANT] as const,
}))
  test(`the history of what moves by itself under the water comes from where it was: ${name}`, () => {
    const was = bedSeen(now, CENTRE, DEPTH, IOR).map((c, i) => c - MOVED[i]!)
    const from = pixelShowing(before, was, CENTRE, DEPTH, IOR)
    const motion = bedMotion(now, before, TEXEL, { depth: DEPTH, moved: MOVED })
    const off = Math.hypot(
      ...[0, 1].map((axis) => (motion?.pixels[axis] ?? 0) - (CENTRE[axis]! - from[axis]!)),
    )
    assert.ok(off < NEAR_MOVING, `${off} pixels off`)
  })

test('the bed is as deep as it is where the bent way ends, whatever lies straight under the texel', () => {
  // Narrow enough that the way ends texels away.
  const before = { ...ASLANT, zoom: 12 }
  const now = { ...before, normal: [0.02, 1, 0.01] }
  const level = bedMotion(now, before, TEXEL, { depth: DEPTH })!.pixels
  const over = bedMotion(now, before, TEXEL, { depth: DEPTH, stone: 0.2 })!.pixels
  over.forEach((moved, axis) => assert.ok(Math.abs(moved - level[axis]!) < NEAR, `axis ${axis}`))
})

test('a ripple that stands moves nothing, wherever the jitters shift its texels', () => {
  const view = { ...ASLANT, zoom: 12 }
  for (const jitters of [
    [0.4, -0.3],
    [-0.45, 0.2],
  ] as const)
    assert.equal(bedMotion(view, view, TEXEL, { depth: DEPTH, curl: 0.02, jitters }), undefined)
})

test('a wave that stands moves nothing in the image after the resolution’s scale moved', () => {
  const view = { ...ASLANT, zoom: 12, curl: 0.02 }
  for (const grown of [0.9, 0.98, 1.05])
    for (const jitters of [
      [0, 0],
      [0.45, -0.3],
    ] as const)
      for (const x of [6, 16, 24])
        assert.equal(bedMotion(view, view, [x, 14], { depth: DEPTH, grown, jitters }), undefined)
})

test('the water keeps its surface’s vector where the bed is not followed', () => {
  const [now, before] = CASES['a ripple, seen aslant']!
  const kept = (what: string, ...run: Parameters<typeof bedMotion>) =>
    assert.equal(bedMotion(...run), undefined, what)
  const depth = DEPTH
  kept('the ripple stands', now, now, TEXEL, { depth })
  kept('the bed is not most of what it shows', now, before, TEXEL, { depth, flag: 255 })
  kept('it shows the sky', now, before, TEXEL, { depth, flag: 200 })
  kept('no water', now, before, TEXEL, { depth, flag: 0 })
  kept('no image before', now, before, TEXEL, { depth, held: false })
  kept('no water there in the image before', now, before, TEXEL, { depth, dry: true })
})

/** The columns whose texels, moved alone and lying at `depth`, move the texel's history. */
const moversOf = (depth?: number) =>
  Array.from({ length: 32 }, (_, x) => x).filter((x) =>
    bedMotion(ASLANT, ASLANT, TEXEL, {
      ...{ depth: DEPTH, moved: MOVED },
      movedIn: { columns: [x], depth },
    }),
  )

test('what moves by itself moves the history of the texels beside it, one around, but where it passes behind them', () => {
  const beside = moversOf()
  assert.equal(beside.length, 3, `columns ${beside}`)
  assert.equal(beside[2]! - beside[0]!, 2)
  assert.deepEqual(moversOf(2 * DEPTH), [beside[1]])
})

test('what moves over the water leaves the history of a bed that stands', () => {
  for (const over of [0.01, 0.2]) assert.deepEqual(moversOf(-over), [])
})
