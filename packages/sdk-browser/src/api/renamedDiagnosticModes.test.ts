// A view mode named as it was before the engine renamed it (`RENAMED.diagnosticMode`) is shown under
// its new name, as its twin named so: the world's `diagnostic.mode`, and a session's `setDiagnostic`.
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { RENAMED } from '../../../sdk-core/src/contracts/renamedNames.ts'
import type { DiagnosticMode } from '../../../sdk-core/src/diagnostic/views.ts'
import { createExplorerDiagnosticApi, diagnosticOf } from './diagnosticApi.ts'
import { headless, type Headless } from './headlessFamily.ts'

let createWorld: Headless['createWorld']
before(async () => {
  createWorld = (await headless()).createWorld
})

const ROWS = Object.entries(RENAMED.diagnosticMode)

test('every renamed view mode is a mode the engine declares', () => {
  for (const [old, name] of ROWS) {
    assert.ok(diagnosticOf(name), `${name} declared`)
    assert.equal(diagnosticOf(old), undefined, `${old} no longer`)
  }
})

test('a view mode written to the world under its old name is shown and read under its new one', (t) => {
  t.mock.method(console, 'warn', () => {})
  let shown = 0
  for (const [old, name] of ROWS) {
    const made = createWorld(),
      twin = createWorld()
    twin.diagnostic.mode = name
    made.diagnostic.mode = old
    assert.equal(made.diagnostic.mode, twin.diagnostic.mode, `${old} as ${name}`)
    if (twin.diagnostic.mode === name) shown++
    for (const world of [made, twin]) world.dispose()
  }
  assert.ok(shown > 0, `${shown} renamed modes shown here`)
})

test('a session asked for a view mode under its old name shows its new one', (t) => {
  t.mock.method(console, 'warn', () => {})
  let shown = 0
  for (const [old, name] of ROWS) {
    if (!diagnosticOf(name)?.available) continue
    const asked: string[] = []
    const api = createExplorerDiagnosticApi({
      check() {},
      engine: { setDiagnostic: (mode: string) => asked.push(mode) } as never,
      setMode: (mode) => asked.push(mode),
      setHlodCell() {},
    })
    api.setDiagnostic(old as DiagnosticMode)
    assert.deepEqual(asked, [name, name], `${old} as ${name}`)
    shown++
  }
  assert.ok(shown > 0, `${shown} renamed modes available here`)
})
