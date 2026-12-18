// A cut adopted is sent every world (`cut.ts`, `sendEveryWorld`): a host pose its send lands on a
// root a parent composes on the GPU is composed again by the next worlds pass
// (`composeHostWrites`), never left standing over the composed pose — as every send of the frame
// does (`../render/worldUpload.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { sendEveryWorld } from './cut.ts'
import { createComposeState } from '../../placement/compose/gpuComposeState.ts'
import { takeMoved } from '../../placement/roots/rootMoves.ts'
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import type { GpuSelection } from '../../gpu/core/selection.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

test('a host pose an adopted cut is sent over a composed root is composed again', () => {
  const compose = createComposeState(3)
  compose.composed.whole = false
  // Root 1 a parent composes; roots 0 and 2 the host's own.
  compose.parentOf[1] = 0
  const roots = [0, 1, 2].map(() => ({ world: { elements: new Float32Array(MATRIX_VALUES) } }))
  const rt = {
    layout: { worldUpdates: new Float32Array(3 * MATRIX_VALUES) },
    compose,
  } as unknown as WebgpuPagesRuntime
  // The send moved roots 1 and 2: their host poses differ from the cut's.
  const cut = { updateWorlds: () => Int32Array.of(1, 2) } as unknown as GpuSelection
  sendEveryWorld(rt, cut, roots as unknown as ClusterRoot<PageRec>[], 0)
  assert.deepEqual([...(takeMoved(compose.composed) ?? [])], [1], 'the composed root, alone')
})
