// The scene changes a session takes in place (`sceneApi.ts`): whether it stopped is the engine's
// answer, asked once a join ended whatever the session's state — a session disposed, or its check
// refusing, still answers — so that a close is never said as a refusal (`refusalOf`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Engine } from '../session/engine/types.ts'
import { createExplorerSceneApi } from './sceneApi.ts'

/** The scene API of a session over `engine`, its check refusing every call: a session disposed. */
const disposed = (engine: Partial<Engine>) =>
  createExplorerSceneApi({
    check: () => {
      throw new Error('MeasuredWorld disposed')
    },
    engine: engine as Engine,
  } as unknown as Parameters<typeof createExplorerSceneApi>[0])

test('a session says it stopped as its engine does, its check refusing or not', () => {
  assert.equal(disposed({ stopped: () => true }).stopped(), true, 'its engine stopped')
  assert.equal(disposed({ stopped: () => false }).stopped(), false, 'its engine live')
  assert.equal(disposed({}).stopped(), false, 'an engine that never stops')
})
