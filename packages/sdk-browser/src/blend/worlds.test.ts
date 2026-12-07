// World box of transparent items. Their MATRIX is not copied: an item carries the one the
// engine holds for its source mesh (`../scene/host/world/placements.ts`), so a move is already written there
// before the frame starts.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { Box3 } from '../../../sdk-core/src/world/math/box3.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { createBlendCopyRecord } from '../geometry/cluster/blendCopyRecord.ts'
import { hostWorldPlacements } from '../scene/host/world/placements.ts'
import { refreshBlendBounds, refreshBlendWorlds } from './worlds.ts'
import { BOX_VALUES } from '../../../math/src/geometry/box.ts'
import { createWebgpuBlendState, type BlendGpuItem } from './state.ts'
import { drawSourceOf } from '../geometry/selection/drawSource.ts'
import type { PageMesh } from '../geometry/pages/pageMesh.ts'
import { appendAll } from '../../../math/src/sequence/lists.ts'

/** A transparent item reduced to what the refresh reads: its matrix, box, geometry, surface. The scene
 *  carries the parent from the start: that is the shape the engine indexes at prepare. */
function item(position: Vector3, cullable = true) {
  const geometry = new Geometry()
  geometry.boundingBox = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
  const parent = new Group()
  const mesh = G.mesh(geometry)
  mesh.position.copy(position)
  parent.add(mesh)
  const worlds = hostWorldPlacements(parent)
  const copy = createBlendCopyRecord(drawSourceOf(mesh), 0, worlds.of(mesh), surfaceOf([]))
  const shaped = {
    matrix: copy.matrix,
    worldBox: cullable ? new Float64Array(BOX_VALUES) : undefined,
    bounds: undefined,
    drawSource: { node: mesh },
    sourceGeometry: geometry,
    surface: copy.surface,
  } as unknown as BlendGpuItem & { drawSource: { node: PageMesh } }
  refreshBlendBounds(shaped)
  return Object.assign(shaped, { parent, worlds })
}

/** The boxes of `items` refreshed, as the list of a state holding them. */
function refreshed(items: BlendGpuItem[]) {
  const state = createWebgpuBlendState()
  appendAll(state.blendGpu, items)
  refreshBlendWorlds(state)
  return state.keyStale.reduce((taken, one) => taken + one, 0)
}

test('the transparent copy reads the world matrix the engine holds, it keeps no snapshot of it', () => {
  const mesh = G.mesh(new Geometry())
  mesh.position.set(1, 2, 3)
  const worlds = hostWorldPlacements(mesh)
  const copy = createBlendCopyRecord(drawSourceOf(mesh), 7, worlds.of(mesh), surfaceOf([]))
  assert.equal(
    copy.matrix.elements,
    worlds.of(mesh).elements,
    'the sixteen numbers ARE the ones the engine holds: the container borrows them, it copies none',
  )
  assert.equal(copy.drawSource?.node, mesh)
  assert.equal(copy.renderOrder, 7)
  mesh.position.set(4, 5, 6)
  worlds.refresh()
  assert.deepEqual(
    Array.from(copy.matrix.elements).slice(12, 15),
    [4, 5, 6],
    'the move is already there',
  )
})

test('a world box follows the mesh matrix, a direct move as well as a parent move', () => {
  const mobile = item(new Vector3(0, 0, 0))
  assert.deepEqual(Array.from(mobile.bounds!), [-1, -1, -1, 1, 1, 1])

  mobile.drawSource.node.position.set(0, 5, 0)
  mobile.worlds.refresh()
  assert.equal(refreshed([mobile]), 1)
  assert.deepEqual(Array.from(mobile.bounds!), [-1, 4, -1, 1, 6, 1])

  mobile.parent.position.set(10, 0, 0)
  mobile.worlds.refresh()
  refreshed([mobile])
  assert.deepEqual(Array.from(mobile.bounds!), [9, 4, -1, 11, 6, 1], 'the parent carries the child')
})

test('a shear is not decomposed: the box stays that of the requested matrix', () => {
  const cisaille = item(new Vector3(0, 0, 0))
  // `y` pushes `x`: the unit box then covers x ∈ [-4, 4], which no TRS product yields. The pose
  // is SET, as `setTransform` does: the engine takes it as-is.
  cisaille.drawSource.node.matrixAutoUpdate = false
  cisaille.drawSource.node.matrix.set(1, 3, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
  cisaille.worlds.refresh()
  refreshed([cisaille])
  assert.deepEqual(Array.from(cisaille.bounds!), [-4, -1, -1, 4, 1, 1])
})

test('an item that cannot be rejected, with no local box, or whose matrix carries a NaN', () => {
  const libre = item(new Vector3(1, 0, 0), false)
  assert.equal(libre.bounds, undefined, 'without a box buffer, the item is never rejected')
  assert.equal(refreshed([libre]), 0, 'and it is not even visited')

  const sansBoite = item(new Vector3(1, 0, 0))
  sansBoite.sourceGeometry.boundingBox = null
  refreshBlendBounds(sansBoite)
  assert.equal(sansBoite.bounds, undefined, 'no local box, so no rejection')

  const douteux = item(new Vector3(0, 0, 0))
  douteux.drawSource.node.position.x = Number.NaN
  douteux.worlds.refresh()
  refreshBlendBounds(douteux)
  assert.equal(douteux.bounds, undefined, 'non-finite bounds do not hide a transparent')
})

// An item let go for good (`letGoForGood`, `BlendGpuItem.left`) stays at its rank till the next
// compaction, drawn never again: no walk of the poses reads it. Mutant: the item let go walked as
// the others, red.
test('an item let go for good is walked no more: its box is not taken again, its winding flips no plan', () => {
  const left = Object.assign(item(new Vector3(0, 0, 0)), { left: true as const })
  left.drawSource.node.scale.set(-1, 1, 1)
  left.worlds.refresh()
  const state = createWebgpuBlendState()
  state.blendGpu.push(left)
  assert.equal(refreshBlendWorlds(state), false, 'no plan made again for it')
  assert.equal(state.keyStale[0], 0, 'its record not written again')
})
