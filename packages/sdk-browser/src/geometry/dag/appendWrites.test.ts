// Roots appended in place send what they added: their worlds and exact translations, they alone —
// never every world of the room —, and the tree nodes and member slots they joined, into the tree's
// own table (`tree/treeTable.ts`). On a generated field of 1600 placements, 400 appended into a room of
// 3200. Each takes as its previous pose the one its first drawn frame posed (`../previousPoses.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from './placement/placementTree.fixture.ts'
import { createGpuDagSelection } from './selection/selection.ts'
import { packDagSelection } from './pack/pack.ts'
import { dagRootCounts } from './pack/packCapacity.ts'
import { hostStretches } from './hostStretches.fixture.ts'

import { kernelUniforms } from './selection/selectionHelpers.fixture.ts'
import { wideCamera } from '../selection/dag.fixture.ts'
import { recordWordAt } from '../../gpu/core/recordTexture.fixture.ts'
import { WORLD_TABLE } from './worlds/worldTable.ts'

import { BACKEND, type FakeTexture } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { viewTexture } from '../../../../../tests/kit/fakeDevice/fakeWorldPose.ts'

test('an append sends the worlds it added, not the room’s', async () => {
  installGpuGlobals()
  const roots = placementField(40, 6),
    counts = dagRootCounts(roots)
  const capacity = { pages: 2 * counts.pages, nodes: 2 * counts.nodes, worlds: 2 * roots.length }
  const packed = packDagSelection(roots.slice(0, 1200), capacity)
  const gpu = fakeDevice({ ...BACKEND, packed })
  const selection = (await createGpuDagSelection(gpu.device, packed, {
    roots: hostStretches(packed),
  }))!
  const before = gpu.textureWrites.length
  assert.equal(selection.appendRoots(roots.slice(1200)), true)
  const into = (label: string) =>
    gpu.textureWrites
      .slice(before)
      .filter(({ destination }) => (destination.texture as { label?: string }).label === label)
  const texels = (label: string) =>
    into(label).reduce((sum, { size }) => {
      // The record tables write `[texels, rows, 1]` (`recordTexture.ts`).
      const [w = 1, h = 1, d = 1] = size as number[]
      return sum + w * h * d
    }, 0)
  // 400 worlds of four texels and their translations of two, joined into a few writes.
  const sent = texels('Trillion3D DAG worlds')
  assert.ok(sent > 0 && sent <= 400 * 6 + 2 * 16, `${sent} texels, the room ${capacity.worlds * 6}`)
  // The groups they joined and the 400 member slots they took, in the tree's own table; no node
  // and no word of order in the node or cold tables.
  const tree = texels('Trillion3D DAG placement tree'),
    groups = Math.ceil(400 / 64)
  assert.ok(tree >= 400 && tree <= 400 + groups * 24 + 64, `${tree} words of the tree`)
  selection.dispose()
})

// An appended placement a parent composes stands, at its first drawn frame, where that frame's
// roots pass composed it, not at the pose the append sent (#1598).
test('a placement appended in place takes as its previous pose the one its first drawn frame posed', async () => {
  installGpuGlobals()
  const roots = placementField(40, 6),
    counts = dagRootCounts(roots)
  const capacity = { pages: 2 * counts.pages, nodes: 2 * counts.nodes, worlds: 2 * roots.length }
  const packed = packDagSelection(roots.slice(0, 1200), capacity)
  const gpu = fakeDevice({ ...BACKEND, packed })
  const selection = (await createGpuDagSelection(gpu.device, packed, {
    roots: hostStretches(packed),
  }))!
  assert.equal(selection.appendRoots(roots.slice(1200)), true)
  selection.keepPoses()
  selection.posesDrawn()
  // The frame's roots pass composes placement 1200 at a scale the append never sent.
  const worlds = viewTexture(selection.worlds),
    kept = selection.poses.table.texture as unknown as FakeTexture
  const scale = (texture: FakeTexture) =>
    new Float32Array(texture.words!.buffer, texture.words!.byteOffset)
  scale(worlds)[recordWordAt(WORLD_TABLE, worlds, 'Matrix', 1200)] = 7
  selection.dispatch(kernelUniforms(packed, roots, wideCamera(), 0))
  assert.equal(scale(kept)[recordWordAt(WORLD_TABLE, kept, 'Matrix', 1200)], 7)
  selection.dispose()
})
