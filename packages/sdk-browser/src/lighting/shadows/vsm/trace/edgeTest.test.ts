// The edge test of the filtered read (`traceFilteredWgsl.ts`, `vsmPcfEdge`), run from the shipped WGSL over worlds of
// random casters (`edgeWorld.fixture.ts`): whenever it answers a window — lit, or in umbra — its answer is the sixteen
// taps' own, to the bit, on flat and steep receivers, across page borders and a map's last edge, beside a page a
// coarser level stands in for or none maps, on a sun's two levels and a local light's map, and after casters moved and
// the bounds of the pages they redrew were built again. The taps are the program compiled without the test
// (`edgeProof.fixture.ts` `'taps'`); the windows the test answered are those the program that swaps its answers (`'flip'`)
// answers otherwise. Every window the test leaves to the taps is the taps' too: the loop behind the test is theirs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { mulberry32 } from '../../../../../../math/src/sequence/random.ts'
import { vsmLocalsProjectionWgsl, vsmSunsProjectionWgsl } from '../projection/projectionWgsl.ts'
import { edgeProofText, type EdgeProof } from './edgeProof.fixture.ts'
import { wgslSource } from '../../../../../../math/src/wgsl/source.fixture.ts'
import { edgeWorld, LAYOUT, LOCAL, receiverOn, SUN } from './edgeWorld.fixture.ts'
import { VSM_LEVEL0_TEXELS, VSM_PAGE_TEXELS } from '../constants.ts'

type Result = { shadowFactor: number; rayCount: number; occluderDistance: number }
type Reads = {
  vsmSunFiltered(...args: unknown[]): Result
  vsmLocalFiltered(...args: unknown[]): Result
}

const PROGRAMS = {
  suns: wgslSource(vsmSunsProjectionWgsl(LAYOUT)),
  locals: wgslSource(vsmLocalsProjectionWgsl(LAYOUT, 'rg32uint')),
}
const MODES = ['test', 'taps', 'flip'] as const
/** The suns' and the local lights' programs under each switch `mode`. */
const CODE = Object.fromEntries(
  MODES.map((mode) => [
    mode,
    {
      suns: edgeProofText(PROGRAMS.suns, mode),
      locals: edgeProofText(PROGRAMS.locals, mode),
    },
  ]),
) as Record<EdgeProof, typeof PROGRAMS>

/** Receivers' planes: flat, gentle, at the steepest a sun's read carries (`VSM_PCF_STEEPEST`, tan 87° · 0.01). */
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

/** The windows of `world`'s receivers read by each program: the test's answers, and how many differ from the taps'. */
function tally(world: ReturnType<typeof edgeWorld>, seed: number, into: Record<number, Tally>) {
  const random = mulberry32(seed)
  const reads = Object.fromEntries(
    MODES.map((mode) => [
      mode,
      {
        sun: shaderRun<Reads>(CODE[mode].suns, ['vsmSunFiltered'], world.scope).vsmSunFiltered,
        local: shaderRun<Reads>(CODE[mode].locals, ['vsmLocalFiltered'], world.scope)
          .vsmLocalFiltered,
      },
    ]),
  ) as Record<EdgeProof, { sun: Reads['vsmSunFiltered']; local: Reads['vsmLocalFiltered'] }>
  for (const map of MAPS)
    for (let k = 0; k < RECEIVERS; k++) {
      const { u, v, z, mip } = receiverOn(world, map, random)
      const shareAlone = random() < 0.7
      const read = (mode: EdgeProof) =>
        map === LOCAL
          ? reads[mode].local(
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
          : reads[mode].sun(
              {
                handle: { id: map, tableOrigin: 0, finestMip: 0 },
                level: { id: -1 },
                pInMap: [0, 0, 0],
              },
              [u, v, z],
              [0, 0, 1],
              shareAlone,
            )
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
  // The test answers, lit and in umbra, on the sun's levels and the local map: it is not proved by never answering.
  for (const map of MAPS) {
    assert.ok(tallies[map]!.lit > 150, `map ${map}: ${JSON.stringify(tallies[map])}`)
    assert.ok(tallies[map]!.umbra > 150, `map ${map}: ${JSON.stringify(tallies[map])}`)
  }
})

// The lift decides: a caster flat over each tile at the receivers' surface depth at the tile's middle, a receiver
// lifted by two lifts and a half (`halfClimb`), its window one whole tile of the sun's level 0. The tile's depth lies
// three lifts over the surface at the window's least corner, half a lift under the receiver's plane lifted there once
// more: the taps read every texel lit, and the test must answer the window without a tap. Its bound with the lift
// lets it through; the same bound without the lift does not.
test('a window the receiver’s own lift keeps lit is answered lit by the edge test, without a tap', () => {
  const size = VSM_LEVEL0_TEXELS
  for (const slope of [
    [0.1, 0.08],
    [-0.12, 0.05],
  ] as [number, number][]) {
    const world = edgeWorld(1556, slope, { still: ['flat'], moving: ['none'] })
    const reads = Object.fromEntries(
      MODES.map((mode) => [
        mode,
        shaderRun<Reads>(CODE[mode].suns, ['vsmSunFiltered'], world.scope).vsmSunFiltered,
      ]),
    ) as Record<EdgeProof, Reads['vsmSunFiltered']>
    // Tiles inside the level's page (125, 21), off its borders: a window's first texel is its tile's (`vsmPcfEdge`).
    for (const [i, j] of [
      [2, 3],
      [7, 11],
      [16, 20],
      [29, 5],
    ]) {
      const u = (125 * VSM_PAGE_TEXELS + 4 * i + 1.75) / size,
        v = (21 * VSM_PAGE_TEXELS + 4 * j + 1.75) / size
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
