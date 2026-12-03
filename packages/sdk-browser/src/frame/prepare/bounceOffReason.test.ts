// Why there is no bounce is said whatever the view (`ensureBounce`): the host's word off is the
// metrics' `bounce.unavailable` in a raw view as in a lit one, while a raw view rigs no probe and
// records no input it lacks, which a lit view may find. Before, a raw view returned before the
// host's word was read, and its metrics said no reason at all.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { ensureBounce } from './bounce.ts'

/** The reason the host's word off gives. */
const OFF = 'the bounce is switched off; create the explorer with bounce: true'

/** A session the bounce reads, its host's word `asked`, drawing the view `diagnostic`, no lamp in
 *  its buffer yet; its bounce's reason once asked to rig. */
function reasonOf(asked: boolean, diagnostic: string) {
  const device = fakeDevice().device as unknown as GPUDevice
  const rt = {
    bounce: { asked, wanted: asked, reason: null, passMs: 0, sceneEpoch: -1 },
    lights: {},
    gpu: { device, deferred: {} },
    run: { gate: { resourcesChanged() {}, revisions: { scene: 0 } }, diagnostic },
    capabilities: { unsupported: [] },
    context: {},
    diag: { engineDiagnostic() {}, diagnosticFailure() {} },
  } as unknown as WebgpuPagesRuntime
  ensureBounce(rt, device)
  return rt.bounce.reason
}

test("the host's word off is the bounce's reason in a raw view as in a lit one", () => {
  assert.equal(reasonOf(false, 'beauty'), OFF, 'lit')
  assert.equal(reasonOf(false, 'clusters'), OFF, 'raw')
})

test('a raw view records no input the bounce lacks, which a lit view may find', () => {
  assert.equal(reasonOf(true, 'clusters'), null, 'raw: nothing recorded, nothing rigged')
  assert.equal(reasonOf(true, 'beauty'), 'the declared-light buffer is unavailable', 'lit')
})
