// A parameter a page material holds that no surface draws is said by name, once a world, and the
// surface is drawn without it: never dropped in silence, never refused.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { createWorldMaterials } from './materials.ts'
import { NOT_DRAWN, sayNotDrawnOnce } from './notDrawn.ts'
import { hostSurface } from './surface.ts'
import { noticeNotDrawn } from '../../../diagnostic/world/worldNotices.ts'
import { EXTENSION_MAPS } from '../../../modules/gltfExport/materialExtensions.ts'

/** A table and what it said, in order. */
function listened() {
  const said: string[] = []
  return { said, table: createWorldMaterials((parameter) => void said.push(parameter)) }
}

test('a material holding iridescence is drawn and the world names it once', () => {
  const { said, table } = listened()
  const soap = material.meshPhysical({ iridescence: 0.5, roughness: 0.1 })
  table.entryOf(soap)
  assert.deepEqual(said, ['iridescence'])
  assert.equal(hostSurface(soap).family, 'physical', 'the surface is drawn, without it')
  table.entryOf(material.meshPhysical({ iridescence: 0.8 }))
  assert.deepEqual(said, ['iridescence'], 'once a world')
})

test('a silent value says nothing; written later, it is named at the next read', () => {
  const { said, table } = listened()
  const paint = material.meshPhysical({ iridescence: 0, specularColor: 0xffffff, dispersion: 0 })
  table.entryOf(paint)
  assert.deepEqual(said, [], 'zero factors and a white specular colour ask for nothing')
  paint.specularColor = 0xff8800
  table.entryOf(paint)
  paint.bumpMap = new Texture({ width: 2, height: 2 })
  table.entryOf(paint)
  assert.deepEqual(said, ['specularColor', 'bumpMap'])
})

test('every parameter of the table is one a surface record never carries', () => {
  for (const name of Object.keys(NOT_DRAWN)) {
    const value = name.endsWith('Map') ? new Texture({ width: 2, height: 2 }) : 0.5
    const paint = material.meshPhysical({ [name]: name === 'specularColor' ? 0xff0000 : value })
    const told: string[] = []
    sayNotDrawnOnce(paint, new Set(), (held) => void told.push(held))
    assert.deepEqual(told, [name])
    assert.equal(name in hostSurface(paint), false, `${name} reaches no surface`)
  }
})

test('once every parameter of the table is said, a material write reads none of them', () => {
  const said = new Set(Object.keys(NOT_DRAWN))
  const read: string[] = []
  const watched = new Proxy(material.meshPhysical({ iridescence: 1 }), {
    get: (target, key, receiver) => (read.push(String(key)), Reflect.get(target, key, receiver)),
  })
  sayNotDrawnOnce(watched, said, () => assert.fail('said twice'))
  assert.deepEqual(read, [], 'nothing read')
  said.delete('dispersion')
  sayNotDrawnOnce(watched, said, () => assert.fail('dispersion is silent'))
  assert.deepEqual(read, ['dispersion'], 'only what is left to say is read')
})

test('every map a glTF export writes, and the alpha map, reaches a surface or is named', () => {
  // The extensions' factors that switch a lobe on: their companions (an index, a bump's scale)
  // ask for nothing alone.
  const factors = ['iridescence', 'dispersion', 'specularColor']
  const record = hostSurface(material.meshPhysical())
  for (const name of [...EXTENSION_MAPS, 'alphaMap', ...factors])
    assert.ok(name in record !== name in NOT_DRAWN, `${name}: carried, or named as not drawn`)
})

test('the world says it on its channel, the parameter and the reason named', () => {
  const heard: unknown[][] = []
  noticeNotDrawn({ say: (...args) => void heard.push(args) }, 'iridescence', NOT_DRAWN.iridescence!)
  assert.deepEqual(heard, [
    [
      'material-not-drawn',
      `A material holds iridescence, which no surface draws (${NOT_DRAWN.iridescence}): drawn without it`,
      { kind: 'warning', parameter: 'iridescence', reason: NOT_DRAWN.iridescence },
    ],
  ])
})
