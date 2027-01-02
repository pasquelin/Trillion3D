// A parent whose world the GPU alone holds: its owner's pass runs ahead of the worlds pass at each
// composition, and its roots are composed again as for any parent that moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session, turn } from './composeSession.fixture.ts'
import { parentsOnGpu, type ParentWrite } from './gpuParents.ts'

test('a parent moved on the GPU has its owner write it before each composition, and its roots composed again', async () => {
  const { rt, rows, device, frame, ready } = session()
  Object.assign(rt.gpu, { device })
  await ready()
  const parents = parentsOnGpu(rt)!,
    parent = {}
  assert.equal(
    parents.compose(parent, turn(0), [{ rows, index: 0, local: turn(0.25) }], true),
    true,
  )
  frame()
  const asked: (number | undefined)[] = []
  const write: ParentWrite = (_open, buffer, slotOf) => {
    assert.ok(buffer.size >= 128, 'the worlds of the parents')
    asked.push(slotOf(parent), slotOf({}))
    return true
  }
  const [first, second] = rt.layout.selectionRoots,
    stamps = [first.worldAt, second.worldAt],
    dispatches = rt.run.gpuComputeDispatches
  assert.equal(parents.move([parent], write), true)
  assert.notEqual(first.worldAt, stamps[0], 'what is keyed by its world is taken again')
  assert.equal(second.worldAt, stamps[1], 'a root of no such parent stands')
  frame()
  assert.deepEqual(asked, [0, undefined])
  assert.ok(rt.run.gpuComputeDispatches > dispatches + 1, 'the write and the worlds')
  assert.equal(parents.move([{}], write), false, 'one the composition does not know')
  parents.move([], null)
  parents.compose(parent, turn(0.5), [], false)
  frame()
  assert.equal(asked.length, 2, 'asked no more')
})
