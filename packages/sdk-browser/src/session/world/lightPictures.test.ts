// The pictures of the world's rectangle lights reach the session that draws them: each handed once, refreshed when its texture is
// written, replaced when its image is another, forgotten when no light shown holds it; a session opened again is handed them again.
// The world's lights name each picture a shown rect holds, by its texture's id.
import test from 'node:test'
import assert from 'node:assert/strict'
import { syncLightPictures } from './lightPictures.ts'
import { createWorldLights } from './lights.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Scene } from './scene.ts'
import { runtimeOf, sessionStandIn, type Open } from './runtime.fixture.ts'

/** A session that writes down what it is handed. */
const writes = () => {
  const said: string[] = []
  return {
    said,
    setRectLightTexture: (id: string, image: unknown) =>
      void said.push(`${image ? 'set' : 'forget'} ${id}`),
    refreshRectLightTexture: (id: string) => void said.push(`refresh ${id}`),
  }
}

test('a picture is handed once, refreshed when written, replaced when another, forgotten when unheld', () => {
  const session = writes()
  const picture = new Texture({ width: 2, height: 2 })
  const used = new Map([[picture.id, picture]])
  syncLightPictures(session, used)
  syncLightPictures(session, used)
  assert.deepEqual(session.said, [`set ${picture.id}`])
  picture.needsUpdate = true
  syncLightPictures(session, used)
  picture.image = { width: 4, height: 4 }
  syncLightPictures(session, used)
  syncLightPictures(session, new Map())
  assert.deepEqual(session.said, [
    `set ${picture.id}`,
    `refresh ${picture.id}`,
    `set ${picture.id}`,
    `forget ${picture.id}`,
  ])
  const reopened = writes()
  syncLightPictures(reopened, used)
  assert.deepEqual(reopened.said, [`set ${picture.id}`], 'another session is handed it again')
})

test('the world’s lights name the pictures their shown rectangles hold', () => {
  const scene = new Group()
  const picture = new Texture({ width: 2, height: 2 })
  const panel = new Light('rectArea', { sourceTexture: picture, distance: 5 })
  scene.add(panel, new Light('rectArea', { distance: 5 }))
  const lights = createWorldLights(scene)
  const added: SceneLight[] = []
  const api = {
    addLight: (light: SceneLight) => void added.push(light),
    setLight: () => {},
    replaceLight: () => {},
    removeLight: () => {},
  }
  scene.updateMatrixWorld(true)
  lights.sync(api)
  assert.deepEqual([...lights.pictures.entries()], [[picture.id, picture]])
  assert.equal(added[0]!.sourceTexture, picture.id)
  // Synced again with nothing changed, the picture is still named; hidden, it is not.
  lights.sync(api)
  assert.equal(lights.pictures.size, 1)
  panel.visible = false
  lights.sync(api)
  assert.equal(lights.pictures.size, 0)
})

test('a picture written in place is handed again with no light written again', async () => {
  const { session } = sessionStandIn()
  const asked = { environment: 0, sky: 0, pictures: 0 }
  Object.assign(session, {
    growsInPlace: () => true,
    addPlacements: async () => undefined,
    setEnvironment: () => void asked.environment++,
    applySky: () => void asked.sky++,
    syncRectLightPictures: () => void asked.pictures++,
  })
  const open = (async () => session) as unknown as Open
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = runtimeOf(scene, Promise.resolve(), (error) => assert.fail(String(error)), open)
  const picture = new Texture({ width: 2, height: 2 })
  scene.add(
    object.mesh(geometry.box(), material.meshStandard()),
    new Light('rectArea', { sourceTexture: picture, distance: 5 }),
  )
  await runtime.settled()
  runtime.beforeFrame()
  await runtime.settled()
  runtime.beforeFrame()
  const lit = { ...asked }
  assert.ok(lit.environment > 0 && lit.pictures > 0, 'the lights and their pictures handed')
  for (let frame = 0; frame < 3; frame++) {
    picture.needsUpdate = true
    runtime.beforeFrame()
  }
  assert.deepEqual(
    asked,
    { ...lit, pictures: lit.pictures + 3 },
    'each write hands the pictures again, never the lights or the sky',
  )
  runtime.beforeFrame()
  assert.equal(asked.pictures, lit.pictures + 3, 'nothing written, nothing handed')
})
