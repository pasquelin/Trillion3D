// No read of a translucent or water surface starts coarser than the page its marking asked for: over generated receivers — their
// normals bent as a normal map bends them, the depth of field, the pool's pressure, the compute throttle, an orthographic view —, the
// shipped marking and the shipped read of the same receiver (`markedReceiver.fixture.ts`) meet on the same map, level and page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { FRONT_THIN_FLAG } from '../../../lighting/reflections/frontLayer.ts'
import { marksOf, readOf, type MarkedFrame, type V3 } from './markedReceiver.fixture.ts'

const f = Math.fround
const PLAIN: MarkedFrame = {
  dof: () => 0,
  pressure: 0,
  throttled: false,
  levelBias: () => 0.25,
  ortho: false,
}
/** The frames the marks and the reads are compared in. */
const FRAMES: Record<string, MarkedFrame> = {
  plain: PLAIN,
  'depth of field': { ...PLAIN, dof: (depth) => (depth > 0 ? f(0.9 + depth / 9) : 0) },
  pressure: { ...PLAIN, pressure: 1.4 },
  throttled: {
    ...PLAIN,
    throttled: true,
    pressure: 0.6,
    dof: () => f(0.35),
    levelBias: (index) => (index % 2 ? 0.1 : 1.7),
  },
  orthographic: { ...PLAIN, ortho: true },
}

/** `count` receivers in front of the eye, under the lamp: a point and a unit normal of any slope toward it. */
function receivers(count: number) {
  const rand = mulberry32(1411)
  return Array.from({ length: count }, () => {
    const z = 1 + 7 * rand()
    const P = [(rand() - 0.5) * z, (rand() - 0.5) * z * 0.6, z].map(f) as V3
    const raw = [rand() * 2 - 1, rand() * 2 - 1, -rand()],
      length = Math.hypot(...raw)
    return { P, N: raw.map((x) => f(x / length)) as V3 }
  })
}
const RECEIVERS = receivers(400)

/** The marks of every receiver against its read: how many of a kind of light were met. */
function meets(
  frame: MarkedFrame,
  surface: 'front' | 'water',
  marking: Parameters<typeof marksOf>[4] = {},
  read: Parameters<typeof readOf>[4] = {},
) {
  let suns = 0,
    lamps = 0
  for (const { P, N } of RECEIVERS) {
    const marks = marksOf(frame, surface, P, N, marking),
      at = `${surface} at ${P}, normal ${N}`
    const sun = readOf(frame, 'sun', P, N, read)
    if (marks.sun.length) {
      const [mark] = marks.sun
      assert.ok(sun.map <= mark!.map, `${at}: the read starts at ${sun.map}, marked ${mark!.map}`)
      if (!frame.pressure) assert.equal(sun.map, mark!.map, `${at}: the level read`)
      assert.deepEqual(sun.pageOn(mark!.map), mark!.page, `${at}: the sun's page`)
      suns++
    }
    for (const kind of ['spot', 'point'] as const) {
      const lamp = readOf(frame, kind, P, N, read)
      const [mark] = marks[kind]
      const page = mark && lamp.pageOn(mark.map, mark.mip)
      if (!page) continue
      assert.equal(lamp.map, mark.map, `${at}: the ${kind} light's map`)
      assert.deepEqual(page, mark.page, `${at}: the ${kind} light's page`)
      lamps++
    }
  }
  return { suns, lamps }
}

for (const [name, frame] of Object.entries(FRAMES)) {
  test(`a pane's and a water's traced read start on the marked page, never coarser: ${name}`, () => {
    for (const surface of ['front', 'water'] as const) {
      const { suns, lamps } = meets(frame, surface)
      assert.ok(suns > 390, `${suns} suns met`)
      assert.ok(lamps > 390, `${lamps} local lights met`)
    }
  })

  test(`a thin pane's read, which its normal does not push, starts on the marked page: ${name}`, () => {
    const { suns } = meets(frame, 'front', { flags: 4 | FRONT_THIN_FLAG }, { thin: true })
    assert.ok(suns > 390)
  })

  test(`a water's one sample, at its raw point, starts on the marked page: ${name}`, () => {
    // Its receivers written by a pass that traces no kind, or not written at all.
    for (const marking of [{ traces: 0 }, { reads: 4 }]) {
      const { suns, lamps } = meets(frame, 'water', marking, { traced: false })
      assert.ok(suns > 390 && lamps > 390)
    }
  })
}

test('a water that traces its sun and samples its lamps marks each at its own point', () => {
  const frame = FRAMES['depth of field']!
  let apart = 0
  for (const { P, N } of RECEIVERS) {
    const marks = marksOf(frame, 'water', P, N, { traces: 1 })
    const sun = readOf(frame, 'sun', P, N),
      raw = readOf(frame, 'spot', P, N, { traced: false })
    if (marks.sun[0]) assert.equal(marks.sun[0].map, sun.map)
    const [spot] = marks.spot
    const page = spot && raw.pageOn(spot.map, spot.mip)
    if (!page) continue
    assert.deepEqual(page, spot.page)
    const traced = readOf(frame, 'spot', P, N)
    if (`${traced.pageOn(spot.map, spot.mip)}` !== `${spot.page}`) apart++
  }
  assert.ok(apart > 0, 'the two points fall on two pages somewhere: the test tells them apart')
})

test('no mark where nothing lies in front, where the surface is unlit, and none of a local light no fragment reads', () => {
  const { P, N } = RECEIVERS[0]!
  for (const surface of ['front', 'water'] as const) {
    assert.equal(marksOf(PLAIN, surface, P, N, { opaqueZ: 0.5 }).pages.length, 0, surface)
    const alone = marksOf(PLAIN, surface, P, N, { reads: 9 })
    assert.equal(alone.sun.length, 1)
    assert.equal(alone.pages.length, 1, `${surface}: the sun alone`)
  }
  assert.equal(marksOf(PLAIN, 'front', P, N, { flags: 0 }).pages.length, 0, 'an unlit pane')
  // The stand-in stage of the front pass writes no surface for a lit pane that does not reflect: its raw point is marked.
  const standIn = marksOf(PLAIN, 'front', P, N, { flags: 0, reads: 2 })
  assert.deepEqual(
    standIn.sun[0]!.page,
    readOf(PLAIN, 'sun', P, N, { traced: false }).pageOn(standIn.sun[0]!.map),
  )
})
