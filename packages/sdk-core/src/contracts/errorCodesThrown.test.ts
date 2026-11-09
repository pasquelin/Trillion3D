import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { engineErrorOf } from './errorCodes.ts'
import { EngineError } from './cache.ts'

const PACKAGES = join(import.meta.dirname, '../../..')

/** The `.ts` sources of `dir`, tests and installed modules left out. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path)
    return /\.m?ts$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : []
  })
}

/** Every code a source gives an `EngineError`: `new EngineError(` and the helpers naming one
 *  (`sceneNodeFail`, the compiler's `engineError`), a choice between two codes included. */
const THROWN =
  /(?:new EngineError|sceneNodeFail|engineError)\(\s*(?:[^'(),]*\?\s*)?'([A-Z][A-Z0-9_]+)'(?:\s*:\s*'([A-Z][A-Z0-9_]+)')?/g

test('every code the engine throws is in the table of its error codes', () => {
  const thrown = new Set<string>()
  for (const file of sources(PACKAGES))
    for (const match of readFileSync(file, 'utf8').matchAll(THROWN))
      for (const code of match.slice(1)) if (code) thrown.add(code)
  assert.ok(thrown.size > 50, 'the scan finds the codes thrown')
  for (const code of thrown) {
    const error = new EngineError(code, 'x')
    assert.equal(engineErrorOf(error, 'FALLBACK', 'x').code, code, `${code} is not in the table`)
  }
})
