import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettingsInto, type SettingValues } from './settingRules.ts'
import { MESH_FIELD_TRACE_RULES } from './meshFieldTraceOptions.ts'
import { resolveMeshFieldTrace } from './meshFieldTraceResolve.ts'

/** The cell size the trace resolves for the setting `pixels`. */
function cell(pixels: number) {
  const values = {} as SettingValues<typeof MESH_FIELD_TRACE_RULES>
  resolveSettingsInto(MESH_FIELD_TRACE_RULES, { meshFieldTraceCullGridPixelSize: pixels }, values)
  return resolveMeshFieldTrace(values).cullGridPixelSize
}

test('the cull grid cell rounds down to a power of two, past 2^32 too, where the setting may go', () => {
  assert.equal(cell(1), 1)
  assert.equal(cell(64), 64)
  assert.equal(cell(100), 64)
  assert.equal(cell(2 ** 32 - 1), 2 ** 31)
  assert.equal(cell(2 ** 32), 2 ** 32)
  assert.equal(cell(2 ** 32 + 5), 2 ** 32)
  assert.equal(cell(2 ** 40), 2 ** 40)
})
