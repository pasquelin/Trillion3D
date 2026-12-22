// No read of a blended or water surface starts coarser than the page its marking asked for: over generated receivers — their
// normals bent as a normal map bends them, the depth of field, the pool's pressure, the compute throttle, an orthographic view —, the
// shipped stage that marks and the shipped read of the same receiver (`markedReceiver.fixture.ts`) meet on the same map, level and page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { MODEL_SHIFT, SURFACE_MODEL } from '../../../materials/surface/surfaceModelWord.ts'
import { marksOf, readOf, type MarkedSurface } from './markedReceiver.fixture.ts'
import { ASKED, type MarkedFrame, type V3 } from './markedMaps.fixture.ts'

const f = Math.fround
const PLAIN: MarkedFrame = {
  dof: () => 0,
  pressure: 0,
  throttled: false,
  levelBias: () => 0.25,
  ortho: false,
}
/** The frames the marks and the reads are compared in. A throttled map holds its own bias: the first the largest, then the smallest. */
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
  'throttled, the first map the finest': {
    ...PLAIN,
    throttled: true,
    levelBias: (index) => (index ? 1.3 : 0.1),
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

/** Which kinds of light the surface's own lighting traces. */
interface Read {
  sun?: boolean
  locals?: boolean
  thin?: boolean
}

/** The marks of every receiver of `surface` against its read: how many of a kind of light were met. */
function meets(frame: MarkedFrame, surface: MarkedSurface, read: Read) {
  let suns = 0,
    lamps = 0
  const { thin = false } = read
  for (const { P, N } of RECEIVERS) {
    const marks = marksOf(frame, P, N, surface),
      at = `at ${P}, normal ${N}`
    const sun = readOf(frame, 'sun', P, N, { traced: !!read.sun, thin })
    const [mark] = marks.sun
    if (mark) {
      assert.ok(sun.map <= mark.map, `${at}: the read starts at ${sun.map}, marked ${mark.map}`)
      if (!frame.pressure) assert.equal(sun.map, mark.map, `${at}: the level read`)
      assert.deepEqual(sun.pageOn(mark.map), mark.page, `${at}: the sun's page`)
      suns++
    }
    for (const kind of ['spot', 'point'] as const) {
      const lamp = readOf(frame, kind, P, N, { traced: !!read.locals, thin })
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

/** The surfaces and how their lighting reads: `marks` is the word of a surface's own reads (local, its trace, the suns'). */
const SURFACES: Record<string, [MarkedSurface, Read]> = {
  'a pane where the project traces': [{}, { sun: true, locals: true }],
  'a thin pane, which its normal does not push': [
    { subsurface: [0.5, 0.5, 0.5] },
    { sun: true, locals: true, thin: true },
  ],
  'a pane at quality 0': [{ shadow: ASKED, marks: 1 }, {}],
  "a pane that traces its suns' shadow alone at quality 0": [
    { shadow: ASKED, marks: 5 },
    { sun: true },
  ],
  "a pane that traces its lamps' shadow alone at quality 0": [
    { shadow: ASKED, marks: 3 },
    { locals: true },
  ],
  'a water where the project traces': [{ water: true }, { sun: true, locals: true }],
  'a water whose record holds a colour through its back, which its stage does not read': [
    { water: true, subsurface: [0.5, 0.5, 0.5] },
    { sun: true, locals: true },
  ],
  'a water at quality 0': [{ water: true, shadow: ASKED, marks: 1 }, {}],
  'a water at quality 0 whose sun the projection lays': [
    { water: true, shadow: ASKED, marks: 1, sunProjected: true },
    { sun: true },
  ],
}
for (const [name, frame] of Object.entries(FRAMES))
  for (const [kind, [surface, read]] of Object.entries(SURFACES))
    test(`${kind}: its read starts on the marked page, never coarser: ${name}`, () => {
      const { suns, lamps } = meets(frame, surface, read)
      assert.ok(suns > 390, `${suns} suns met`)
      assert.ok(lamps > 390, `${lamps} local lights met`)
    })

const { P, N } = RECEIVERS[0]!
const marked = (surface: MarkedSurface) => marksOf(PLAIN, P, N, surface)

test('a fragment the opaque surfaces hide marks nothing; every other does, whatever its opacity', () => {
  assert.equal(marked({ opaqueZ: 0.6 }).pages.length, 0, 'hidden')
  assert.ok(marked({ opaqueZ: 0.5 }).pages.length, 'on the opaque surface, as the layer is drawn')
  const matte = marked({ alpha: 0.3 })
  assert.equal(matte.sun.length, 1, 'a matte pane of 0.3 opacity')
  assert.equal(matte.reads.base, 0, 'its opacity is not read')
})

test('a cell of the pass marks for the pixel the stride keeps: its depth read there, its light cell sought at its centre, its margin by the cell', () => {
  // The view begins at the pixel (5, 7), a cell is 3 by 2 pixels.
  const { depths, cells, sides } = marked({ cell: [7, 3] })
  assert.deepEqual(depths, [[5 + 7 * 3, 7 + 3 * 2]])
  assert.ok(cells.length)
  for (const at of cells) assert.deepEqual(at, [21.5, 6.5], 'within the view')
  assert.deepEqual(sides, [7], 'one cell in two, and in four, takes the other side')
})

test('a derivative taken between two cells is read as a pixel’s, along each axis by its own stride', () => {
  const { grads } = marked({ derivatives: { x: [6, 12], y: [6, 12] } })
  assert.equal(grads.length, 1)
  const [{ gradX, gradY }] = grads as [(typeof grads)[number]]
  for (const [got, wanted] of [
    [gradX, [2, 4]],
    [gradY, [3, 6]],
  ] as const)
    for (const k of [0, 1]) assert.ok(Math.abs(got[k]! - wanted[k]!) < 1e-5, `${got}`)
})

test('a cutout marks where its base map keeps the fragment alone, a thin layer everywhere', () => {
  assert.equal(marked({ cutout: 0.5, alpha: 0.4 }).pages.length, 0)
  assert.ok(marked({ cutout: 0.5, alpha: 0.6 }).pages.length)
  const thin = marked({ cutout: 0.5, alpha: 0.4, thin: true })
  assert.ok(thin.pages.length)
  assert.equal(thin.reads.base, 0)
})

test('the material is read only for a surface that traces: a sampled read needs no normal', () => {
  assert.equal(marked({ shadow: ASKED, marks: 1 }).reads.material, 0)
  for (const marks of [3, 4]) assert.equal(marked({ shadow: ASKED, marks }).reads.material, 1)
  assert.equal(marked({ shadow: ASKED, marks: 2 }).reads.material, 0, 'a trace no read reaches')
})

test('local lights are marked only for a surface that reads their shadow', () => {
  const alone = marked({ shadow: ASKED, marks: 4 })
  assert.equal(alone.sun.length, 1)
  assert.equal(alone.pages.length, 1, 'the sun alone')
})

test('a surface no light lights marks nothing, a shadow catcher does', () => {
  assert.equal(marked({ flags: 0 }).pages.length, 0, 'unlit')
  assert.equal(marked({ flags: 1 | (1 << 16) }).pages.length, 0, 'lit by the volume')
  assert.ok(marked({ flags: 1 | (1 << 16) | (SURFACE_MODEL.shadow << MODEL_SHIFT) }).pages.length)
})

test("the depth of field coarsens the lamps' pages of a surface that traces them, never of one that samples them", () => {
  const blurred = FRAMES['depth of field']!
  let coarser = 0
  for (const { P, N } of RECEIVERS) {
    const mips = (frame: MarkedFrame, marks: number) => {
      const { spot, point } = marksOf(frame, P, N, { shadow: ASKED, marks })
      return [...spot, ...point].map(({ mip }) => mip)
    }
    assert.deepEqual(mips(blurred, 1), mips(PLAIN, 1), `sampled at ${P}`)
    if (`${mips(blurred, 3)}` !== `${mips(PLAIN, 3)}`) coarser++
  }
  assert.ok(coarser > 100, `${coarser} traced receivers ask a coarser page`)
})
