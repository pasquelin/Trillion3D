// An atlas view (`ATLAS_VIEWS`) draws again every image only where it reads the cache's clock: the age of a page
// (`surface-atlas-age`). The albedo, the normal, the depth, the imprints and the fill show what the atlas holds, which only
// the cache's work changes (`busy`): an idle cache shown in one of them is a still view, held as any other — a world read in
// it was never held, its proof waiting for ever (`coplanar-order.gpu.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createInstrumentsGate } from '../../modules/instruments/world/engine.ts'
import { surfaceAtlasBusy } from './frame.ts'
import { ATLAS_VIEWS } from './debugWgsl.ts'

/** A runtime of the main view under the mode `diagnostic`, its surface atlas idle, or busy where `busy`. */
function runtime(diagnostic: string, busy = false) {
  const view = {}
  return {
    context: { instrumentsGate: createInstrumentsGate() },
    run: { diagnostic },
    views: { active: view, main: view },
    surfaceAtlas: { busy, demanded: false, settings: {} },
  } as unknown as WebgpuPagesRuntime
}

test('an idle atlas shown in a view that reads no clock is still; the age view draws on', () => {
  for (const mode of Object.keys(ATLAS_VIEWS)) {
    const clocked = mode === 'surface-atlas-age'
    assert.equal(surfaceAtlasBusy(runtime(mode)), clocked, `${mode}: idle`)
    assert.equal(surfaceAtlasBusy(runtime(mode, true)), true, `${mode}: busy`)
  }
  assert.equal(surfaceAtlasBusy(runtime('beauty')), false, 'no atlas view')
})
