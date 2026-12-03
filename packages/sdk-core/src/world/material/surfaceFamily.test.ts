// A map its surface model never reads is refused by name, whatever the family: a tone ramp no model
// reads, a matcap's colour map, the normal map of every unlit family. A material refuses it where it
// is made or written, unchanged, so a world never meets it at draw time and no image stops.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../contracts/cache.ts'
import { Texture } from '../texture/texture.ts'
import { material } from './index.ts'
import { litFamily, unreadMapRefusal, type SurfaceFamily } from './surfaceFamily.ts'

const FAMILIES: SurfaceFamily[] = [
  'basic',
  'standard',
  'physical',
  'lambert',
  'phong',
  'normal',
  'matcap',
  'depth',
  'shadow',
]
const map = {}

test('a tone ramp is refused on every family: no model reads it', () => {
  for (const family of FAMILIES)
    assert.match(unreadMapRefusal(family, { gradientMap: map }) ?? '', /gradientMap/)
})

test('a normal map is refused on every unlit family, and read by every lit one', () => {
  const lit = ['standard', 'physical', 'lambert', 'phong', 'shadow']
  assert.deepEqual(FAMILIES.filter(litFamily), lit)
  for (const family of FAMILIES) {
    const refusal = unreadMapRefusal(family, { normalMap: map })
    if (lit.includes(family)) assert.equal(refusal, undefined, family)
    else assert.match(refusal ?? '', /normalMap/, family)
  }
})

test('a colour map is refused on a matcap alone, whose picture is its `matcap`', () => {
  for (const family of FAMILIES)
    assert.equal(!!unreadMapRefusal(family, { map }), family === 'matcap', family)
})

/** Whether `make` throws the material refusal, naming `parameter`. */
const refusedFor = (make: () => unknown, parameter: string) =>
  assert.throws(
    make,
    (error: unknown) =>
      error instanceof EngineError &&
      error.code === 'INVALID_MATERIAL' &&
      error.details.parameter === parameter &&
      new RegExp(parameter).test(error.message),
  )

test('a matcap that declares a map is refused at its creation, not at its first image', () => {
  const picture = new Texture()
  refusedFor(() => material.meshMatcap({ map: picture }), 'map')
  refusedFor(() => material.meshBasic({ normalMap: picture }), 'normalMap')
  refusedFor(() => material.meshToon({ gradientMap: picture }), 'gradientMap')
  const matcap = material.meshMatcap({ matcap: picture, color: 0x808080 })
  assert.equal(matcap.matcap, picture, 'its picture is its `matcap`')
  assert.equal(material.meshStandard({ map: picture, normalMap: picture }).map, picture)
  // A map of none is no refusal, held as none: no field of null.
  assert.equal(material.meshMatcap({ map: null }).map, undefined, 'no map is no refusal')
})

test('a map written later is refused too, and leaves the material as it was', () => {
  const picture = new Texture()
  const matcap = material.meshMatcap()
  const version = matcap.version
  refusedFor(() => (matcap.map = picture), 'map')
  assert.equal(matcap.map, undefined)
  assert.equal(matcap.version, version, 'no wearer told of a change')
  const normal = material.meshNormal()
  refusedFor(() => (normal.normalMap = picture), 'normalMap')
  matcap.matcap = picture
  assert.equal(matcap.matcap, picture)
})
