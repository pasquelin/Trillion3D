// A material a page makes is a sky by its own option (`Material.sky`): the surface it declares is the
// one a compiled sky material declares, and all that draws a sky reads that surface alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { declareSurface } from '../../../geometry/pages/surfaceRecord.ts'
import { createWorldMaterials } from './materials.ts'
import { hostSurface } from './surface.ts'

test('a sky material a page makes declares the surface a compiled one does', () => {
  const paint = material.meshBasic({ sky: true, color: 0x204060 })
  const made = hostSurface(paint),
    compiled = declareSurface({ family: 'basic', sky: true, color: paint.color })
  const fields = [
    'sky',
    'lit',
    'transparent',
    'opacity',
    'blending',
    'depthTest',
    'baseColor',
  ] as const
  for (const field of fields) assert.deepEqual(made[field], compiled[field], field)
  assert.equal(made.sky, true)
  assert.equal(made.transparent, true, 'in the plan of what is blended, which the sky pass draws')
  assert.equal(made.lit, false)
})

test('whatever its kind, a sky takes no light; and none is a sky by default', () => {
  assert.equal(hostSurface(material.meshStandard({ sky: true })).lit, false)
  assert.equal(hostSurface(material.meshStandard({ sky: true, opacity: 0.5 })).opacity, 1)
  assert.equal(hostSurface(material.meshBasic()).sky, false)
  assert.equal(hostSurface(material.meshStandard()).lit, true)
})

test('written on a worn material, a sky is a new entry: its pass is laid out when a session opens', () => {
  const table = createWorldMaterials()
  const paint = material.meshBasic()
  const entry = table.entryOf(paint)
  paint.sky = true
  const dome = table.entryOf(paint)
  assert.notEqual(dome, entry)
  assert.deepEqual(table.takeRepainted(), [], 'never written in place')
  assert.equal(dome.material.sky, true)
})

test('a new picture on a sky keeps its entry: a video’s frame, a canvas redrawn', () => {
  const table = createWorldMaterials()
  const map = new Texture({ width: 2, height: 2 })
  const dome = material.meshBasic({ sky: true, map })
  const entry = table.entryOf(dome)
  map.needsUpdate = true
  assert.equal(table.entryOf(dome), entry)
  assert.deepEqual(table.takeRepainted(), [{ entry, values: false }])
})
