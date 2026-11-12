import test from 'node:test'
import assert from 'node:assert/strict'
import { Material } from './material.ts'
import { Color } from '../math/color.ts'
import { Texture } from '../texture/texture.ts'
import { side, blending } from '../constants/index.ts'
import { leastHeapGrowth } from '../../runtime/collect.fixture.ts'

test('physical material records retain independent linear channels and supplied surface parameters', () => {
  const material = new Material(
    'meshStandard',
    {
      color: [0.2, 0.4, 0.6],
      emissive: [1, 0.5, 0.25],
      emissiveIntensity: 2,
      opacity: 0.3,
      metalness: 0.7,
      roughness: 0.8,
      side: 'double',
      alphaTest: 0.1,
      transparent: true,
    },
    { roughness: 0.2 },
  )
  assert.deepEqual(material.surface(), {
    baseColor: [0.2, 0.4, 0.6],
    emissive: [2, 1, 0.5],
    opacity: 0.3,
    metalness: 0.7,
    roughness: 0.8,
    side: 'double',
    alphaMode: 'blend',
    alphaCutoff: 0.1,
  })
  material.transparent = false
  assert.equal(material.surface().alphaMode, 'mask')
  material.alphaTest = 0
  assert.equal(material.surface().alphaMode, 'opaque')
  const copy = material.clone()
  assert.equal(copy.kind, 'meshStandard')
  assert.deepEqual(copy.surface(), material.surface())
  assert.notEqual(copy.color, material.color)
  copy.color.setRGB(0, 1, 0)
  assert.deepEqual(material.color.toArray(), [0.2, 0.4, 0.6])
})

test('sampled textures notify material wearers while bookkeeping and disposal stay quiet', () => {
  const texture = new Texture({ width: 2, height: 3 })
  const material = new Material('meshStandard', { map: texture })
  let writes = 0
  material._listeners.subscribe(() => writes++)
  texture.rotation = 0.3
  assert.equal(writes, 1)
  material.roughness = 0.4
  assert.equal(writes, 2)
  material.version = 100
  assert.equal(writes, 2)
  material.needsUpdate = true
  assert.equal(writes, 3)
  assert.equal(material.needsUpdate, false)
  material.dispose()
  texture.rotation = 0.5
  assert.equal(writes, 3)
})

test('a number, a flag or a name written as the material holds it tells no wearer; another value does', () => {
  const material = new Material('meshStandard', { roughness: 0.4 })
  let writes = 0
  material._listeners.subscribe(() => writes++)
  const version = material.version
  material.roughness = 0.4
  material.transparent = false
  material.side = 'front'
  assert.equal(writes, 0, 'as it is: no wearer told')
  assert.equal(material.version, version, 'as it is: no revision')
  material.roughness = 0.5
  assert.equal(writes, 1, 'another value: told once')
  material.needsUpdate = true
  assert.equal(writes, 2, 'the explicit change is told as ever')
  // A field read through a getter alone is refused, even of the value it reads: no write.
  assert.throws(() => Reflect.set(material, 'domain', material.domain), TypeError)
})

test('a flag and a name written each tick as the material holds them allocate nothing', () => {
  // Fields holding no fraction: a number held as one may be boxed by the runtime's own read of the
  // field a proxy's write is checked against, whatever the guard does.
  const material = new Material('meshStandard', { vertexColors: true, side: 'double' })
  let writes = 0
  material._listeners.subscribe(() => writes++)
  const least = leastHeapGrowth(() => {
    material.vertexColors = true
    material.side = 'double'
  }, 2_000)
  assert.ok(least < 10_000, `${least} bytes over two thousand ticks`)
  assert.equal(writes, 0, 'as it is: no wearer told')
  // A getter with its setter, written as it reads, is a field written as it is: nothing told.
  material.needsUpdate = false
  assert.equal(writes, 0, 'needsUpdate written as it reads: nothing told')
})

test('cloned materials own revisions, callbacks and color channels independently', () => {
  const source = new Material('meshPhong', { specular: new Color([0.2, 0.3, 0.4]) })
  let sourceChanges = 0,
    copyChanges = 0
  source._listeners.subscribe(() => sourceChanges++)
  source.version = 123
  const copy = source.clone()
  assert.equal(copy.isMaterial, true)
  assert.equal(copy.kind, 'meshPhong')
  assert.equal(copy.version, 0)
  assert.notEqual(copy._listeners, source._listeners)
  copy._listeners.subscribe(() => copyChanges++)
  copy.opacity = 0.4
  assert.equal(copy.version, 1)
  assert.equal(source.version, 123)
  assert.equal(sourceChanges, 0)
  assert.equal(copyChanges, 1)
  ;(copy.specular as Color).setRGB(0.7, 0.8, 0.9)
  assert.deepEqual((source.specular as Color).toArray(), [0.2, 0.3, 0.4])
  source.dispose()
  copy.roughness = 0.5
  assert.equal(copyChanges, 3)
})

