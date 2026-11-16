// The world's slot modules in one table (`slotModules.ts`): its gates made from it, each at its
// module's default and one of its own, and the modules the frame fills for told apart from those
// behind a row.
import test from 'node:test'
import assert from 'node:assert/strict'
import { FILLED_MODULE_NAMES, SLOT_MODULE_NAMES, slotGates } from './slotModules.ts'

test('the world makes a gate for every slot module and the deformation, each its own, at its module’s default', () => {
  const gates = slotGates() as Record<string, { drawn: boolean }>
  const names = [...SLOT_MODULE_NAMES.map((name) => `${name}Gate`), 'deformationGate']
  assert.deepEqual(Object.keys(gates).sort(), names.sort(), 'one gate a module, none more')
  assert.equal(new Set(Object.values(gates)).size, names.length, 'none shared')
  const off = names.filter((name) => !gates[name]!.drawn).sort()
  assert.deepEqual(off, ['pathTracingGate', 'sampledLightsGate', 'skyGate'], 'off until they start')
  assert.notEqual(slotGates().fogGate, gates.fogGate, 'a world’s gates are its own')
})

test('the modules the frame fills for are those with no row, in the table’s order', () => {
  assert.deepEqual(FILLED_MODULE_NAMES, [
    'lightProfiles',
    'lightFunctions',
    'rectLightPictures',
    'virtualTextures',
    'bakedLight',
  ])
})
