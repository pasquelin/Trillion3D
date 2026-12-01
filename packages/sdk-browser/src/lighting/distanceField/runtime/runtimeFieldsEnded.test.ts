// The trees whose builds ended are handed to the scene's one reader from the version it last read (`endedSince`, #1606): in the
// order they ended, each once, a failed build's too; none where the reader asks a version the fields no longer hold, past
// `CLOSED_HELD` or ahead of them, which reads the roots again as a whole. The builds asked and built are counted for a load's
// indicator.
// Mutants, each red: in `fieldLine.ts`, `s/closed.length = 0/void 0/` (handed twice); `s/fields.closedFrom += gone/void 0/` (a
// version lost read as held); in `runtimeFields.ts`, `s/  fields.asked++\n//` (the count asked).
import test from 'node:test'
import assert from 'node:assert/strict'
import { nothing } from '../../../../../sdk-core/src/runtime/nothing.ts'
import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { newBuildClock } from './buildClock.ts'
import { close, CLOSED_HELD, endedSince, type Build, type Fields } from './fieldLine.ts'
import { createRuntimeFields } from './runtimeFields.ts'
import { dropping, root, settle, tasksIn, treeOf } from './runtimeFields.fixture.ts'

test('the trees ended are handed once, in the order they ended, and the builds asked and built are counted', async () => {
  const fields = createRuntimeFields(() => dropping, tasksIn(), assert.ifError, nothing)
  const trees = [treeOf(1), treeOf(2)]
  fields.fieldOf(root(trees[0]))
  assert.equal(fields.asked, 1)
  assert.equal(fields.built, 0)
  await settle()
  assert.equal(fields.built, 1)
  assert.deepEqual(fields.endedSince(0), [trees[0]])
  assert.deepEqual(fields.endedSince(1), [], 'handed once')
  fields.fieldOf(root(trees[1]))
  fields.fieldOf(root(trees[1]))
  assert.equal(fields.asked, 2, 'one build a tree')
  await settle()
  assert.equal(fields.version, 2)
  assert.equal(fields.built, 2)
  assert.equal(fields.endedSince(0), undefined, 'a version let go')
  assert.deepEqual(fields.endedSince(1), [trees[1]])
  assert.equal(fields.endedSince(3), undefined, 'a version ahead of the fields')
})

/** Fields as `close` reads them, and a build of `tree` to end. */
function line(): Fields {
  return {
    ...{ abort: new AbortController(), version: 0, closed: [], closedFrom: 0 },
    ...{ queued: 0, asked: 0, built: 0, builtField: nothing },
  } as unknown as Fields
}
const buildOf = (tree: RayTracingTree) =>
  ({ tree, into: {}, clock: newBuildClock(), end: nothing }) as unknown as Build

test('a build that ends with no field is handed too; a reader past what the fields hold is told so, and reads on from where it stands', () => {
  const fields = line()
  const trees = Array.from({ length: CLOSED_HELD + 1 }, () => ({}) as RayTracingTree)
  for (const tree of trees) close(fields, buildOf(tree))
  assert.equal(fields.version, CLOSED_HELD + 1)
  assert.equal(endedSince(fields, 0), undefined, 'the oldest let go')
  const held = endedSince(fields, fields.closedFrom)!
  assert.deepEqual(held, trees.slice(trees.length - held.length), 'the latest, in order')
  close(fields, buildOf(trees[0]))
  assert.deepEqual(endedSince(fields, CLOSED_HELD + 1), [trees[0]])
  assert.ok(fields.closed.length === 0, 'nothing held once read')
})
