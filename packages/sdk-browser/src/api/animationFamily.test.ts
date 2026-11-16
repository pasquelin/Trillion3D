// The page's `animation` family: the clips and mixers, and the graph whose code arrives on first use.
import test from 'node:test'
import assert from 'node:assert/strict'
import { animation as clips } from '../../../sdk-core/src/world/animation/engine.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../session/host/families.ts'
import { animation } from './animationFamily.ts'

test("the page's animation family keeps every member of the clips' family", () => {
  for (const [name, member] of Object.entries(clips))
    assert.equal(animation[name as keyof typeof clips], member, name)
})

test('a graph fetches its family on first use and plays on its mixer', async () => {
  assert.equal(families.animationGraph.arrived, false, 'nothing fetched before a graph')
  const root = new Object3D(),
    mixer = animation.createMixer(root)
  const hold = animation.clip('hold', 1, [animation.numberTrack('.renderOrder', [0, 1], [7, 7])])
  const graph = await animation.graph(mixer, { states: { idle: { clip: hold } } })
  assert.equal(families.animationGraph.arrived, true)
  mixer.update(0.1)
  assert.equal(graph.state, 'idle')
  assert.equal(root.renderOrder, 7)
  await assert.rejects(animation.graph(mixer, { states: {} }), RangeError)
})
