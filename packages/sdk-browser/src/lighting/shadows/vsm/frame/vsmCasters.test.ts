// A world allocates only the shadows it draws. No set of virtual shadow maps — its physical pool,
// the pool's pyramid, its tables and the raster's lists — while no light casts or nothing casts
// into the maps (every mesh `castShadow = false`): a 256 × 144 preview of a mesh that casts no
// shadow held 1197 MiB with them, 315 without. `castsIntoMaps` reads the roots again only once
// one may read otherwise.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSceneLightStore } from '../../../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { installGpuGlobals } from '../../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { backendOf, camera, quadScene } from '../../../../frame/backend/testScenes.fixture.ts'
import { graphDraws } from '../../../../geometry/selection/drawSource.ts'
import { rootWritten } from '../../../../geometry/selection/rootsRevision.ts'
import { SHADOWLESS_ROOT } from '../../../../visibility/shader/castingMark.ts'
import { sessionPools, worldPools } from '../../../../session/world/budget.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { castsIntoMaps } from './vsmCasters.ts'

const MIB = 2 ** 20
/** The radiance cache's atlases of an update (`frameAtlases.ts`): sized for the block of probes the
 *  update that made them asks — the whole pool at a full update, the budget's after — and made again
 *  at the budget's after thirty smaller updates in a row (`SHRINK_AFTER_UPDATES`). Their bytes at an
 *  image say how many updates the cache ran by then, not what the world holds: left out of both. */
const UPDATE_ATLAS = /^Trillion3D radiance cache (filtered|trace)\b/
/** A desktop device's limits: a binding holds the whole pool the settings ask. */
const LIMITS = {
  maxBufferSize: 4 * 2 ** 30,
  maxStorageBufferBindingSize: 4 * 2 ** 30 - 4,
  maxTextureDimension2D: 16384,
  maxTextureArrayLayers: 2048,
  maxComputeWorkgroupsPerDimension: 65535,
  minUniformBufferOffsetAlignment: 256,
}

/** What a 256 × 144 world of the red quad allocates after four images under the sun — casting
 *  or not (`sunCasts`) —, the quad casting or not (`quadCasts`): its bytes, the shadows', and the
 *  radiance cache's atlases of an update (`UPDATE_ATLAS`). */
async function previewBytes(sunCasts: boolean, quadCasts: boolean) {
  installGpuGlobals()
  const sceneLights = createSceneLightStore()
  sceneLights.add({ ...SUN, castsShadow: sunCasts })
  const scene = quadScene()
  scene.source.traverse((node) => void (node.castShadow = quadCasts))
  const gpu = fakeDevice({ limits: LIMITS, asyncPipelines: false })
  const backend = backendOf({
    ...scene,
    draws: graphDraws(scene.source, scene.associations),
    gpuDevice: gpu.device,
    sceneLights,
    viewport: [256, 144],
    ...sessionPools(worldPools()),
  })
  try {
    await backend.prepare()
    for (let frame = 0; frame < 4; frame++) {
      backend.render(camera())
      await backend.flush()
    }
    const { gpuAllocatedBytes, gpuAllocatedByLabel } = backend.metrics()
    const bytesOf = (named: (label: string) => boolean) =>
      Object.entries(gpuAllocatedByLabel ?? {})
        .filter(([label]) => named(label))
        .reduce((sum, [, bytes]) => sum + bytes, 0)
    return {
      total: gpuAllocatedBytes ?? 0,
      shadow: bytesOf((label) => label.startsWith('vsm.')),
      update: bytesOf((label) => UPDATE_ATLAS.test(label)),
    }
  } finally {
    await backend.dispose()
    scene.geometry.dispose()
  }
}

test('a small preview allocates no shadow maps while nothing casts into them', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const casting = await previewBytes(true, true)
  assert.ok(casting.shadow > 512 * MIB, `a casting quad holds the set: ${casting.shadow / MIB} MiB`)
  for (const [sunCasts, quadCasts] of [
    [true, false],
    [false, true],
  ]) {
    const preview = await previewBytes(sunCasts, quadCasts)
    assert.equal(preview.shadow, 0, `no shadow set: sun ${sunCasts}, quad ${quadCasts}`)
    // Nothing else grown in their place: the world less what an update sized, at most the casting
    // one's less its shadows too.
    assert.ok(
      preview.total - preview.update <= casting.total - casting.shadow - casting.update,
      `${(preview.total - preview.update) / MIB} MiB, under the casting quad's less its shadows: ${(casting.total - casting.shadow - casting.update) / MIB} MiB`,
    )
    assert.ok(preview.total < 320 * MIB, `${preview.total / MIB} MiB in all`)
  }
})

test('castsIntoMaps reads the roots once one may read otherwise', () => {
  const caster = { mark: 0 } as { mark: number; parked?: boolean }
  const shadowless = { mark: SHADOWLESS_ROOT as number }
  const selectionRoots: object[] = []
  const rt = { layout: { selectionRoots } } as unknown as WebgpuPagesRuntime
  assert.equal(castsIntoMaps(rt), false, 'no root, nothing casts')
  selectionRoots.push(shadowless)
  assert.equal(castsIntoMaps(rt), false, 'a root that casts no shadow')
  selectionRoots.push(caster)
  assert.equal(castsIntoMaps(rt), true, 'a root added that casts')
  caster.parked = true
  assert.equal(castsIntoMaps(rt), true, 'unread until a root is said written')
  rootWritten(1)
  assert.equal(castsIntoMaps(rt), false, 'a parked root casts nothing')
  caster.parked = false
  caster.mark = SHADOWLESS_ROOT
  rootWritten(1)
  assert.equal(castsIntoMaps(rt), false)
  shadowless.mark = 0
  assert.equal(castsIntoMaps(rt), false, 'none cast: unread until a root is said written')
  rootWritten(0)
  assert.equal(castsIntoMaps(rt), true, 'the root written casts now')
  shadowless.mark = SHADOWLESS_ROOT
  rootWritten(0)
  assert.equal(castsIntoMaps(rt), false)
  selectionRoots.push({ hlod: {}, mark: SHADOWLESS_ROOT })
  assert.equal(castsIntoMaps(rt), true, "a world DAG's root: its rows say how they cast")
})
