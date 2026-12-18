// The shadow maps' view of what the projection drew (`visualizeView.ts`) gives back its uniform and
// its copy of the image retired with the image that may still name them: a view left while an image
// is encoded binds nothing destroyed; once no image may name them, they go. Over the lit quad under
// the sun, the view the census draws (`paged-shadow-map-shadow-factor`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession } from '../../../../frame/slots/passSlot.fixture.ts'
import { destroyAllRetired, openEncoder } from '../../../../gpu/core/frameRetire.ts'
import { disposePagedShadowVisualizeView } from '../../../../lighting/shadows/pagedShadow/debug/visualizeHeld.ts'
import { stepUntil } from '../../../../../../../tests/kit/turns.ts'

/** What the view's pass makes, by its label: its uniform and its copy of the image. */
const PASS = 'Trillion3D shadow map view'

test("the projection's view is given back retired with the image that may name it", async () => {
  const session = litSession()
  const { gpu, rt, backend } = session
  /** The view's uniform and copy the device made. */
  const made = () => [
    ...gpu.buffers.filter(({ label }) => label === PASS),
    ...gpu.textures.filter(({ label }) => label === PASS),
  ]
  const given = (held: readonly object[]) => held.filter((one) => gpu.destroyed.includes(one))
  try {
    await backend.prepare()
    backend.setDiagnostic('paged-shadow-map-shadow-factor')
    await stepUntil(() => made().length >= 2, 8, draw, backend, 1)
    const held = made()
    assert.equal(held.length, 2, 'its uniform and its copy made')
    const device = rt.gpu.device!
    openEncoder(device, () => device.createCommandEncoder())
    disposePagedShadowVisualizeView(rt)
    assert.equal(given(held).length, 0, 'none destroyed while an image may name them')
    destroyAllRetired(device)
    assert.equal(given(held).length, 2, 'both destroyed once none may')
  } finally {
    session.close()
  }
})
