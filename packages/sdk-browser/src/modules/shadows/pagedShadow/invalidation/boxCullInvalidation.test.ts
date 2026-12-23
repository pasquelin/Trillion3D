// The invalidation of an instance's pages, on the shared box cull (`boxCullWgsl.ts`), held to a golden
// taken when it was proved to do what it did on its own: the pixel rect and pixel radius at each mip,
// the page words written with their bits, in their order, over seeded lights — suns and local lights,
// turned at random, or every value drawn with its edges — and instances about them, on stand-in page
// tables, in the one stale's module (`castInvalidationWgsl.ts`). The instances are the boxes a change
// stales, their axes the world's, and carry its flags: casts shadows, and cached as dynamic or not, each
// in its own bits. Retaken on the kernel of before over the same boxes as identity-rotation instances
// (the one kind it was handed): the box alone, its instance now, makes the same writes. Retaken when the
// maps became one kind: no single-page map, whose one page the kernel staled whatever the box, a local
// light's kind drawn in the lights' one numbering (`LIGHT_KIND`, where a drawn 2 now names a sun), and
// the clip matrix recovered from the UV one column by column (`pagedShadowShiftedToClip`): over the same
// draws every case wrote as before, but the 127 of the values drawn whole whose matrices are not finite,
// where the product's 0·∞ terms no longer make a NaN. The handle then names one of the maps the stand-in
// tables hold rects for (`boxCullTables.fixture.ts`): the single-page maps were what made a case write.
// Retaken once more on the shipped text, the digest above never having reproduced from the commit that
// took it: the same one on every commit since, the working tree's changes leaving it as it was.
// Retaken when the stale became the oriented-box invalidation: the box carries its half
// axes (a diagonal matrix here, the world's axes) and the views it stales, and is carried to clip
// space as a unit box through them; a map of one page (the finest mip the last) has that page's static
// layer staled and is done; the hierarchical test looks for fine pages by the detail test alone, the
// page test adding the fine bit only for a mover's box in a map whose coarse pages keep their dynamic
// layer. Reverting any one of those three alone gives a third digest, all three together the digest of before;
// the pages of the pyramid test are left out (occlusion off). Retaken when the coarse-page
// thresholds became two (static, dynamic clusters), a non-cluster caster may join the
// coarse pages, and a distant stream (finest mip 7) was added: the tables draw one threshold less.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { record, run, tables, use } from './boxCullTables.fixture.ts'
import { INVALIDATION, invalidationCase } from './invalidationCase.fixture.ts'
import { bitsDigest, inputs } from '../../../../lighting/shadows/pagedShadow/bitsDigest.fixture.ts'

const CASES = 12000
/** The digest of every case's writes (`bitsDigest`). */
const GOLDEN = '9f80333740e68c772402019175d367c602fc79c4f6f2cd3ba94070ecb0492101'
const HELPERS = [
  ...['pagedShadowStaleBoxPages', 'pagedShadowTouchesMappedPage', 'pagedShadowMarksMatch'],
  ...[
    'pagedShadowLevelHoldingRect',
    'pagedShadowClipRadius',
    'pagedShadowCachesAsStatic',
    'pagedShadowOffsetAllowed',
  ],
  'perspectiveDivide',
  'floorLog2',
]
type Fn = (...args: unknown[]) => unknown
/** The page rect and the detail geometry of a text, each call logged with what it is handed: the
 *  pixel rect and the pixel radius. */
const logged = (source: string) => {
  const own = run(source, ['pagedShadowMappedRectPages', 'pagedShadowIsFineCaster'])
  return {
    pagedShadowMappedRectPages: (rect: number[], ...at: unknown[]) => {
      record('rect', rect, ...at)
      return own.pagedShadowMappedRectPages(rect, ...at)
    },
    pagedShadowIsFineCaster: (...args: unknown[]) => {
      record('detail', args[0], args[args.length - 1])
      return own.pagedShadowIsFineCaster(...args)
    },
  } as Record<string, Fn>
}

const {
  LIGHT_KIND_DIRECTIONAL,
  PAGED_SHADOW_BOX_MOVING,
  PAGED_SHADOW_BOX_TRAIL,
  PAGED_SHADOW_BOX_FINER,
  PAGED_SHADOW_BOX_REACH,
  PAGED_SHADOW_META_DEFERRED,
  PAGED_SHADOW_META_FINER,
  PAGED_SHADOW_PAGE_FINE,
} = wgslConstants(INVALIDATION)

const STALE_NAMES = [
  ...['pagedShadowAsksFiner', 'pagedShadowViewLens', 'edgeScalesAt'],
  ...HELPERS,
  ...[
    'pagedShadowBoxCullPoint',
    'pagedShadowBoxInView',
    'pagedShadowBoxInOrthoView',
    'pagedShadowBoxInPerspectiveView',
  ],
  ...['pagedShadowRectPixels', 'pagedShadowRectMarks'],
]

