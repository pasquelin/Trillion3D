import test from 'node:test'
import assert from 'node:assert/strict'
// The page's `animation` and `camera`: the core's members as they were, and the sequence, the curve
// and the film camera, fetched with the cinematics family on first use.
import { camera } from './cinematicsFamily.ts'
import { animation } from './animationFamily.ts'
import { animation as clips } from '../../../sdk-core/src/world/animation/engine.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../session/host/families.ts'

test('the families keep their members and fetch the sequence player and the film camera on first use', async () => {
  assert.equal(animation.createMixer, clips.createMixer)
  assert.equal(typeof camera.perspective, 'function')
  const target = { x: 0 }
  const sequence = await animation.sequence(new Object3D(), {
    end: 2,
    tracks: [
      {
        kind: 'number',
        target,
        property: 'x',
        channel: {
          keys: [0, 2].map((time) => ({ time, value: time * 4, interpolation: 'linear' as const })),
        },
      },
    ],
  })
  assert.equal(families.cinematics.arrived, true)
  sequence.seek(1)
  assert.equal(target.x, 4)
  const curve = await animation.curve({ keys: [{ time: 0, value: 3 }] })
  assert.equal(curve.evaluate(9), 3)
  const lens = await camera.cine({ focalLength: 50 })
  assert.equal(lens.isCamera, true)
  assert.equal(lens.focalLength, 50)
  await assert.rejects(animation.sequence(new Object3D(), { end: -1, tracks: [] }), {
    code: 'INVALID_SEQUENCE',
  })
})
