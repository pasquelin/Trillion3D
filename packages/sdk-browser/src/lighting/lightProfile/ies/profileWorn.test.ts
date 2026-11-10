// A light made in code wears a profile a page read from an IES file (`loader.lightProfile`), as an Unreal light takes an IES Texture:
// its record names the profile and its brightness, the world hands the profile to its session while a shown lamp wears it, the
// session's atlas draws its texels, and the profile is let go once no lamp wears it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Light } from '../../../../../sdk-core/src/world/light/light.ts'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { createExplorerLightProfileApi } from '../../../api/lightProfileApi.ts'
import { loader } from '../../../api/loaderFamily.ts'
import { createWorldLights } from '../../../session/world/lights.ts'
import { engineWorld } from '../../../session/world/engineWorld.fixture.ts'
import { running } from '../../../session/world/restyle.fixture.ts'
import { readLightProfile } from './iesCode.ts'

const SMALL =
  'IESNA:LM-63-2002\nTILT=NONE\n1 1000 2 3 1 1 2 0 0 0 1 1 100\n0 90 180\n0\n100 50 0\nEND\n'
const file = () => new TextEncoder().encode(SMALL)

/** A light api that keeps the records it is written. */
function recording() {
  const records = new Map<string, SceneLight>()
  return {
    records,
    addLight: (light: SceneLight) => void records.set(light.id, light),
    setLight: (id: string, patch: Partial<SceneLight>) =>
      void records.set(id, { ...records.get(id)!, ...patch }),
    removeLight: (id: string) => void records.delete(id),
  }
}

test('a lamp wearing a profile read names it in its record with the profile’s brightness; the world lists what its shown lamps wear', () => {
  const profile = readLightProfile(file())
  const scene = new Group()
  const spot = new Light('spot', { distance: 5, iesProfile: profile, useIesBrightness: true })
  const named = new Light('point', {
    distance: 5,
    iesProfile: 'light-profile-0123456789abcdef.bin',
  })
  const sun = new Light('directional', { iesProfile: profile })
  scene.add(spot, named, sun)
  scene.updateMatrixWorld(true)
  const lights = createWorldLights(scene)
  const api = recording()
  lights.sync(api)
  assert.equal(spot.iesProfile, profile.id, 'read, the id of the profile it wears')
  const [record] = [...api.records.values()].filter((each) => each.kind === 'spot')
  assert.deepEqual(
    [record.iesProfile, record.iesBrightness, record.useIesBrightness],
    [profile.id, 200, true],
  )
  assert.deepEqual([...lights.profiles.values()], [profile], 'a profile id, a sun: none listed')
  spot.iesProfile = profile.id
  lights.sync(api)
  assert.deepEqual([...lights.profiles.values()], [profile], 'its id written back keeps it')
  spot.visible = false
  lights.sync(api)
  assert.equal(lights.profiles.size, 0, 'a hidden lamp wears nothing shown')
  assert.throws(() => (named.iesProfile = {} as never), { code: 'INVALID_SCENE_LIGHT' })
})

test('the session holds each profile its world hands it once, lets it go once none is handed, and holds it again', () => {
  const context = {} as EngineContext
  const api = createExplorerLightProfileApi({ check() {}, context })
  const profile = readLightProfile(file())
  const worn = new Map([[profile.id, profile]])
  api.syncLightProfiles(worn)
  const profiles = context.lightProfiles!
  const version = profiles.version
  api.syncLightProfiles(worn)
  assert.equal(profiles.get(profile.id), profile)
  assert.equal(profiles.version, version, 'handed once')
  api.syncLightProfiles(new Map())
  assert.equal(profiles.get(profile.id), undefined, 'let go')
  api.syncLightProfiles(worn)
  assert.equal(profiles.get(profile.id), profile, 'held again')
})

test('a running world draws a profile read into its atlas while a lamp wears it', async (t) => {
  const world = engineWorld(t)
  const profile = readLightProfile(file())
  const spot = new Light('spot', { distance: 5, iesProfile: profile })
  spot.position.set(0, 3, 0)
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  world.scene.add(floor, spot)
  const written = () =>
    world.gpu.textureWrites.filter(
      ({ data }) =>
        data.length === profile.texels.length &&
        profile.texels.every((bits, at) => data[at] === bits),
    )
  await running(world, () => written().length > 0)
  assert.deepEqual(world.said.failed, [])
})

test('a profile is read from a file’s address or from its bytes, the reader fetched once', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(file(), { status: 200 }))
  const [fetched, given] = await Promise.all([
    loader.lightProfile('https://example.test/downlight.ies'),
    loader.lightProfile(file()),
  ])
  assert.deepEqual([fetched.brightness, given.brightness], [200, 200])
  assert.deepEqual(fetched.texels, given.texels)
  await assert.rejects(loader.lightProfile(new Uint8Array(4)), { code: 'INVALID_SCENE_LIGHT' })
})
