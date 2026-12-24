// The cost of an image follows what it shows (#1598), on the cube chart (`bench/kit/charts/cube.ts`):
// the work each pass dispatches and draws — workgroups and vertices, an indirect call's read back
// from its arguments (`passWork.ts`) — in five worlds of one size (`costPage.ts`): one cube turning,
// `REFERENCE` and `MANY` turning, one standing still and drawn on, one turning out of a view of nothing, all at the
// `fine` preset, the owner's level, never the benchmark's `'auto'` (`costPage.ts`, `PRESET`). Facts
// of the encoding, not times: the time an image takes is the bench's (`bench/runner/README.md`). Each
// rule bounds a kind of work by what it must do, `work ≤ a · content + b`:
//
//   at rest      a pass that follows change does nothing where nothing changed: content 0, b 0
//                  the motion blur's pass                      green
//                  the shadow pages' draws (`pagedShadow.` passes)     green by reading, not verified
//                  the cluster selection's pass                cured, not verified: a forced
//                                                              still image cuts once in one pass,
//                                                              its planes the camera's widened past
//                                                              the jitter, where the readback hid
//                                                              nothing (`frame/render/cutRest.ts`),
//                                                              then the cut stands, not encoded
//                                                              (`geometry/dag/cutStands.ts`)
//                  the probe cache's trace                  cured, not verified: a probe is traced
//                                                              twice after the lights, the view or
//                                                              what the traces read changed, once
//                                                              after a neighbour's first trace, then
//                                                              held (`judgeMoves`, `pool/poolWgsl.ts`)
//   empty view   the view probes light no surface where none is seen: every program of the pass
//                dispatches at most one workgroup a call (a count, a sizing), b; but the two looks at
//                the image's tiles that find where there is content (`placeUniform`, `tileClassify`)
//                  the programs dispatched over the probes or the classified tiles   green
//                  `adaptiveMark`, `adaptiveSpawn`, `adaptiveWrite` (over the whole grid), the
//                  gather's `fixup` and `mip` (over the whole atlas), the short-range `occlusion`
//                  and the `temporal` pass (over the whole image), `stochasticOffsets` where the
//                  level interpolates so (`lighting/bounce/viewProbes/encode.ts`)       RED; cure:
//                  each dispatched over what the placement and the classification found
//   many cubes   no work grows faster than the cubes from the base world, the smallest where
//                every mechanism of a large scene already runs (`REFERENCE`, 65 cubes: the placement
//                tree, its levels, its shadow classes): for each kind of work the many world makes,
//                work(MANY) ≤ MANY / REFERENCE · work(REFERENCE), a kind the base world makes none
//                of held to none, named — the software raster of the small clusters (`clusterDepth`)
//                among them, should the base world's cubes draw it nowhere (`growthRule.ts`)
//                (`growthRule.ts`); from one cube to the base world, work(REFERENCE) ≤ REFERENCE ·
//                work(1), the mechanisms that world opens each held to its own most (`OPENED`)
//                                                              not verified
//
// The worlds are read once; each rule is a test of its own, so a rule that holds stays guarded
// while another is red. The worlds' work by kind is printed, one JSON line a world. A red rule
// names its kinds of work.
//
//   node bench/dawn/proofs.ts tests/gpu/cost/cube-budget.gpu.ts
//
// Mutant, red at rest on the motion blur: the blur dispatched on a still image —
//   sed -i '' 's/if (!mine || frame.still) return undefined/if (!mine) return undefined/' packages/sdk-browser/src/post/effects/webgpuMotionBlur.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import {
  DAG_SELECTION_PASS,
  MOTION_BLUR_PASS,
  VIEW_PROBE_PASS,
  PAGED_SHADOW_PASS_PREFIX,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import type { CostReading, State } from './costPage.ts'
import type { Work } from './passWork.ts'
import { growthFailures, named, type Opened } from './growthRule.ts'

/** What follows change, by the kinds of work it makes. */
const RESTING: readonly { name: string; holds: (work: Work) => boolean }[] = [
  { name: 'the motion blur', holds: (w) => w.pass === MOTION_BLUR_PASS },
  {
    name: "the shadow pages' draws",
    holds: (w) => w.pass.startsWith(PAGED_SHADOW_PASS_PREFIX) && w.kind === 'draw',
  },
  { name: 'the cluster selection', holds: (w) => w.pass === DAG_SELECTION_PASS },
  { name: "the probe cache's trace", holds: (w) => w.program.includes('CACHE_TRACE') },
]

