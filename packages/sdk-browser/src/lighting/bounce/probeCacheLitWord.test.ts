// The word the maps' rays are lit with, moved by a pass that lit them another way (`probeCache.ts`): every map the pool holds is of the
// other light, so the next pass is a full update.
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { FLOOR_EYE, FLOOR_READS, FLOOR_SKY, floorProbes } from './floorProbes.fixture.ts'
import { POOL_PARAMS } from './pool/poolLayout.ts'

type Encode = Awaited<ReturnType<typeof floorProbes>>['probes']['encode']

/** A stand-in that answers every property and every call with another, but those `held` names: what this test reads none of. */
const anything = (held: Record<PropertyKey, unknown> = {}): never =>
  new Proxy<object>(function () {}, {
    get: (_, key) => (key in held ? held[key] : anything()),
    apply: () => anything(),
  }) as never

// Mutant: the word followed, the maps kept (`litWordMoved` answered by nothing), red.
test('the rays lit another way discard the maps: the pass after is a full update', async () => {
  const settings = viewProbeSettings({ viewProbeCacheHardwareRayTracing: true })
  const { gpu, probes, encoder } = await floorProbes(false, () => settings)
  gpu.device.createBindGroup = () => anything()
  const kernels = { ready: true, pending: false, pipeline: () => anything() }
  const kernel = anything({ ...kernels, traced: anything({ ...kernels, hitShaded: true }) })
  const numbers = { depthBias: 0, minHitDistance: 0, selfIntersections: 0, frame: 1 }
  const sceneTrace = anything({ maskHold: { use: () => ({ kernel }) } })
  const rays = anything({ ...numbers, sceneTrace })
  const settingsOf = { probes: true, direct: true, skylight: true, shadowMode: 1 }
  const lit = anything({ settings: { ...settingsOf, bounces: 1, refractions: 0 }, exposure: 1 })
  const params = gpu.buffers.find((buffer) => buffer.label?.includes('pool parameters'))!
  /** An image whose rays are lit by `hit`; whether its pass is a full update. */
  const image = (hit: Parameters<Encode>[8]) => {
    probes.track(FLOOR_EYE, 1, hit)
    probes.encode(encoder, FLOOR_EYE, FLOOR_SKY, FLOOR_READS, 1, undefined, rays, undefined, hit)
    probes.cache.flush(anything())
    return params.data![POOL_PARAMS.at.fullUpdate * 4] !== 0
  }
  image(null)
  assert.equal(image(null), false, 'lit from the imprints, as the last image: the maps stand')
  assert.equal(image(lit), false, 'the word moves as the rays are cast, after the pass')
  assert.equal(image(lit), true, 'the next pass gives every map back')
  assert.equal(image(lit), false, 'once')
})
