// The occlusion's programs are swapped in (`AoMethod.ready`, `compiledOrSwapped`): asked before the
// session's first image, which waits for them; started after it, no frame held — the image lit
// without the occlusion meanwhile —, their landing drawing the view again. An occlusion that comes
// to be drawn after the first image (a surface that gives light joined a world of none) never holds
// the frames on its compile. Mutant: a method's programs asked (`.ask()`) whatever the session
// showed holds the frames after the first image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { heldCompiles, noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { discMethod } from './discFrame.ts'
import { createHorizonHistory, horizonMethod } from './horizon/frame.ts'
import { settingsOf } from './scene.fixture.ts'
import type { AoMethod } from './method.ts'

/** A gate that keeps the causes it is told. */
const tellingGate = () => {
  const told: number[] = []
  return { told, resourcesChanged: (cause: number) => void told.push(cause) }
}

const METHODS: Record<string, () => AoMethod> = {
  disc: () => discMethod(settingsOf()),
  horizon: () =>
    horizonMethod(settingsOf({ ambientOcclusionMethod: 'horizon' }), createHorizonHistory()),
}

for (const [name, make] of Object.entries(METHODS))
  test(`the ${name} method's programs hold the first image, and are swapped in after it`, async () => {
    installGpuGlobals()
    const loading = gatedDevice(),
      before = tellingGate()
    assert.equal(make().ready(loading.device, before), false, 'compiling')
    assert.ok(heldCompiles(loading.device).length > 0, 'the first image waits for them')
    const shown = gatedDevice(),
      after = tellingGate()
    noteFirstImage(shown.device)
    const method = make()
    assert.equal(method.ready(shown.device, after), false, 'the image drawn without them')
    assert.deepEqual(heldCompiles(shown.device), [], 'no frame waits for them')
    await shown.land()
    assert.ok(after.told.includes(CAUSE.programLanded), 'their landing draws the view again')
    assert.equal(method.ready(shown.device, after), true, 'landed')
  })
