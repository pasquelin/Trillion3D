// The sky module's backdrop: a part that shows nothing without a picture, its settings the HDRI
// Backdrop's, refused by name; and the sky light's sky where it shows one — a real-time capture's,
// a specified cubemap's given no cube —, the other sources kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Texture } from '../../world/texture/texture.ts'
import { backdropRotation, backdropShown, resolveBackdrop } from './backdrop.ts'
import { resolveSky } from './descriptor.ts'
import { DEFAULT_SKY_QUALITY } from './quality.ts'
import { skyLightGetsCube, skyLightSource } from './skyLight.ts'

const picture = () =>
  new Texture({ data: new Float32Array(8), width: 2, height: 1 }, 'data', 'rgba32f')

test('a backdrop shows nothing without a picture, and its settings default to the HDRI Backdrop’s', () => {
  assert.equal(resolveBackdrop({}), undefined)
  assert.equal(resolveBackdrop({ intensity: 2, map: null }), undefined)
  const map = picture()
  const part = resolveBackdrop({ map, rotation: 90 })!
  assert.equal(part.map, map)
  assert.deepEqual(part.settings, { intensity: 1, rotation: 90, visible: true })
  assert.equal(backdropRotation(part), Math.PI / 2)
})

test('a field the backdrop has not, a value it does not take, a map that is no picture are refused by name', () => {
  const map = picture()
  assert.throws(() => resolveBackdrop({ map, tint: [1, 0, 0] }), /backdrop: .*no field tint/)
  assert.throws(() => resolveBackdrop({ map, intensity: -1 }), /intensity/)
  assert.throws(() => resolveBackdrop({ map: {} }), /backdrop: map takes the texture/)
  const cube = new Texture([], 'cube')
  assert.throws(() => resolveBackdrop({ map: cube }), /backdrop: map takes the texture/)
})

/** The sky of `parts`, at the default quality. */
const skyOf = (parts: Record<string, unknown>) =>
  resolveSky({ skyLight: {}, backdrop: {}, ...parts } as never, DEFAULT_SKY_QUALITY)

test('a backdrop is the sky of a real-time sky light and of a specified cubemap given none', () => {
  const backdrop = { map: picture() }
  const realTime = skyOf({ backdrop }).skyLight!
  assert.equal(skyLightSource(realTime), 'backdrop')
  assert.equal(skyLightGetsCube(realTime), true)
  const specified = { realTimeCapture: false, sourceType: 'specifiedCubemap' }
  assert.equal(skyLightSource(skyOf({ backdrop, skyLight: specified }).skyLight!), 'backdrop')
  const cubemap = { size: 1, texels: new Float32Array(18) }
  const given = skyOf({ backdrop, skyLight: { ...specified, cubemap } }).skyLight!
  assert.equal(skyLightSource(given), 'specifiedCubemap', 'a cube given is its own sky')
  const scene = { realTimeCapture: false, sourceType: 'capturedScene' }
  assert.equal(skyLightSource(skyOf({ backdrop, skyLight: scene }).skyLight!), 'capturedScene')
  // No picture, no backdrop: the light's own source.
  assert.equal(skyOf({}).backdrop, undefined)
  assert.equal(skyLightSource(skyOf({}).skyLight!), 'realTime')
  assert.equal(skyLightSource(skyOf({ backdrop: false }).skyLight!), 'realTime')
})

test('a hidden backdrop keeps its picture and leaves the sky light its own sky', () => {
  const backdrop = { map: picture(), visible: false }
  const sky = skyOf({ backdrop })
  assert.ok(sky.backdrop, 'the part and its picture are held')
  assert.equal(backdropShown(sky.backdrop), false)
  assert.equal(skyLightSource(sky.skyLight!), 'realTime')
  assert.equal(backdropShown(skyOf({ backdrop: { ...backdrop, visible: true } }).backdrop), true)
  assert.throws(() => resolveBackdrop({ map: picture(), visible: 1 }), /visible/)
})
