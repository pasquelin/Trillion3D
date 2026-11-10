// The explorer's writer of the ambient cubemap's cube (`ruleApi.ts`): a cube checked as at the opening, written into the context the
// next image reads, taken away by none, refused when the session is no longer live.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineContext } from '../session/engine/types.ts'
import { createExplorerRuleApi } from './ruleApi.ts'
import { Texture } from '../../../sdk-core/src/world/texture/texture.ts'
import { settingsRevision, trackSettings } from '../../../sdk-core/src/contracts/settingRules.ts'

/** No view to draw again. */
const engine = { refreshLightPictures: () => {} }

const cube = (size: number) => ({
  size,
  texels: new Float32Array(6 * size * size * 3).fill(0.5),
})

test('the ambient cubemap’s cube is written to the context, replaced and taken away', () => {
  const context = {} as EngineContext
  let checks = 0
  const api = createExplorerRuleApi({ check: () => void checks++, context, engine })
  const first = cube(16)
  api.setAmbientCubemapCube(first)
  assert.equal(context.ambientCubemap?.size, 16)
  const second = cube(32)
  api.setAmbientCubemapCube(second)
  assert.equal(context.ambientCubemap?.size, 32)
  api.setAmbientCubemapCube(null)
  assert.equal(context.ambientCubemap, undefined)
  api.setAmbientCubemapCube(first)
  api.setAmbientCubemapCube()
  assert.equal(context.ambientCubemap, undefined)
  assert.equal(checks, 5, 'each write asks whether the session is live')
})

test('a cube of another form is refused by name and leaves the context as it was', () => {
  const context = {} as EngineContext
  const api = createExplorerRuleApi({ check: () => undefined, context, engine })
  api.setAmbientCubemapCube(cube(16))
  assert.throws(() => api.setAmbientCubemapCube(cube(24)), /ambientCubemap/)
  assert.equal(context.ambientCubemap?.size, 16)
})

test('the pictures the world’s rectangles hold are handed through the session’s own writers, once each', () => {
  const context = {} as EngineContext
  const api = createExplorerRuleApi({ check: () => undefined, context, engine })
  const picture = new Texture({ width: 2, height: 2 })
  picture.image = { width: 2, height: 2 }
  const used = new Map([[picture.id, picture]])
  api.syncRectLightPictures(used)
  const images = context.rectLightImages!
  const version = images.version
  assert.equal(images.get(picture.id), picture.image, 'registered in the session’s atlas')
  api.syncRectLightPictures(used)
  assert.equal(images.version, version, 'handed once')
  api.syncRectLightPictures(new Map())
  assert.equal(images.get(picture.id), undefined, 'forgotten once no light shown holds it')
  const reopened = {} as EngineContext
  createExplorerRuleApi({
    check: () => undefined,
    context: reopened,
    engine,
  }).syncRectLightPictures(used)
  assert.equal(reopened.rectLightImages?.get(picture.id), picture.image, 'a new session anew')
})

test('a picture registered, written in place or forgotten draws the views again, and moves no setting', () => {
  const context = trackSettings({} as EngineContext)
  let redraws = 0
  const drawing = { refreshLightPictures: () => void redraws++ }
  const api = createExplorerRuleApi({ check: () => undefined, context, engine: drawing })
  const picture = new Texture({ width: 2, height: 2 })
  picture.image = { width: 2, height: 2 }
  const revision = settingsRevision(context)
  api.setRectLightTexture(picture.id, picture.image as never)
  api.setRectLightTexture(picture.id, picture.image as never)
  assert.equal(redraws, 1, 'the same image registered again changes nothing')
  api.refreshRectLightTexture(picture.id)
  api.refreshRectLightTexture('unknown')
  assert.equal(redraws, 2, 'a picture no light registered draws nothing')
  api.setRectLightTexture(picture.id, null)
  assert.equal(redraws, 3)
  assert.equal(settingsRevision(context), revision, 'no reading of the settings is made again')
})
