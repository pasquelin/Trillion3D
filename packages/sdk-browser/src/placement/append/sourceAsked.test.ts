// A row a mesh waits on its hand-over to is listed for the camera's cut to walk, and draws once a
// readback cut after it entered, and after its pages last landed, asks no page of it still to land,
// under the view in place (`webgpuSourceAsked`): the pages its view asks, never every page of its
// primitive, none prefetched — at once, as always, where every page is resident —;
// the budget holding the cut coarser hands it over at once; a view the camera left since says so;
// a page given up for good is waited on by none. A row let go before its hand-over leaves the list —
// the engine's own call (`backendSetters`) drops it —: taken again, it waits for a readback cut
// after it entered anew.
import test from 'node:test'
import assert from 'node:assert/strict'
import { webgpuSourceAsked, webgpuSourceLetGo } from './webgpuAppend.ts'
import { backendSetters } from '../../frame/backend/backendApi.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PlacementRows } from '../rows/rows.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
import { copySelectionUniforms } from '../../gpu/core/selectionCopy.ts'
import {
  askRow,
  createAskingRows,
  dropRow,
  stampAsked,
  type AskingRows,
} from '../../geometry/dag/asking.ts'

/** A runtime whose one root reads row 0 of `rows`: four pages, the first two the view asks. Its
 *  rows asked for or let go are noted, or, given `list`, listed there or dropped from it as the
 *  camera's cut does (`askRoot`). */
function waiting(list?: AskingRows) {
  const rows = { capacity: 1 } as unknown as PlacementRows
  const pages = [0, 1, 2, 3].map((id) => ({ id, geometryPage: {} }))
  const listed: unknown[][] = []
  const state = {
    since: 1 as number | undefined,
    resident: new Set<number>(),
    asked: new Set<object>([pages[0], pages[1]]),
    refused: new Set<object>(),
  }
  const view = createSelectionUniforms()
  const adopted = { uniforms: copySelectionUniforms(view) } as GpuCut
  const run = { coverageBudgetLimited: false, selectionUniforms: view }
  const rt = {
    gpu: { device: {}, cache: {} },
    run: {
      ...run,
      gpuSelection: {
        askWorld: (w: number, on: boolean, held?: number) =>
          !list
            ? (listed.push([w, on]), state.since)
            : on
              ? askRow(list, w, 300, 1, held)
              : void dropRow(list, w),
      },
    },
    layout: {
      selectionRoots: [{ placement: { rows, index: 0 }, packedBase: 20, pages }],
      clusters: { offsetOf: (page: number) => (state.resident.has(page) ? 0 : -1) },
    },
    views: { main: { cut: { adopted } } },
    services: {
      residency: {
        refused: (page: object) => state.refused.has(page),
        prefetch: () => assert.fail('nothing is prefetched'),
      },
      residencySets: { asks: (page: object) => state.asked.has(page) },
    },
  } as unknown as WebgpuPagesRuntime
  const ask = () => webgpuSourceAsked(rt, rows, 0)
  return { ask, rt, rows, state, adopted, listed }
}

test('a row with every page resident draws at once, as it always did, never listed', () => {
  const { ask, state, listed } = waiting()
  state.resident = new Set([20, 21, 22, 23])
  assert.equal(ask(), 'asked')
  assert.deepEqual(listed, [])
})

test('a row is listed for the camera to walk, and waits for a readback cut after it entered', () => {
  const { ask, state, adopted, listed } = waiting()
  state.resident = new Set([20, 21])
  assert.equal(ask(), 'waiting', 'no readback cut on the list yet')
  assert.deepEqual(listed, [[0, true]], 'listed for the camera’s cut')
  stampAsked(adopted, 0)
  assert.equal(ask(), 'waiting', 'a readback cut before it entered')
  stampAsked(adopted, 1)
  assert.equal(ask(), 'asked', 'the pages the view asks are resident; the others are not waited on')
  state.since = undefined
  assert.equal(ask(), 'waiting', 'the list full, it waits its turn')
})

test('a row whose pages landed after its readback was cut waits for one cut on them: the descent reaches the level past them only then', () => {
  const device = { queue: { writeBuffer() {} } } as unknown as GPUDevice
  const { ask, state, adopted } = waiting(createAskingRows(device, {} as GPUBuffer, 0))
  state.resident = new Set([20])
  assert.equal(ask(), 'waiting', 'listed: no readback cut on the list yet')
  stampAsked(adopted, 1)
  assert.equal(ask(), 'waiting', 'an asked page still to land')
  state.resident = new Set([20, 21])
  assert.equal(
    ask(),
    'waiting',
    'its readback was cut before page 21 landed: it asked nothing past it',
  )
  stampAsked(adopted, 2)
  assert.equal(ask(), 'asked', 'a readback cut on the pages it holds asks none still to land')
  assert.equal(ask(), 'asked', 'asked again as it stands, it keeps its revision')
})

test('an asked page still to land holds it, unless given up for good or the budget holds the cut coarser', () => {
  const { ask, rt, state, adopted } = waiting()
  stampAsked(adopted, 1)
  state.resident = new Set([20])
  assert.equal(ask(), 'waiting')
  state.refused.add(rt.layout.selectionRoots[0].pages[1])
  assert.equal(ask(), 'asked', 'a page given up for good is waited on by none')
  state.refused.clear()
  rt.run.coverageBudgetLimited = true
  assert.equal(ask(), 'asked', 'the image a budget allows any mesh')
})

test('a row let go before its hand-over leaves the camera’s list; a row no root reads asks nothing', () => {
  const { rt, rows, listed } = waiting()
  webgpuSourceLetGo(rt, rows, 0)
  assert.deepEqual(listed, [[0, false]], 'its placement let go')
  webgpuSourceLetGo(rt, rows, 1)
  assert.deepEqual(listed, [[0, false]])
})

test('a row let go and taken again waits for a readback cut after it entered anew: never one cut for the mesh that let it go', () => {
  const device = { queue: { writeBuffer() {} } } as unknown as GPUDevice
  const list = createAskingRows(device, {} as GPUBuffer, 0)
  const { ask, rt, rows, state, adopted } = waiting(list)
  state.resident = new Set([20, 21])
  assert.equal(ask(), 'waiting', 'listed, at revision 1')
  stampAsked(adopted, 1)
  webgpuSourceLetGo(rt, rows, 0)
  assert.equal(list.count, 0, 'let go: the camera’s cut walks it no more')
  assert.equal(
    ask(),
    'waiting',
    'taken again: the readback cut for the one that let it go asks nothing of it',
  )
  stampAsked(adopted, 2)
  assert.equal(ask(), 'asked')
})

test('the engine’s own call drops a listed row let go before its hand-over', () => {
  const device = { queue: { writeBuffer() {} } } as unknown as GPUDevice
  const list = createAskingRows(device, {} as GPUBuffer, 0)
  const { ask, rt, rows, state } = waiting(list)
  state.resident = new Set([20, 21])
  ask()
  assert.equal(list.count, 1, 'listed')
  backendSetters(rt).sourceLetGo(rows, 0)
  assert.equal(list.count, 0, 'dropped: the camera’s cut walks it no more')
})

test('a readback cut under a view the camera has left since says so', () => {
  const { ask, rt, state, adopted } = waiting()
  stampAsked(adopted, 1)
  state.resident = new Set([20, 21])
  rt.run.selectionUniforms = copySelectionUniforms(rt.run.selectionUniforms)
  rt.run.selectionUniforms.cameraWorld[0] += 1
  assert.equal(ask(), 'moved')
})
