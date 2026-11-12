// A scene mesh moved by a write of its pose (`node.position.set`) is looked at again by the coplanar layers
// (`../../frame/render/movedBatch.ts`), as a row's move is (`../webgpuPlacements.ts`): a poster slid along a wall takes the
// layer of where it lies now. A group moved, every mesh under it; a mesh the write left where it stands, none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hostScene } from '../../frame/render/hostWrite.fixture.ts'
import type { SessionCoplanar } from './sessionCoplanar.ts'

test('a scene mesh moved is looked at again by the coplanar layers, each mesh under a group moved once, no other', () => {
  const { meshes, holder, rt, image } = hostScene(4)
  const looked: number[] = []
  rt.vis.coplanar = {
    looked: (rank: number) => void looked.push(rank),
  } as unknown as SessionCoplanar
  meshes[1].position.set(0.5, 0, 0)
  image()
  assert.deepEqual(looked, [1], 'the mesh moved alone')
  looked.length = 0
  holder.position.x += 1
  image()
  assert.deepEqual(
    looked.toSorted((a, b) => a - b),
    [0, 1, 2, 3],
    'every mesh under the group',
  )
  looked.length = 0
  image()
  assert.deepEqual(looked, [], 'nothing moved, nothing looked at')
})
