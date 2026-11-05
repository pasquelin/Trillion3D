import test from 'node:test'
import assert from 'node:assert/strict'
import { settingsRevision, trackSettings } from '../../../sdk-core/src/contracts/settingRules.ts'
import type { EngineContext } from '../session/engine/types.ts'
import { createExplorerSelectionApi } from './selectionApi.ts'

test('setPixelError moves the revision for another value alone, and refuses what is not one', () => {
  const context = trackSettings({ pixelError: 1 } as EngineContext)
  let checks = 0
  const api = createExplorerSelectionApi({ context, check: () => void checks++ })
  const moves = (value: number) => {
    const revision = settingsRevision(context)
    api.setPixelError(value)
    return settingsRevision(context) !== revision
  }
  assert.equal(moves(1), false)
  assert.equal(moves(2), true)
  assert.equal(context.pixelError, 2)
  assert.equal(moves(2), false)
  assert.equal(checks, 3, 'checked at each write, the same value too')
  assert.throws(() => api.setPixelError(NaN), /Invalid pixelError/)
  assert.equal(context.pixelError, 2)
})