/** The kinds of work `REFERENCE` cubes open and one cube makes none of, each with its most: what this
 *  proof measured there on an Apple GPU, with a margin of a workgroup or two for the few that count
 *  levels, of none for those that count cubes, which one a cube bounds. */
const OPENED: readonly Opened[] = [
  // The placement tree: its leaves and its refit (2 each), its level in the cut (2).
  { program: 'placement tree leaves main', most: 4 },
  { program: 'placement tree refit main', most: 4 },
  { program: 'dagLevel2', most: 4 },
  // The shadow classes of its groups (64) and of its cells (1).
  { program: 'pagedShadowDescentGroupClasses', most: 65 },
  { program: 'pagedShadowDescentCellClasses', most: 4 },
  // The cubes before others that the software raster draws the occluders' depth of (65).
  { program: 'clusterDepth', most: 65 },
  // The world field's pages the moving cubes leave, given back (1).
  { program: 'returnToFreeList', most: 4 },
]

/** The looks at the image's tiles that find where the view probes have content. */
const LOOKS = ['placeUniform', 'tileClassify']

/** At rest, each kind of work of what follows change that works, in words. */
const restFailures = ({ works }: CostReading) =>
  RESTING.flatMap(({ name, holds }) =>
    works.rest
      .filter((w) => holds(w) && w.size > 0)
      .map((w) => `at rest, ${name} works: ${named(w)}`),
  )

/** In a view of nothing, each program of the view probes that dispatches past a workgroup a call,
 *  but the looks at the tiles that find where there is content, in words. */
function emptyFailures({ works }: CostReading) {
  const lights = (w: Work) => w.pass === VIEW_PROBE_PASS && w.kind === 'dispatch'
  // A program is named by its label, its module's and its entry point (`passWork.ts`): the last word.
  const looks = (w: Work) => LOOKS.includes(w.program.split(' ').pop()!)
  return works.empty
    .filter((w) => lights(w) && !looks(w) && w.size > w.calls)
    .map((w) => `in a view of nothing, the view probes work: ${named(w)}`)
}

/** The worlds read once, by the first rule that asks: each rule a test of its own, so a rule that
 *  holds stays guarded while another is red. */
let reading: Promise<{ read: CostReading; many: number; reference: number }> | null = null
const readCubes = () =>
  (reading ??= (async () => {
    const page = (await loadPage(
      resolve(import.meta.dirname, 'costPage.ts'),
      'costCubes',
    )) as typeof import('./costPage.ts')
    const pageErrors: string[] = []
    const read = await runOnDawn(page.run, undefined, pageErrors)
    console.log(JSON.stringify({ preset: read.preset }))
    for (const state of Object.keys(read.works) as State[]) {
      const shown = read.works[state].filter((w) => w.size > 0).map(named)
      console.log(JSON.stringify({ world: state, works: shown }))
    }
    assert.deepEqual([...read.errors, ...pageErrors], [])
    assert.ok(read.held, 'the still world held its image before it was drawn on')
    for (const state of page.STATES)
      assert.ok(read.works[state].length > 0, `the ${state} world encoded work`)
    return { read, many: page.MANY, reference: page.REFERENCE }
  })())

const WITHIN = { timeout: 600_000 }

test('at rest, nothing that follows change works', WITHIN, async () => {
  assert.deepEqual(restFailures((await readCubes()).read), [])
})

test('in a view of nothing, the view probes light no surface', WITHIN, async () => {
  assert.deepEqual(emptyFailures((await readCubes()).read), [])
})

test(
  'no work grows faster than the cubes from the base world, a kind it makes none of included',
  WITHIN,
  async () => {
    const { read, many, reference } = await readCubes()
    assert.deepEqual(
      growthFailures(
        { more: read.works.many, base: read.works.reference },
        { more: many, base: reference },
      ),
      [],
    )
  },
)

test(
  'no work grows faster than the cubes from one to the base world, but the mechanisms it opens',
  WITHIN,
  async () => {
    const { read, reference } = await readCubes()
    const works = { more: read.works.reference, base: read.works.one }
    assert.deepEqual(growthFailures(works, { more: reference, base: 1 }, OPENED), [])
  },
)
