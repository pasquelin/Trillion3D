// The world box the roots an outline names may draw in (`rootsRect.ts`, `rootsBox`): a root let go
// for good (`ClusterRoot.left`) draws nowhere again, though its node still names it till the next
// compaction — a class move's generation left behind, a merged cell let go —, and unites none of its
// box, where its last box widened the outline's rectangle and, its local box let go
// (`letGoForGood`), left it the whole display.
import test from 'node:test'
import assert from 'node:assert/strict'
import { rootsBox } from './rootsRect.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'

/** A root of a box two metres a side, `x` metres along. */
const rootAt = (x: number): ClusterRoot<PageRec> => ({
  world: { elements: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1) },
  pages: [],
  localBox: Float64Array.of(-1, -1, -1, 1, 1, 1),
  worldBox: new Float64Array(6),
})

// Mutant: the roots let go for good united as the others, red.
test('the roots let go for good unite none of their boxes into the box an outline draws over', () => {
  const drawn = rootAt(0),
    leftWithBox: ClusterRoot<PageRec> = { ...rootAt(10), left: true },
    leftWithout: ClusterRoot<PageRec> = { ...rootAt(20), left: true, localBox: undefined }
  const out = new Float64Array(6)
  assert.equal(rootsBox(out, [drawn, leftWithBox, leftWithout], [0, 1, 2], 3), true, 'bounded')
  assert.deepEqual([...out], [-1, -1, -1, 1, 1, 1], 'the root drawn alone')
})

// A root that draws and has no box may draw anywhere: the outline covers the display. Mutant: every
// root with no box skipped, red.
test('a root with no box still leaves the roots unbounded', () => {
  const out = new Float64Array(6)
  const boxless: ClusterRoot<PageRec> = { ...rootAt(0), localBox: undefined }
  assert.equal(rootsBox(out, [rootAt(0), boxless], [0, 1], 2), false)
})
