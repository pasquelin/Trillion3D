// `world.diagnostic.meshEdges` lays the edges of what the image shows over whatever view is drawn,
// as the reference's `MeshEdges` over its lit view: kept by the world, put on every session it
// opens, written into the open one in place, a value out of range refused and nothing changed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldDiagnostic } from './handles.ts'
import type { MeasuredWorld } from '../explorer.ts'
import { createExplorerDiagnosticApi } from '../../api/diagnosticApi.ts'
import type { Engine } from '../engine/types.ts'
import { resolveMeshEdges } from './meshEdgesOption.ts'
import { Color } from '../../../../sdk-core/src/world/math/color.ts'

/** A session that records the edges put on it. */
function session() {
  const put: unknown[] = []
  const opened = { setDiagnostic() {}, setMeshEdges: (edges: unknown) => put.push(edges) }
  return { opened: opened as unknown as MeasuredWorld, put }
}

test('edges are each surface’s colour by default, or one colour at an opacity; none is none', () => {
  assert.deepEqual(resolveMeshEdges(true), { color: null, opacity: 1 })
  for (const none of [false, null, undefined]) assert.equal(resolveMeshEdges(none), null)
  const half = resolveMeshEdges({ color: 0xffffff, opacity: 0.5 })!
  assert.deepEqual(
    [half.color!.map((c) => Math.round(c * 255)), half.opacity],
    [[255, 255, 255], 0.5],
  )
  const grey = new Color('#808080')
  assert.deepEqual(
    resolveMeshEdges({ color: '#808080' })!.color,
    [grey.r, grey.g, grey.b],
    'linear, as a colour holds it',
  )
  assert.deepEqual(resolveMeshEdges({ opacity: 0 }), { color: null, opacity: 0 })
  assert.deepEqual(
    resolveMeshEdges({ color: null, opacity: 0.5 }),
    { color: null, opacity: 0.5 },
    'a null colour: each surface’s own',
  )
  for (const opacity of [-0.1, 1.5, Number.NaN, '1' as never])
    assert.throws(() => resolveMeshEdges({ opacity }), /meshEdges\.opacity/)
})

test('the world keeps its edges, writes them into the open session and puts them on the next', () => {
  let asked = 0
  const live = session()
  let current: MeasuredWorld | null = live.opened
  const diagnostic = worldDiagnostic(
    () => current,
    false,
    () => asked++,
  )
  const { handle } = diagnostic
  assert.equal(handle.meshEdges, null, 'none by default')
  handle.meshEdges = true
  assert.deepEqual(handle.meshEdges, { color: null, opacity: 1 })
  assert.deepEqual(live.put, [{ color: null, opacity: 1 }], 'the open session takes them')
  assert.equal(asked, 1, 'a frame is asked')
  assert.throws(() => (handle.meshEdges = { opacity: 2 }), TypeError)
  assert.deepEqual(handle.meshEdges, { color: null, opacity: 1 }, 'refused: kept')
  assert.equal(live.put.length, 1)
  current = null
  const next = session()
  diagnostic.apply(next.opened)
  assert.deepEqual(next.put, [{ color: null, opacity: 1 }], 'a session opened later wears them')
  handle.meshEdges = false
  const bare = session()
  diagnostic.apply(bare.opened)
  assert.deepEqual(bare.put, [], 'none: nothing put')
})

test('the session hands the engine the edges it is given', () => {
  const told: unknown[] = []
  const engine = { setMeshEdges: (edges: unknown) => told.push(edges) } as unknown as Engine
  let checked = 0
  const api = createExplorerDiagnosticApi({
    check: () => void checked++,
    engine,
    setMode() {},
    setHlodCell() {},
  })
  const edges = resolveMeshEdges(true)
  api.setMeshEdges(edges)
  api.setMeshEdges(null)
  assert.deepEqual(told, [edges, null])
  assert.equal(checked, 2, 'a disposed session refuses it')
})
