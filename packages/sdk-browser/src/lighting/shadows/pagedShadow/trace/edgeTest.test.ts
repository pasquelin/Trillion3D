// The edge test of the filtered read (`traceFilteredWgsl.ts`, `pagedShadowPcfEdge`), run from the shipped WGSL over worlds of
// random casters (`edgeWorld.fixture.ts`): whenever it answers a window — lit, or in umbra — its answer is the sixteen
// taps' own, to the bit, on flat and steep receivers, across page borders and a map's last edge, beside a page a
// coarser level stands in for or none maps, on a sun's two levels, and after casters moved and the bounds of the pages
// they redrew were built again; a local light's window it never answers, whatever the bounds hold. The taps are the
// program compiled without the test (`edgeProof.fixture.ts` `'taps'`); the windows the test answered are those the
// program that swaps its answers (`'flip'`) answers otherwise. Every window the test leaves to the taps is the taps' too:
// the loop behind the test is theirs. Both reads are those of the suns' program, which holds the test: a host that traces
// local lights beside the suns (a blended surface's trace of both kinds) compiles the same local read; the local lights'
// projection passes take none (`projectionPasses.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { mulberry32 } from '../../../../../../math/src/sequence/random.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../../modules/shadows/kit.fixture.ts'
import { edgeProofText, type EdgeProof } from './edgeProof.fixture.ts'
import { wgslSource } from '../../../../../../math/src/wgsl/source.fixture.ts'
import { edgeWorld, LAYOUT, LOCAL, receiverOn, SUN } from './edgeWorld.fixture.ts'
import { PAGED_SHADOW_LEVEL0_TEXELS, PAGED_SHADOW_PAGE_TEXELS } from '../constants.ts'

type Result = { shadowFactor: number; rayCount: number; occluderDistance: number }
type Reads = {
  pagedShadowSunFiltered(...args: unknown[]): Result
  pagedShadowLocalFiltered(...args: unknown[]): Result
}

const PROGRAM = wgslSource(pagedShadowSunsProjectionWgsl(LAYOUT))
const MODES = ['test', 'taps', 'flip'] as const
/** The program under each switch `mode`. */
const CODE = Object.fromEntries(
  MODES.map((mode) => [mode, edgeProofText(PROGRAM, mode)]),
) as Record<EdgeProof, string>

/** Receivers' planes: flat, gentle, at the steepest a sun's read carries (`PAGED_SHADOW_PCF_STEEPEST`, tan 87° · 0.01). */
const SLOPES: [number, number][] = [
  [0, 0],
  [0.04, -0.03],
  [0.19, 0.18],
  [-0.19, 0.07],
]
/** Receivers a map a frame. */
const RECEIVERS = 500
const MAPS = [SUN, SUN + 1, LOCAL]

type Tally = { windows: number; lit: number; umbra: number; wrong: number; apart: number }
type Run = { sun: Reads['pagedShadowSunFiltered']; local: Reads['pagedShadowLocalFiltered'] }
type Receiver = ReturnType<typeof receiverOn>

/** The filtered reads of program `code` over `scope`. */
function runOf(code: string, scope: ReturnType<typeof edgeWorld>['scope']): Run {
  const run = shaderRun<Reads>(code, ['pagedShadowSunFiltered', 'pagedShadowLocalFiltered'], scope)
  return { sun: run.pagedShadowSunFiltered, local: run.pagedShadowLocalFiltered }
}

/** `run`'s filtered read of `receiver` on map `map`, its share alone read where `shareAlone`. */
const readAt = (run: Run, map: number, { u, v, z, mip }: Receiver, shareAlone: boolean) =>
  map === LOCAL
    ? run.local(
        {
          handle: { id: map, tableOrigin: 0, finestMip: mip },
          pInMap: [0, 0, 1],
          mapPoint: [u, v, z, 1],
        },
        0,
        [0, 0, 1],
        -1,
        shareAlone,
      )
    : run.sun(
        { handle: { id: map, tableOrigin: 0, finestMip: 0 }, level: { id: -1 }, pInMap: [0, 0, 0] },
        [u, v, z],
        [0, 0, 1],
        shareAlone,
      )