test("an instance's pages are invalidated as the golden holds: the same writes in the same order", () => {
  const is = run(INVALIDATION, STALE_NAMES, logged(INVALIDATION))
  let writing = 0
  const digest = bitsDigest()
  for (let k = 0; k < CASES; k++) {
    const { pd, inst } = invalidationCase(k)
    const now = use(tables(k, inputs(k)))
    is.pagedShadowStaleBoxPages(pd, inst)
    digest.add(now.writes)
    writing += Number(now.writes.some((entry) => typeof entry[0] === 'number'))
  }
  assert.equal(digest.hex(), GOLDEN)
  assert.ok(writing > CASES / 25, `${writing} cases write`)
})

// A map over a receiver cover draws its dynamic layer again each frame: a box cached as dynamic in
// it stales nothing, a box cached as static stales what it stales in a map without a cover. A box
// is dynamic by moving or by an offset allowed in the map; an offset the map does not allow leaves
// it static.
test('a map over a receiver cover is staled by the boxes cached as static alone', () => {
  const is = run(INVALIDATION, STALE_NAMES, logged(INVALIDATION))
  const { MOBILITY_OFFSET_INVALIDATES } = wgslConstants(INVALIDATION)
  type Box = { flags?: number; offsetBits?: number; offsetDisableSq?: number }
  const writes = (k: number, useCover: boolean, box: Box, wpoThreshold = 0) => {
    const { pd, inst } = invalidationCase(k)
    const now = use(tables(k, inputs(k)))
    is.pagedShadowStaleBoxPages(
      { ...pd, useCover, uncached: false, wpoThreshold },
      { ...inst, ...box },
    )
    return now.writes.filter((entry) => typeof entry[0] === 'number')
  }
  // Cached as dynamic: it moves, or its offset invalidates and is allowed in every map.
  const dynamic: Box[] = [
    { flags: PAGED_SHADOW_BOX_MOVING, offsetBits: 0 },
    { flags: 0, offsetBits: MOBILITY_OFFSET_INVALIDATES },
  ]
  // Cached as static: the case's own flags cleared.
  const STATIC: Box = { flags: 0, offsetBits: 0 }
  // Cached as static: no offset, or an offset that stops before the map's level.
  const OFFSET_STOPPED = { flags: 0, offsetBits: MOBILITY_OFFSET_INVALIDATES, offsetDisableSq: 100 }
  const COVER_CASES = CASES / 4
  let staticWrites = 0,
    dynamicWrites = 0
  for (let k = 0; k < COVER_CASES; k++) {
    const free = writes(k, false, STATIC)
    staticWrites += free.length
    for (const box of dynamic) {
      dynamicWrites += writes(k, false, box).length
      assert.deepEqual(writes(k, true, box), [], `case ${k}: a dynamic box over a cover`)
    }
    assert.deepEqual(writes(k, true, STATIC), free, `case ${k}: a static box`)
    assert.deepEqual(
      writes(k, true, OFFSET_STOPPED, 101),
      free,
      `case ${k}: a box whose offset stops before the map is static there`,
    )
  }
  assert.ok(staticWrites > 0, 'without a cover the static boxes write')
  assert.ok(dynamicWrites > 0, 'without a cover the dynamic boxes write')
})

// A box carries its placement's offset facts; the map says whether the offset is allowed there, and the
// layer the box was cached in follows (`pagedShadowCachesAsStatic`).
test('an instance whose offset invalidates its shadows is cached as dynamic in the maps that allow the offset', () => {
  const is = run(INVALIDATION, ['pagedShadowCachesAsStatic', 'pagedShadowOffsetAllowed'])
  const { MOBILITY_OFFSET_ALWAYS, MOBILITY_OFFSET_INVALIDATES } = wgslConstants(INVALIDATION)
  const statically = (
    inst: { flags?: number; offsetBits?: number; offsetDisableSq?: number },
    pd: { wpoThreshold?: number; uncached?: boolean },
  ) =>
    is.pagedShadowCachesAsStatic(
      { flags: 0, offsetBits: 0, offsetDisableSq: 0, ...inst },
      { uncached: false, wpoThreshold: 0, ...pd },
    )
  const wears = MOBILITY_OFFSET_INVALIDATES
  // No offset facts: static, unless it moves or the view is uncached.
  assert.equal(statically({}, {}), true)
  assert.equal(statically({ flags: PAGED_SHADOW_BOX_MOVING }, {}), false)
  assert.equal(statically({}, { uncached: true }), false)
  // An offset that never stops is allowed in every map.
  assert.equal(statically({ offsetBits: wears }, { wpoThreshold: 1e9 }), false)
  // One that stops past a distance is allowed in the maps whose threshold is not past it.
  assert.equal(statically({ offsetBits: wears, offsetDisableSq: 100 }, { wpoThreshold: 99 }), false)
  assert.equal(
    statically({ offsetBits: wears, offsetDisableSq: 100 }, { wpoThreshold: 100 }),
    false,
  )
  assert.equal(statically({ offsetBits: wears, offsetDisableSq: 100 }, { wpoThreshold: 101 }), true)
  // A surface that always evaluates it is allowed past the distance.
  const always = wears | MOBILITY_OFFSET_ALWAYS
  assert.equal(
    statically({ offsetBits: always, offsetDisableSq: 100 }, { wpoThreshold: 101 }),
    false,
  )
  // The always bit alone says nothing: the placement's offset must invalidate its shadows.
  assert.equal(statically({ offsetBits: MOBILITY_OFFSET_ALWAYS }, {}), true)
})