test('unobserved host metadata and optional texture listeners do not make assignment fail', () => {
  const material = new Material('meshBasic')
  const extension = { isTexture: true }
  material.map = extension
  assert.equal(material.map, extension)
  material.map = null
  assert.equal(material.map, null)
  const hostData = { _listeners: new Set<() => void>() }
  material.hostData = hostData
  assert.equal(hostData._listeners.size, 0)
  const metadata = Symbol('host-texture')
  const texture = new Texture(null)
  Reflect.set(material, metadata, texture)
  const before = material.version
  texture.rotation = 0.5
  assert.equal(material.version, before)
})

test('a texture a material no longer samples stops repainting it, unless another field still holds it', () => {
  const texture = new Texture({ width: 2, height: 2 })
  const material = new Material('meshStandard', { map: texture, emissiveMap: texture })
  let writes = 0
  material._listeners.subscribe(() => writes++)
  material.map = null
  writes = 0
  texture.rotation = 0.1
  assert.equal(writes, 1, 'still sampled as the emissive map')
  material.emissiveMap = new Texture(null)
  writes = 0
  texture.rotation = 0.2
  assert.equal(writes, 0, 'sampled by no field')
})

test('a new material is an opaque front face, blended normally', () => {
  const material = new Material('meshStandard')
  assert.equal(material.surface().alphaMode, 'opaque')
  assert.equal(material.surface().side, side.front)
  assert.equal(material.blending, blending.normal)
  assert.equal(material.vertexColors, false, 'opt-in only')
})

test('a parameter given as undefined is not given', () => {
  const bare = new Material('meshStandard')
  assert.equal(new Material('meshStandard', { roughness: undefined }).roughness, bare.roughness)
})

test('a clone is heard by its own wearers alone', () => {
  const source = new Material('meshPhong', { specular: 0x112233 })
  let heard = 0
  source._listeners.subscribe(() => heard++)
  const copy = source.clone()
  copy.color.setRGB(0.1, 0.2, 0.3)
  ;(copy.specular as Color).setRGB(0.3, 0.2, 0.1)
  assert.equal(heard, 0)
})

test('the emission of a material’s graph may be negative only where the material allows it', () => {
  const plain = new Material('meshStandard')
  assert.equal(
    plain.allowNegativeEmissive,
    false,
    'held at zero, as every output is held to its range',
  )
  const allowing = new Material('meshStandard', { allowNegativeEmissive: true })
  assert.equal(allowing.allowNegativeEmissive, true)
  assert.equal(allowing.clone().allowNegativeEmissive, true, 'a clone keeps it')
  let heard = 0
  plain._listeners.subscribe(() => heard++)
  plain.allowNegativeEmissive = true
  assert.equal(heard, 1, 'a write is a change its wearers hear')
})

test('a material is a sky only where it asks', () => {
  const plain = new Material('meshBasic')
  assert.equal(plain.sky, false, 'off by default')
  const dome = new Material('meshBasic', { sky: true })
  assert.equal(dome.sky, true)
  assert.equal(dome.clone().sky, true, 'a clone keeps it')
  let heard = 0
  plain._listeners.subscribe(() => heard++)
  plain.sky = true
  assert.equal(heard, 1, 'a write is a change its wearers hear')
})

test('a material receives the clouds in its fog only where it asks', () => {
  const plain = new Material('meshStandard')
  assert.equal(plain.cloudFog, false, 'off by default')
  const asking = new Material('meshStandard', { cloudFog: true })
  assert.equal(asking.cloudFog, true)
  assert.equal(asking.clone().cloudFog, true, 'a clone keeps it')
  let heard = 0
  plain._listeners.subscribe(() => heard++)
  plain.cloudFog = true
  assert.equal(heard, 1, 'a write is a change its wearers hear')
})

test('a material has the lights cast contact shadows on it only where it asks', () => {
  const plain = new Material('meshStandard', { transparent: true })
  assert.equal(plain.contactShadows, false, 'off by default')
  const asking = new Material('meshStandard', { transparent: true, contactShadows: true })
  assert.equal(asking.contactShadows, true)
  assert.equal(asking.clone().contactShadows, true, 'a clone keeps it')
  let heard = 0
  plain._listeners.subscribe(() => heard++)
  plain.contactShadows = true
  assert.equal(heard, 1, 'a write is a change its wearers hear')
})

test('a material reads the shadows of the lights as the project does, until it asks for more', () => {
  const plain = new Material('meshStandard')
  assert.deepEqual(
    [
      plain.translucentLocalLightShadow,
      plain.translucentLocalLightShadowQuality,
      plain.translucentDirectionalLightShadowQuality,
    ],
    [false, 0, undefined],
    "off by default, the sun's read left to the surface",
  )
  const asking = new Material('meshStandard', {
    translucentLocalLightShadow: true,
    translucentLocalLightShadowQuality: 1,
    translucentDirectionalLightShadowQuality: 0.5,
  })
  assert.equal(asking.translucentLocalLightShadow, true)
  const clone = asking.clone()
  assert.deepEqual(
    [clone.translucentLocalLightShadowQuality, clone.translucentDirectionalLightShadowQuality],
    [1, 0.5],
    'a clone keeps them',
  )
  let heard = 0
  plain._listeners.subscribe(() => heard++)
  plain.translucentDirectionalLightShadowQuality = 1
  assert.equal(heard, 1, 'a write is a change its wearers hear')
})
