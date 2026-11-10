// A light made in code wears a profile a page read from an IES file (`loader.lightProfile`), as an Unreal light takes an IES Texture:
// its record names the profile and its brightness, the frame finds the profile by that id — never asking a cache for it —, its atlas
// draws the texels while a lamp wears it and lets them go once none does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Light } from '../../../../../sdk-core/src/world/light/light.ts'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { countingLink } from '../../../../../sdk-core/src/world/object/sceneLink.fixture.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  readProfile,
  type LightProfile,
} from '../../../../../sdk-core/src/world/light/lightProfile.ts'
import { loader } from '../../../api/loaderFamily.ts'
import { createWorldLights } from '../../../session/world/lights.ts'
import { engineWorld } from '../../../session/world/engineWorld.fixture.ts'
import { running } from '../../../session/world/restyle.fixture.ts'
import { createLightProfileRegistry } from '../profileSync.ts'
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

test('a lamp wearing a profile read names it in its record with the profile’s brightness, kept with its id written back', () => {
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
  spot.iesProfile = profile.id
  spot.intensity = 2
  lights.sync(api)
  const [kept] = [...api.records.values()].filter((each) => each.kind === 'spot')
  assert.deepEqual([kept.iesProfile, kept.iesBrightness], [profile.id, 200], 'its id written back')
  assert.throws(() => (named.iesProfile = {} as never), { code: 'INVALID_SCENE_LIGHT' })
})

/** The brightness the record of `light`, alone in a scene, carries. */
function recordedBrightness(light: Light) {
  const scene = new Group()
  scene.add(light)
  scene.updateMatrixWorld(true)
  const api = recording()
  createWorldLights(scene).sync(api)
  return [...api.records.values()][0]!.iesBrightness
}

/** Collects the garbage, the current job's weak targets let go first. */
async function collect() {
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  for (let round = 0; round < 3; round++) {
    await new Promise((settled) => setTimeout(settled, 0))
    gc()
  }
}

/** A lamp named by its id a profile read here, which nothing else holds once this returns; the id, and a profile's id that nothing
 *  holds at all. */
function namedOnly(lamp: Light) {
  const profile = readLightProfile(file())
  lamp.iesProfile = profile.id
  return { id: profile.id, unworn: readLightProfile(file()).id }
}

/** The writes the world heard of `lamp`, in a scene, written again the profile it wears: the profile itself, then its id. */
function rewritesHeard(lamp: Light, id: string) {
  const scene = new Group(),
    { link, heard } = countingLink()
  scene._link = link
  scene.add(lamp)
  const before = heard.length
  lamp.iesProfile = readProfile(id)!
  lamp.iesProfile = id
  return heard.length - before
}

test('a lamp named a read profile’s id holds the profile itself, as Unreal’s light holds its IES texture: kept past every other holder, and a profile given after its id worn', async () => {
  const named = new Light('spot', { distance: 5 })
  const { id, unworn } = namedOnly(named)
  assert.equal(recordedBrightness(named), 200, 'the id names the profile, which the lamp wears')
  assert.equal(rewritesHeard(named, id), 0, 'the profile it wears written again: nothing heard')
  const kept: LightProfile = {
    ...readLightProfile(file()),
    id: 'light-profile-given-late',
    brightness: 300,
  }
  const late = new Light('spot', { distance: 5, iesProfile: kept.id })
  late.iesProfile = kept
  assert.equal(recordedBrightness(late), 300, 'the profile given after its id is worn')
  await collect()
  assert.equal(readProfile(id)?.id, id, 'the lamp that named it keeps it')
  assert.equal(readProfile(unworn), undefined, 'one nothing holds is let go')
  assert.equal(named.iesProfile, id)
})

test('a frame finds a profile read by its id, holding none of it, and never asks a cache for it', () => {
  const registry = createLightProfileRegistry()
  const profile = readLightProfile(file())
  assert.equal(registry.get(profile.id), profile)
  assert.equal(registry.ask(profile.id), false, 'no cache asked')
  assert.equal(registry.ask('light-profile-0123456789abcdef.bin'), true, 'a cache’s profile is')
  assert.equal(registry.get('light-profile-read-0'), undefined)
  assert.equal(registry.version, 0, 'nothing held')
})

test('a running world draws a profile read into its atlas while a lamp wears it, and lets the atlas go once none does', async (t) => {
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
  const atlas = () =>
    world.gpu.destroyed.filter((made) => made.label === 'light profile atlas').length
  const before = atlas()
  spot.iesProfile = null
  await running(world, () => atlas() > before)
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

test('a profile’s file is asked for as its reader is fetched, not after it', async (t) => {
  let asked = 0
  t.mock.method(globalThis, 'fetch', async () => (asked++, new Response(file(), { status: 200 })))
  const profile = loader.lightProfile('https://example.test/spot.ies')
  assert.equal(asked, 1, 'asked at once')
  assert.equal((await profile).brightness, 200)
})
