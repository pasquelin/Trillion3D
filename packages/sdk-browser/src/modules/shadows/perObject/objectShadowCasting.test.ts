// The casting walk of the translucent object shadows' depth pass (`objectShadowCasting.ts`): a node a
// class move gave another blended material casts by the surface it wears alone, the item of the one
// it no longer wears — retired, kept for a move back — casting nothing, so its shadow is one pane's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { countCasting } from './objectShadowCasting.ts'
import type { BlendGpuItem } from '../../../blend/state.ts'
import type { TransparentTable } from '../../../blend/transparent/table.ts'
import type { TranslucentCaster } from '../../../lighting/shadows/perObject/translucentCasters.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'

test('a node given another blended material casts by the pane it wears alone: the item a class move retired casts nothing', () => {
  const node = {} as Object3D
  const pane = { transparent: true, transparentShadow: true, blending: 'normal' }
  const item = (pagedIndex: number, retired: boolean) =>
    ({ drawSource: { node }, surface: pane, pagedIndex, retired }) as unknown as BlendGpuItem
  // Two finest clusters each, at the entries 0-1 and 2-3.
  const table = {
    itemRanges: new Uint32Array([0, 2, 2, 2]),
    isFinest: () => true,
  } as unknown as TransparentTable
  const state = {
    placeOf: new Map<Object3D, number>(),
    casting: new Uint32Array(0),
    ranges: new Uint32Array(0),
    cursors: new Uint32Array(0),
  }
  const casters = [{ rank: 1, node, localBox: [], asked: true, switched: false }]
  countCasting(state, [item(0, true), item(1, false)], casters as TranslucentCaster[], false, table)
  assert.deepEqual([...state.casting], [0, 1], 'the pane it no longer wears casts nothing')
  assert.equal(state.ranges[1], 2, 'one pane’s clusters: a shadow as dense as one pane')
})
