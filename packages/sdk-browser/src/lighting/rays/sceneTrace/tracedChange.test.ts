// One object that changes class writes its own words of the scene trace's table: its record, its material (#1865).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { TRACED_MATERIAL_WORDS } from './materialWords.ts'
import { ensureTrace, fileOf, testHold } from './sceneTraceTable.fixture.ts'

installGpuGlobals()

// Mutant: every placement's words written where one root wears another surface.
test('one object that changes class writes its own words, not the other placements’', (t) => {
  const COPIES = 5000
  const { device, writes } = fakeDevice()
  const trace = ensureTrace(testHold(t), undefined, device, fileOf(), COPIES + 1).sceneTrace!
  const surfaces = [0, 1, 2].map((red) => ({
    version: 1,
    baseColor: [red, 0, 0],
    metalness: 0,
    roughness: 0.5,
    emissive: [0, 0, 0],
    opacity: 1,
  }))
  const roots: { mesh: number; primitive: number; worn?: { surface: (typeof surfaces)[0] } }[] =
    Array.from({ length: COPIES }, (_, k) => ({
      mesh: 3,
      primitive: 5,
      worn: { surface: surfaces[k % 3] },
    }))
  const mask = Object.assign(() => undefined, { stamp: [1] as readonly unknown[] })
  const written = () => {
    trace.syncPlacements(roots, undefined, roots, mask)
    return writes.splice(0).reduce((sum, { data }) => sum + data.length, 0)
  }
  assert.ok(written() >= COPIES * TRACED_MATERIAL_WORDS)
  // The class move: the root it leaves wears nothing, the same object stands at a rank of its own at the end.
  roots.push({ ...roots[70] })
  roots[70].worn = undefined
  const moved = written()
  assert.ok(moved > 0 && moved < 40 * TRACED_MATERIAL_WORDS, `${moved} words for one of ${COPIES}`)
  assert.equal(written(), 0, 'nothing written while nothing moves')
})