/** The windows of `world`'s receivers read by each program: the test's answers, and how many differ from the taps'. */
function tally(world: ReturnType<typeof edgeWorld>, seed: number, into: Record<number, Tally>) {
  const random = mulberry32(seed)
  const reads = Object.fromEntries(
    MODES.map((mode) => [mode, runOf(CODE[mode], world.scope)]),
  ) as Record<EdgeProof, Run>
  for (const map of MAPS)
    for (let k = 0; k < RECEIVERS; k++) {
      const receiver = receiverOn(world, map, random)
      const shareAlone = random() < 0.7
      const read = (mode: EdgeProof) => readAt(reads[mode], map, receiver, shareAlone)
      const [tested, taps, flipped] = MODES.map(read) as [Result, Result, Result]
      const t = (into[map] ??= { windows: 0, lit: 0, umbra: 0, wrong: 0, apart: 0 })
      t.windows++
      const answered = tested.shadowFactor !== flipped.shadowFactor
      if (answered && tested.shadowFactor === 1) t.lit++
      else if (answered) t.umbra++
      // The occluder's distance of a window answered in umbra is no one's to read but a subsurface receiver's.
      const distance = !shareAlone || !answered
      const same =
        tested.shadowFactor === taps.shadowFactor &&
        tested.rayCount === taps.rayCount &&
        (!distance || Object.is(tested.occluderDistance, taps.occluderDistance))
      if (!same && answered) t.wrong++
      if (!same && !answered) t.apart++
    }
}

test('whenever the edge test answers a window, its answer is the sixteen taps’, to the bit', () => {
  const tallies: Record<number, Tally> = {}
  SLOPES.forEach((slope, s) => {
    const world = edgeWorld(1555 + s, slope)
    tally(world, 7 * s + 1, tallies)
    // The casters of a third of the pages move: those pages' slice 0 drawn again, their bounds built again.
    world.moveCasters()
    tally(world, 7 * s + 2, tallies)
  })
  console.log(JSON.stringify(tallies))
  for (const [map, t] of Object.entries(tallies)) {
    assert.equal(
      t.wrong,
      0,
      `map ${map}: ${t.wrong} wrong answers of ${t.lit + t.umbra} (${JSON.stringify(t)})`,
    )
    assert.equal(t.apart, 0, `map ${map}: ${t.apart} windows left to the taps read otherwise`)
  }
  // The test answers, lit and in umbra, on the sun's levels: it is not proved by never answering. A local light's window
  // it leaves to the taps.
  for (const map of [SUN, SUN + 1]) {
    assert.ok(tallies[map]!.lit > 150, `map ${map}: ${JSON.stringify(tallies[map])}`)
    assert.ok(tallies[map]!.umbra > 150, `map ${map}: ${JSON.stringify(tallies[map])}`)
  }
  assert.deepEqual([tallies[LOCAL]!.lit, tallies[LOCAL]!.umbra], [0, 0], 'a local window answered')
})

/** The edge bounds' constants (`../edgeBoundsWgsl.ts`). */
const EDGE = wgslConstants(PROGRAM)

// Bounds that say every tile's nearest depth is 0 and its farthest none: by them, every window of every map compares lit.
// A sun's window is answered so, where its taps shade the receiver; a local light's is read tap by tap, the taps' to the
// bit, its map's bounds read by nothing (`pagedShadowPcfEdge` leaves a local map to its taps before any read: a pool page a sun
// held keeps the bounds it was built with once a local map takes it, and none is built for a local map's page).
test('a local light’s window reads every tap whatever the bounds hold, where a sun’s is answered from them', () => {
  const world = edgeWorld(1557, SLOPES[1]!)
  const lit = (i: number) => (i % 2 === 0 ? EDGE.PAGED_SHADOW_EDGE_INFINITY! : 0)
  const scope = { ...world.scope, pagedShadowEdgeBoundsLoad: lit }
  const [tested, taps] = [runOf(CODE.test, scope), runOf(CODE.taps, scope)]
  const random = mulberry32(31)
  const count: Record<number, { shaded: number; apart: number }> = {}
  for (const map of [SUN, LOCAL])
    for (let k = 0; k < RECEIVERS; k++) {
      const receiver = receiverOn(world, map, random)
      const [a, b] = [tested, taps].map((run) => readAt(run, map, receiver, true)) as [
        Result,
        Result,
      ]
      const c = (count[map] ??= { shaded: 0, apart: 0 })
      if (b.shadowFactor < 1) c.shaded++
      if (a.shadowFactor !== b.shadowFactor || a.rayCount !== b.rayCount) c.apart++
    }
  console.log(JSON.stringify(count))
  // The taps shade receivers on both maps: the bounds lie there.
  assert.ok(count[SUN]!.shaded > 0 && count[LOCAL]!.shaded > 0, JSON.stringify(count))
  assert.ok(count[SUN]!.apart > 0, 'the sun’s windows are answered from the bounds')
  assert.equal(count[LOCAL]!.apart, 0, 'a local light’s window read otherwise than its taps')
})

