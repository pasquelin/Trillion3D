// Roots that join a running session after the host rewrote the vertices they draw hold that rewrite
// as the roots there before them: its reach and its pages' boxes. A dynamic chunk the editor edits
// once, right after it joined, is otherwise bounded where its vertices rested: what it raised
// leaves the view's and the shadows' bounds, and is culled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from './appendSession.fixture.ts'
import { webgpuVertexApi } from '../../frame/backend/dynamicVertices.ts'
import { BOX_VALUES, boxEmpty } from '../../../../math/src/geometry/box.ts'

test('a root joining after a rewrite holds its reach and its page boxes', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const [held] = rt.layout.selectionRoots
    const { attributes } = held.pages[0]
    // Its one page risen half a unit: the box its vertices lie in now.
    const boxes = Float64Array.of(-1, -1, 0, 1, 1, 0.5)
    const still = new Float64Array(BOX_VALUES)
    boxEmpty(still, 0)
    assert.ok(webgpuVertexApi(rt).updateVertices(attributes, [], still, 0.5, boxes))
    assert.equal(held.reach, 0.5, 'the root drawing it holds the reach')
    assert.equal((await world.join(1)).refused, undefined)
    const joined = rt.layout.selectionRoots.at(-1)!
    assert.notEqual(joined, held)
    assert.equal(joined.pages[0].attributes, attributes, 'it draws the rewritten vertices')
    assert.equal(joined.reach, 0.5, 'the root that joined after holds the reach')
    assert.deepEqual(joined.pages[0].moved, { min: [-1, -1, 0], max: [1, 1, 0.5] })
  } finally {
    world.dispose()
  }
})
