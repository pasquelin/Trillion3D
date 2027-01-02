// A forest of the test DAG, for the tests of the boxes of the finer groups that came in
// (`finerBoxes.test.ts`): two copses a meadow apart, and the ground's pages under them.
import assert from 'node:assert/strict'
import { dagFixture } from '../../../geometry/selection/dag.fixture.ts'
import { packed } from '../../../geometry/dag/selection/selectionHelpers.fixture.ts'
import { packDagSelection } from '../../../geometry/dag/pack/pack.ts'
import { appendDagRoots } from '../../../geometry/dag/pack/packAppend.ts'
import { dagRootCounts } from '../../../geometry/dag/pack/packCapacity.ts'
import { createDagResidencyUpload } from '../../../geometry/dag/residencyUpload.ts'
import { pageResidency } from '../../../geometry/dag/readiness.fixture.ts'
import { dagPageUrls } from '../../../geometry/dag/pack/pack.fixture.ts'
import { worldMoved } from '../../../geometry/selection/rootWorld.ts'
import { createFinerBoxes, shadowsFollowFiner } from './finerBoxes.ts'
import type { FollowRuntime } from './followChanges.ts'

const PAGE = 16
/** Metres between two trees of a copse. */
const APART = 8

/** Metres of meadow between the two copses. */
export const GAP = 4096
/** Two square copses of `trees` trees in all, of `models` models in turn, the first `held` of them packed:
 *  `append` has the others join. `surface`: what their records say of it; `reaching`: the shape of
 *  `leaf1` reaches past its coarser cluster. */
export function forest(
  trees: number,
  { held = trees, models = 1, surface = {}, reaching = false } = {},
) {
  const made = Array.from({ length: models }, () => packed(dagFixture()).roots[0])
  for (const page of made[0].pages) Object.assign(page, surface)
  if (reaching) made[0].pages[1].max[0] = 0.6
  const roots = [made[0]]
  const side = Math.ceil(Math.sqrt(trees / 2))
  const placed = Array.from({ length: trees }, (_, k) => {
    const world = { elements: Array.from(roots[0].world.elements) },
      east = k % 2,
      at = k >> 1
    world.elements[12] = (at % side) * APART + east * (side * APART + GAP)
    world.elements[14] = Math.floor(at / side) * APART
    const localBox = Float64Array.of(-2, -0.5, 0, 2, 0.5, 0)
    return { ...made[k % models], world, localBox, worldBox: new Float64Array(6), boxAt: undefined }
  })
  const counts = dagRootCounts(placed)
  // A batch that joins fills groups of its own: a room past the placements.
  const room = held < trees ? { worlds: 2 * trees, levels: 16 } : {}
  const dag = packDagSelection(placed.slice(0, held), { ...counts, ahead: true, ...room })
  const upload = createDagResidencyUpload({ packed: dag, cold: () => {} })
  const names = dagPageUrls(dag)
  const finer = createFinerBoxes()
  let everyFrame = () => {}
  const onFrame = (each: () => void) => (everyFrame = each)
  const read = { visits: 0, most: 0, frames: 0 }
  // Each placement a frame reads is asked its mark once, but a parked one.
  for (const root of placed) {
    let mark = 0
    Object.defineProperty(root, 'mark', {
      get: () => (read.visits++, mark),
      set: (to: number) => (mark = to),
    })
  }
  const rt = {
    lights: { store: { count: 1 }, finer },
    layout: {
      selectionRoots: placed,
      placement: dag.pageIndex,
      recordOf: (page: number) => roots[0].pages[page % roots[0].pages.length],
    },
    run: { gpuSelection: { finer: upload.finer } },
  } as unknown as FollowRuntime
  const reside = (urls: string[]) =>
    upload(pageResidency(Uint32Array.from(names, (url) => (urls.includes(url) ? 1 : 0))))
  /** One frame with `urls` resident, no plan reading its boxes. */
  const frame = (urls: string[]) => {
    reside(urls)
    shadowsFollowFiner(rt, 0.001)
  }
  const land = (...urls: string[]) => {
    finer.settled()
    reside(urls)
    Object.assign(read, { visits: 0, most: 0, frames: 0 })
    do {
      const before = read.visits
      everyFrame()
      shadowsFollowFiner(rt, 0.001)
      read.frames++
      read.most = Math.max(read.most, read.visits - before)
      assert.ok(read.frames < 1000, 'an arrival is told in the end')
    } while (finer.owed)
    return Array.from({ length: finer.count() }, (_, k) => {
      const { min, max, ...facts } = finer.read(k)
      return { ...facts, min: [...min], max: [...max] }
    })
  }
  /** Tree `w` stands at `x`. */
  const move = (w: number, x: number) => {
    placed[w].world.elements[12] = x
    worldMoved(placed[w], w)
  }
  /** The boxes declared since, consumed. */
  const told = () => {
    const boxes = finer.count()
    finer.settled()
    return boxes
  }
  const append = () => {
    assert.ok(appendDagRoots(dag, placed.slice(held)))
    upload.append()
  }
  return { placed, land, frame, finer, read, move, append, onFrame, told, pages: upload.finer }
}
export type Boxes = ReturnType<ReturnType<typeof forest>['land']>

/** The ground's pages under boxes. */
export function pagesOf(boxes: Pick<Boxes[number], 'min' | 'max'>[]) {
  const pages = new Set<string>()
  for (const { min, max } of boxes)
    for (let x = Math.floor(min[0] / PAGE); x <= Math.floor(max[0] / PAGE); x++)
      for (let z = Math.floor(min[2] / PAGE); z <= Math.floor(max[2] / PAGE); z++)
        pages.add(`${x},${z}`)
  return pages
}
