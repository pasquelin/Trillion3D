// A session names the roots with a record of their own, by increasing rank, as they join: what a frame
// walks in place of every root (`webgpuFrame.ts`). A root joining with none is never walked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSessionDeformation } from './session.ts'
import { deformationRuntime } from './deformationRuntime.fixture.ts'
import { morphedRoots } from './morphedRoots.fixture.ts'
import { updateWebgpuDeformation } from './webgpuFrame.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import type { ClusterRoot, PageRec } from '../geometry/selection/types.ts'

/** `count` roots on rows of their own, those of `morphed` ranks morphed by one target. */
const rootsOf = (count: number, morphed: readonly number[]) =>
  morphedRoots(count, (index) => (morphed.includes(index) ? 0.5 : undefined))

test('the ranks with a record are listed as they join, increasing, those with none left out', () => {
  const roots = rootsOf(6, [1, 4])
  const session = createSessionDeformation(roots.slice(0, 3))
  assert.deepEqual(session.recordRanks, [1])
  session.append(roots.slice(3))
  assert.deepEqual(session.recordRanks, [1, 4])
  assert.equal(session.ranks, 6)
})

/** The morph weights of root `rank` of `roots` (`rootsOf`). */
const weightsOf = (roots: readonly ClusterRoot<PageRec>[], rank: number) =>
  (
    roots[rank].pages[0] as unknown as {
      drawSource: { node: { morphTargetInfluences: number[] } }
    }
  ).drawSource.node.morphTargetInfluences

test('a root a class move retired has its record followed by no frame, and written cold once drawn again', () => {
  const roots = rootsOf(2, [0, 1])
  const session = createSessionDeformation(roots)
  const { rt } = deformationRuntime(new Matrix4(), session.frame, roots)
  const followed: number[] = []
  Object.assign(rt.vis, { deformation: session })
  rt.lights.mobility.invalidate = (rank: number) => followed.push(rank) > 0
  rt.layout.selectionRoots = roots
  session.frame.update(0)
  session.retire(1, true)
  weightsOf(roots, 0)[0] = weightsOf(roots, 1)[0] = 0.75
  updateWebgpuDeformation(rt, { eye: [0, 0, 0] } as never)
  assert.deepEqual(followed, [0], 'the retired root moves nothing: its record is written by none')
  followed.length = 0
  session.retire(1, false)
  updateWebgpuDeformation(rt, { eye: [0, 0, 0] } as never)
  assert.deepEqual(followed, [], 'drawn again: written cold, no motion from where it rested')
  assert.equal(session.frame.dirty[session.entryOf(1)], 1, 'written, its shadows told')
})

test('a frame follows each root with a record, and stops at the roots its cut has drawn yet', () => {
  const roots = rootsOf(6, [1, 4])
  const session = createSessionDeformation(roots)
  const world = new Matrix4()
  const { rt } = deformationRuntime(world, session.frame, roots)
  const followed: number[] = []
  Object.assign(rt.vis, { deformation: session })
  rt.lights.mobility.invalidate = (rank: number) => followed.push(rank) > 0
  const drawn = roots.slice(0, 3)
  rt.layout.selectionRoots = drawn
  session.frame.update(0)
  const mesh = (
    roots[1].pages[0] as unknown as { drawSource: { node: { morphTargetInfluences: number[] } } }
  ).drawSource.node
  mesh.morphTargetInfluences[0] = 0.75
  assert.equal(updateWebgpuDeformation(rt, { eye: [0, 0, 0] } as never), true)
  assert.deepEqual(followed, [1], 'rank 4 has a record, past the roots drawn yet')
  rt.layout.selectionRoots = roots
  followed.length = 0
  ;(
    roots[4].pages[0] as unknown as { drawSource: { node: { morphTargetInfluences: number[] } } }
  ).drawSource.node.morphTargetInfluences[0] = 0.25
  mesh.morphTargetInfluences[0] = 0.5
  updateWebgpuDeformation(rt, { eye: [0, 0, 0] } as never)
  assert.deepEqual(followed, [1, 4])
})

test('a root a class move parked has its reach followed by no frame, nothing of it walked', () => {
  const roots = rootsOf(2, [0, 1])
  const session = createSessionDeformation(roots)
  const { rt } = deformationRuntime(new Matrix4(), session.frame, roots)
  Object.assign(rt.vis, { deformation: session })
  rt.layout.selectionRoots = roots
  session.frame.update(0)
  roots[1].retired = true
  session.retire(1, true)
  roots[1].deformReach = -1
  updateWebgpuDeformation(rt, { eye: [0, 0, 0] } as never)
  assert.equal(roots[1].deformReach, -1, 'its reach held by none')
})
