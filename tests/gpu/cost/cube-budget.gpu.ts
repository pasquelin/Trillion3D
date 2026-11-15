// The cost of an image follows what it shows (#1598), on the cube chart (`bench/kit/charts/cube.ts`):
// the work each pass dispatches and draws — workgroups and vertices, an indirect call's read back
// from its arguments (`passWork.ts`) — in four worlds of one size (`costPage.ts`): one cube turning,
// `MANY` turning, one standing still and drawn on, one turning out of a view of nothing. Facts of
// the encoding, not times: the time an image takes is the bench's (`bench/runner/README.md`). Each
// rule bounds a kind of work by what it must do, `work ≤ a · content + b`:
//
//   at rest      a pass that follows change does nothing where nothing changed: content 0, b 0
//                  the motion blur's pass                      green
//                  the shadow pages' draws (`vsm.` passes)     green by reading, not verified
//                  the cluster selection's pass                RED by reading: it selects anew
//                                                              each image (`geometry/dag/encode.ts`,
//                                                              `encodeDagKernels`); cure: the
//                                                              cut kept while the camera, the
//                                                              poses and the residency stand
//                  the radiance cache's trace                  RED: the pool spends its budget
//                                                              each image (`pool/poolWgsl.ts`,
//                                                              `priorityBucket`); cure: trace only
//                                                              the probes a change staled — the
//                                                              owner's decision (O2) first
//   empty view   the screen probes light no surface where none is seen: every program of the pass
//                dispatches at most one workgroup a call (a count, a sizing), b; but the two looks at
//                the image's tiles that find where there is content (`placeUniform`, `tileClassify`)
//                  the programs dispatched over the probes or the classified tiles   green
//                  `adaptiveMark`, `adaptiveSpawn`, `adaptiveWrite` (over the whole grid), the
//                  gather's `fixup` and `mip` (over the whole atlas), the short-range `occlusion`
//                  and the `temporal` pass (over the whole image), `stochasticOffsets` where the
//                  level interpolates so (`lighting/bounce/screen/encode.ts`)       RED; cure:
//                  each dispatched over what the placement and the classification found
//   many cubes   no work grows faster than the cubes: for each kind of work one cube makes,
//                work(MANY) ≤ MANY · work(1)                   green by reading, not verified
//
// The worlds' work by kind is printed, one JSON line a world. A red rule names its kinds of work.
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
  SCREEN_PROBE_PASS,
  VSM_PASS_PREFIX,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import type { CostReading, State } from './costPage.ts'
import type { Work } from './passWork.ts'

/** A kind of work, as a failure names it. */
const named = ({ pass, program, kind, calls, size }: Work) =>
  `${pass} | ${program || '(no program)'} | ${kind}: ${size} in ${calls} calls`

/** What follows change, by the kinds of work it makes. */
const RESTING: readonly { name: string; holds: (work: Work) => boolean }[] = [
  { name: 'the motion blur', holds: (w) => w.pass === MOTION_BLUR_PASS },
  {
    name: "the shadow pages' draws",
    holds: (w) => w.pass.startsWith(VSM_PASS_PREFIX) && w.kind === 'draw',
  },
  { name: 'the cluster selection', holds: (w) => w.pass === DAG_SELECTION_PASS },
  { name: "the radiance cache's trace", holds: (w) => w.program.includes('CACHE_TRACE') },
]

/** The looks at the image's tiles that find where the screen probes have content. */
const LOOKS = ['placeUniform', 'tileClassify']

/** The rules' failures over `read`, its many world of `cubes` cubes, each a line. */
function failuresOf({ works }: CostReading, cubes: number) {
  const failures: string[] = []
  for (const { name, holds } of RESTING)
    for (const work of works.rest.filter((w) => holds(w) && w.size > 0))
      failures.push(`at rest, ${name} works: ${named(work)}`)
  const lights = (w: Work) => w.pass === SCREEN_PROBE_PASS && w.kind === 'dispatch'
  // A program is named by its label, its module's and its entry point (`passWork.ts`): the last word.
  const looks = (w: Work) => LOOKS.includes(w.program.split(' ').pop()!)
  for (const work of works.empty.filter((w) => lights(w) && !looks(w) && w.size > w.calls))
    failures.push(`in a view of nothing, the screen probes work: ${named(work)}`)
  const key = (w: Work) => `${w.pass}\u0000${w.program}\u0000${w.kind}`
  const many = new Map(works.many.map((w) => [key(w), w]))
  for (const one of works.one.filter((w) => w.size > 0)) {
    const more = many.get(key(one))
    if (more && more.size > cubes * one.size)
      failures.push(
        `with ${cubes} cubes, ${named(more)}: past ${cubes} times one cube's ${one.size}`,
      )
  }
  return failures
}

test(
  "an image's work follows what it shows: nothing at rest for what did not change, no surface lit in a view of nothing, none faster than the cubes",
  { timeout: 600_000 },
  async () => {
    const page = (await loadPage(
      resolve(import.meta.dirname, 'costPage.ts'),
      'costCubes',
    )) as typeof import('./costPage.ts')
    const pageErrors: string[] = []
    const read = await runOnDawn(page.run, undefined, pageErrors)
    for (const state of Object.keys(read.works) as State[]) {
      const shown = read.works[state].filter((w) => w.size > 0).map(named)
      console.log(JSON.stringify({ world: state, works: shown }))
    }
    assert.deepEqual([...read.errors, ...pageErrors], [])
    assert.ok(read.held, 'the still world held its image before it was drawn on')
    for (const state of page.STATES)
      assert.ok(read.works[state].length > 0, `the ${state} world encoded work`)
    assert.deepEqual(failuresOf(read, page.MANY), [])
  },
)
