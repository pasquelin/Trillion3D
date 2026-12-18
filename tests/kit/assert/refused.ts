// The check a test hands `assert.rejects` or `assert.throws` for an engine error: its code, its
// message, its details.
import assert from 'node:assert/strict'
import { EngineError } from '../../../packages/sdk-core/src/contracts/cache.ts'

/** The check of an engine error of `code`, its message matching `message`, and its details equal
 *  to `details` (deeply) or passing `details` when a check of them; `label` says which case. */
export const refusedAs =
  (
    code: string,
    message?: RegExp,
    details?: object | ((details: Record<string, unknown>) => void),
    label?: string,
  ) =>
  (error: unknown) => {
    assert.ok(error instanceof EngineError, label)
    assert.equal(error.code, code, label)
    if (message) assert.match(error.message, message, label)
    if (typeof details === 'function') details(error.details)
    else if (details) assert.deepEqual(error.details, details, label)
    return true
  }
