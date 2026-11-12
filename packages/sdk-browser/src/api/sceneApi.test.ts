// The scene changes a session takes in place (`sceneApi.ts`): whether it stopped is the engine's
// answer, asked once a join ended whatever the session's state — a session disposed, or its check
// refusing, still answers — so that a close is never said as a refusal (`refusalOf`). A row a mesh
// waited on and let go before its hand-over is told the engine after the session's check, and a
// session over an engine that cannot be told has no such call.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Engine } from '../session/engine/types.ts'
import type { PlacementRows } from '../placement/rows/rows.ts'
import { createExplorerSceneApi } from './sceneApi.ts'

/** The scene API of a session over `engine`, its check `check`. */
const sessionOver = (engine: Partial<Engine>, check: () => void) =>
  createExplorerSceneApi({
    check,
    engine: engine as Engine,
  } as unknown as Parameters<typeof createExplorerSceneApi>[0])

/** The scene API of a session over `engine`, its check refusing every call: a session disposed. */
const disposed = (engine: Partial<Engine>) =>
  sessionOver(engine, () => {
    throw new Error('MeasuredWorld disposed')
  })

test('a session says it stopped as its engine does, its check refusing or not', () => {
  assert.equal(disposed({ stopped: () => true }).stopped(), true, 'its engine stopped')
  assert.equal(disposed({ stopped: () => false }).stopped(), false, 'its engine live')
  assert.equal(disposed({}).stopped(), false, 'an engine that never stops')
})

test('a session tells its engine a row let go after its check, and has no such call over an engine that cannot be told', () => {
  const told: unknown[][] = []
  const rows = { capacity: 4 } as unknown as PlacementRows
  const engine = { sourceLetGo: (at: PlacementRows, row: number) => void told.push([at, row]) }
  const live = sessionOver(engine, () => void told.push(['checked']))
  live.sourceLetGo!(rows, 3)
  assert.deepEqual(told, [['checked'], [rows, 3]], 'checked, then told')
  assert.equal(sessionOver({}, () => {}).sourceLetGo, undefined, 'none to tell')
})
