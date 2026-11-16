// A classic image's distance-field cascade works over records written in place (`fieldShadow.ts`,
// `fieldShadowKit.ts`): its suns, their cascades and fades, the view's half fields and axes, the
// slices and the lists' bounds of each sun, the stamp of the lists, a sun's uniform and the held
// run's comparison allocate nothing — where each image listed its suns, mapped them to the lists'
// suns and their bounds, spread the stamp and the blocks, and wrote the uniform from lists. The
// slices' hulls are worked by the bounds' own arithmetic, handed back in place or as booleans, the
// radius written before the hull reads it — where the shared vector helpers read every caller's
// arrays and handed lengths and dots back, each double boxed: 432 bytes an image; and on its own
// vectors alone, the light read once into one — where its cross product read the light's and the
// bounds' arrays as it read its own, each double read there boxed: 160 bytes an image. Measured as the
// optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import type { PagedShadowFrame } from '../../pagedShadow/frame/pagedShadowProject.ts'
import { cascadeRun, listRun } from './fieldRun.ts'
import { createPreparedField, type FieldKit } from './fieldShadowKit.ts'
import { sameRun, writeParams } from './fieldCascadeSuns.ts'

test('a classic image’s cascade run allocates nothing', () => {
  const light: SceneLight = {
    id: 'sun',
    kind: 'directional',
    color: [1, 1, 1],
    castsShadow: true,
    direction: [0.3, -1, 0.2],
    fieldShadowDistance: 600,
  }
  const world = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 2, 0, 1])
  const cam = { near: 0.1, fov: 60, aspect: 16 / 9, perspective: 1, world, eye: [0, 2, 0] }
  const frame = {
    rt: { lights: { store: { light: () => light } }, gpu: { targetSize: [640, 360] } },
    plan: {
      projected: [{ id: 'sun', clipmap: { light: { shadow: true, direction: [0.3, -1, 0.2] } } }],
    },
    cam,
  } as unknown as PagedShadowFrame
  const shadows = {
    ...PAGED_SHADOW_DEFAULT_SHADOWS,
    distanceFieldShadowing: true,
    fieldShadowQuality: 1,
  }
  const objects = { generation: 3, revision: 1 }
  const count = cascadeRun(frame, shadows, 1, objects)
  assert.equal(count, 1, 'the sun has the cascade')
  const run = listRun(frame.cam, count)
  assert.equal(run.count, 1)
  assert.ok(run.suns[0]!.bounds.planeCount > 0, 'its slice bounded')
  const prepared = createPreparedField()
  prepared.count = 1
  const words = new Uint32Array(28)
  const kit = { words, floats: new Float32Array(words.buffer) } as unknown as FieldKit
  let other = 0
  const bytes = grown(() => {
    if (cascadeRun(frame, shadows, 1, objects) !== 1) other++
    listRun(frame.cam, 1)
    writeParams(kit, prepared.suns[0]!, prepared)
    if (!sameRun(prepared, prepared.stamp, prepared.suns, 1)) other++
  }, [cascadeRun, listRun, writeParams, sameRun])
  assert.equal(other, 0, 'the same run at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