// A mover's trail — the places it passed while cached as dynamic, named once it settles — is staled
// for the pages that kept their dynamic layer as it passed: in a map whose coarse pages keep theirs,
// the pages a static box stales but the fine ones, which drew each of its moves again; in another
// map none, its pages having taken every move; in a distant light's map of one page, that page.
test('a mover’s trail stales the coarse pages a static box stales, in the maps that keep their dynamic layer alone', () => {
  const is = run(INVALIDATION, STALE_NAMES, logged(INVALIDATION))
  let coarse = 0,
    fine = 0
  for (let k = 0; k < CASES / 4; k++) {
    const { pd, inst } = invalidationCase(k)
    const stale = (keeps: boolean, flags: number) => {
      const now = use(tables(k, inputs(k)))
      is.pagedShadowStaleBoxPages(
        { ...pd, uncached: false, coarseDynamicCached: keeps },
        { ...inst, flags },
      )
      const writes = now.writes.filter((entry) => typeof entry[0] === 'number') as number[][]
      const marks = (cell: number[]) => now.pagedShadowPageMarkWord({ tableXY: cell.slice(0, 2) })
      return { writes, fine: (cell: number[]) => (marks(cell) & PAGED_SHADOW_PAGE_FINE) !== 0 }
    }
    const still = stale(true, 0),
      trail = stale(true, PAGED_SHADOW_BOX_TRAIL)
    const kept = still.writes.filter((cell) => pd.distant || !still.fine(cell))
    assert.deepEqual(trail.writes, kept, `case ${k}: the coarse pages`)
    coarse += kept.length
    fine += still.writes.length - kept.length
    assert.deepEqual(
      stale(false, PAGED_SHADOW_BOX_TRAIL).writes,
      pd.distant ? stale(false, 0).writes : [],
      `case ${k}: a map whose pages took every move`,
    )
  }
  assert.ok(coarse > 0 && fine > 0, `coarse pages ${coarse}, fine pages ${fine} left out`)
})

// A cluster whose finer group came in is told to every page of its box, whichever layer its object is cached
// in — over a receiver cover, in a coarse page that keeps its dynamic layer —: the pages a static box
// stales. Its finer shapes' box says besides that the page waits. A mip that leaves the error is told
// nothing, nor a distant light's one page, which takes its turn.
test('the box of a cluster whose finer group came in tells the pages it touches where they ask it, and stales none', () => {
  const is = run(INVALIDATION, STALE_NAMES, logged(INVALIDATION))
  // Looked for in every page: a cluster's size does not make its object fine.
  const whole = run(INVALIDATION, STALE_NAMES, {
    ...logged(INVALIDATION),
    pagedShadowIsFineCaster: () => false,
  })
  const told = { sun: 0, local: 0 }
  // The lights that see something: a third of the cases' matrices are no view's.
  for (let k = 0; k < CASES / 4; k++) {
    if (k % 3 === 0) continue
    const drawn = invalidationCase(k),
      pd = { ...drawn.pd, uncached: false, useCover: k % 2 === 0 }
    const writes = (flags: number, finerError = 0, kernel = is) => {
      const now = use(tables(k, inputs(k)))
      kernel.pagedShadowStaleBoxPages(pd, { ...drawn.inst, flags, finerRadius: 0, finerError })
      return now.writes.filter((entry) => typeof entry[0] === 'number') as number[][]
    }
    const still = pd.distant ? [] : writes(0, 0, whole)
    for (const layer of [0, PAGED_SHADOW_BOX_MOVING])
      for (const [reach, bits] of [
        [0, PAGED_SHADOW_META_FINER],
        [PAGED_SHADOW_BOX_REACH, PAGED_SHADOW_META_FINER | PAGED_SHADOW_META_DEFERRED],
      ]) {
        const flags = layer | PAGED_SHADOW_BOX_FINER | reach
        const expected = still.map(([x, y]) => [x, y, bits >>> 0])
        assert.deepEqual(writes(flags, Infinity), expected, `case ${k}`)
        if (pd.lightKind === LIGHT_KIND_DIRECTIONAL) assert.deepEqual(writes(flags, 0), [])
      }
    told[pd.lightKind === LIGHT_KIND_DIRECTIONAL ? 'sun' : 'local'] += still.length
  }
  assert.ok(told.sun > 0 && told.local > 0, `pages told: ${JSON.stringify(told)}`)
})