// The lift decides: a caster flat over each tile at the receivers' surface depth at the tile's middle, a receiver
// lifted by two lifts and a half (`halfClimb`), its window one whole tile of the sun's level 0. The tile's depth lies
// three lifts over the surface at the window's least corner, half a lift under the receiver's plane lifted there once
// more: the taps read every texel lit, and the test must answer the window without a tap. Its bound with the lift
// lets it through; the same bound without the lift does not.
test('a window the receiver’s own lift keeps lit is answered lit by the edge test, without a tap', () => {
  const size = PAGED_SHADOW_LEVEL0_TEXELS
  for (const slope of [
    [0.1, 0.08],
    [-0.12, 0.05],
  ] as [number, number][]) {
    const world = edgeWorld(1556, slope, { still: ['flat'], moving: ['none'] })
    const reads = Object.fromEntries(
      MODES.map((mode) => [
        mode,
        shaderRun<Reads>(CODE[mode], ['pagedShadowSunFiltered'], world.scope)
          .pagedShadowSunFiltered,
      ]),
    ) as Record<EdgeProof, Reads['pagedShadowSunFiltered']>
    // Tiles inside the level's page (125, 21), off its borders: a window's first texel is its tile's (`pagedShadowPcfEdge`).
    for (const [i, j] of [
      [2, 3],
      [7, 11],
      [16, 20],
      [29, 5],
    ]) {
      const u = (125 * PAGED_SHADOW_PAGE_TEXELS + 4 * i + 1.75) / size,
        v = (21 * PAGED_SHADOW_PAGE_TEXELS + 4 * j + 1.75) / size
      const z = world.surface(u, v) + 2.5 * world.lift(size)
      const [tested, taps, flipped] = MODES.map((mode) =>
        reads[mode](
          {
            handle: { id: SUN, tableOrigin: 0, finestMip: 0 },
            level: { id: -1 },
            pInMap: [0, 0, 0],
          },
          [u, v, z],
          [0, 0, 1],
          true,
        ),
      ) as [Result, Result, Result]
      const at = `slope ${slope}, tile ${i},${j}`
      assert.equal(taps.shadowFactor, 1, `${at}: the taps read it lit`)
      assert.equal(tested.shadowFactor, 1, `${at}: the test reads it lit`)
      assert.notEqual(flipped.shadowFactor, tested.shadowFactor, `${at}: answered without a tap`)
    }
  }
})

// An occluder flat a hundredth of a depth unit over a flat receiver's plane, every texel of every tile: the window is in
// umbra, answered from the bounds without a tap, and its occluder's distance — which the penumbra a sun's disk spreads
// reads (`../../../../modules/shadows/pagedShadow/projection/projectionEntryWgsl.ts`) — is the taps' own, one unit of the light view's distance (`edgeWorld.fixture.ts`).
test('a window the edge test answers in umbra holds its occluder at the tiles’ farthest depth: the taps’ distance', () => {
  const world = edgeWorld(1558, [0, 0], { still: ['occluder'], moving: ['none'] })
  const [tested, taps, flipped] = MODES.map(
    (mode) =>
      shaderRun<Reads>(CODE[mode], ['pagedShadowSunFiltered'], world.scope).pagedShadowSunFiltered,
  ) as Reads['pagedShadowSunFiltered'][]
  // Windows over one tile, and one over two along u (its first texel the third of its tile).
  for (const [i, j, along] of [
    [2, 3, 1.75],
    [16, 20, 1.75],
    [7, 11, 3.75],
  ]) {
    const u = (125 * PAGED_SHADOW_PAGE_TEXELS + 4 * i! + along!) / PAGED_SHADOW_LEVEL0_TEXELS,
      v = (21 * PAGED_SHADOW_PAGE_TEXELS + 4 * j! + 1.75) / PAGED_SHADOW_LEVEL0_TEXELS
    const read = (run: Reads['pagedShadowSunFiltered'], shareAlone: boolean) =>
      run(
        { handle: { id: SUN, tableOrigin: 0, finestMip: 0 }, level: { id: -1 }, pInMap: [0, 0, 0] },
        [u, v, world.surface(u, v)],
        [0, 0, 1],
        shareAlone,
      )
    const [answered, exact, other] = [read(tested!, true), read(taps!, false), read(flipped!, true)]
    const at = `tile ${i},${j}`
    assert.equal(answered.shadowFactor, 0, `${at}: in umbra`)
    assert.notEqual(other.shadowFactor, answered.shadowFactor, `${at}: answered without a tap`)
    assert.ok(
      Math.abs(exact.occluderDistance - 1) < 1e-4,
      `${at}: the taps' ${exact.occluderDistance}`,
    )
    assert.ok(
      Math.abs(answered.occluderDistance - exact.occluderDistance) < 1e-6,
      `${at}: ${answered.occluderDistance} against the taps' ${exact.occluderDistance}`,
    )
  }
})
