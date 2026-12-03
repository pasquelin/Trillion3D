// The suns of a frame's classic shadows' block (`classicOf`), read at each frame while the shadows
// are classic, allocate nothing: each sun a slot kept from frame to frame, its cascades read into
// the slot's own record, the plan's lanes walked by index — where each frame emptied the list, made
// a record a sun and its cascades' record, and walked the lanes by an iterator. Measured as the
// optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first): an object made a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { classicOf, type PagedShadowFrame } from './pagedShadowProject.ts'
import { sunCascadesOf } from './classicSunCascades.ts'

test('a classic frame’s suns are read at each frame with nothing allocated, as before', () => {
  const sun: SceneLight = {
    id: 'sun',
    kind: 'directional',
    color: [1, 1, 1],
    castsShadow: true,
    direction: [0.3, -1, 0.2],
    fieldShadowDistance: 600,
  }
  const lights = new Map([[sun.id, sun]])
  const rt = { lights: { store: { light: (id: string) => lights.get(id) } } }
  // A sun, a first-person lane and a lane with no clipmap (neither in the block), and a sun whose light is gone.
  const plan = {
    projected: [
      { id: 'sun', firstId: 4, clipmap: {}, firstPerson: false },
      { id: 'sun', firstId: 9, clipmap: {}, firstPerson: true },
      { id: 'lamp', firstId: 12, clipmap: undefined, firstPerson: false },
      { id: 'gone', firstId: 20, clipmap: {}, firstPerson: false },
    ],
  } as unknown as PagedShadowFrame['plan']
  const cam = { near: 0.1 } as EngineCamera
  const read = () =>
    classicOf(rt as unknown as WebgpuPagesRuntime, cam, plan, PAGED_SHADOW_DEFAULT_SHADOWS, 8192)
  const classic = read()
  assert.deepEqual(
    classic.suns.map((s) => [s.mapId, s.cascades]),
    [
      [4, sunCascadesOf(sun)],
      [20, undefined],
    ],
  )
  assert.equal(classic.nearCentimetres, 10)
  assert.equal(classic.settings, PAGED_SHADOW_DEFAULT_SHADOWS)
  const first = classic.suns[0]
  let other = 0
  const bytes = grown(() => {
    const again = read()
    if (again.suns.length !== 2 || again.suns[0] !== first || again.suns[1]!.mapId !== 20) other++
  }, [classicOf, sunCascadesOf])
  assert.equal(other, 0, 'the same suns at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
