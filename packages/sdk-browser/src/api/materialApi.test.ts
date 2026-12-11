// The page reads a scene's materials as detached copies and sets them live: every listed value
// lands in each surface the scene built from the entry, the engine is asked to read them again,
// and what it cannot apply to this material alone is refused by name before any write.
import test from 'node:test'
import assert from 'node:assert/strict'
import { scene } from './materialApi.fixture.ts'
import { coded } from '../../../sdk-core/src/contracts/cache.fixture.ts'

test('the scene materials are listed by table rank, each a detached copy', async () => {
  const { api, floor } = await scene()
  assert.deepEqual(
    api.materials().map(({ id, name, alphaMode }) => [id, name, alphaMode]),
    [
      ['0', 'floor', 'opaque'],
      ['1', 'leaves', 'mask'],
      ['2', 'left', 'opaque'],
      ['3', 'right', 'opaque'],
      ['4', 'glass', 'blend'],
    ],
  )
  const before = api.material('0')
  assert.deepEqual(before.tiling, [1, 1])
  for (const read of [api.materials()[0], api.material('0'), api.importedMaterials()[0]]) {
    // A host that ignores `readonly` writes into what it read: the engine must not see it.
    Reflect.set(read.baseColor, 0, 9)
    Reflect.set(read.emissive, 1, 9)
    Reflect.set(read.tiling!, 0, 9)
    read.roughness = 0
  }
  assert.deepEqual(api.material('0'), before)
  assert.deepEqual(api.importedMaterials()[0], before)
  assert.equal(floor[0].baseColor[0], 0.5)
  for (const id of ['9', '', ' 1', '1.0'])
    assert.throws(() => api.material(id), coded('UNKNOWN_MATERIAL'))
})

test('setMaterial writes each listed value into every surface of the material, live', async () => {
  const { api, floor, textures, refreshes } = await scene()
  const versions = floor.map((surface) => surface.version)
  const record = textures[0]
  const placement = record.placement
  api.setMaterial('0', {
    baseColor: [0.25, 0.5, 0.75],
    opacity: 0.5,
    metalness: 0.75,
    roughness: 0.25,
    emissive: [2, 1, 0],
    alphaMode: 'opaque',
    tiling: [4, 2],
  })
  assert.equal(refreshes.length, 1, 'the engine reads the surfaces again')
  const read = api.material('0')
  assert.deepEqual(read.baseColor, [0.25, 0.5, 0.75])
  assert.equal(read.opacity, 0.5)
  assert.equal(read.metalness, 0.75)
  assert.equal(read.roughness, 0.25)
  assert.deepEqual(read.emissive, [2, 1, 0])
  assert.deepEqual(read.tiling, [4, 2])
  assert.equal(read.alphaMode, 'opaque')
  for (const [i, surface] of floor.entries()) {
    assert.equal(surface.version, versions[i] + 1, 'every variant repainted in place')
    assert.equal(surface.baseColor[2], 0.75)
    assert.equal(surface.roughness, 0.25)
  }
  assert.deepEqual([textures[0].repeat.x, textures[0].repeat.y], [4, 2])
  assert.equal(
    record.placement,
    placement + 1,
    'the record itself is tiled, its transform composed',
  )
  assert.equal(record.transform[0], 4)
  api.setMaterial('1', { alphaCutoff: 0.25 })
  assert.equal(api.material('1').alphaCutoff, 0.25)
  assert.equal(api.importedMaterials()[0].roughness, 1, 'the file values stay readable')
  assert.equal(api.importedMaterials()[1].alphaCutoff, 0.5)
})

test('setMaterial refuses by name what it cannot apply to this material alone', async () => {
  const { api } = await scene()
  assert.throws(() => api.setMaterial('9', { roughness: 0 }), coded('UNKNOWN_MATERIAL'))
  assert.throws(() => api.setMaterial('0', { roughness: 2 }), coded('INVALID_MATERIAL'))
  assert.throws(() => api.setMaterial('0', { tiling: [0, 1] }), coded('INVALID_MATERIAL'))
  assert.throws(() => api.setMaterial('1', { tiling: [2, 2] }), coded('INVALID_MATERIAL'))
  assert.throws(() => api.setMaterial('2', { tiling: [2, 2] }), coded('MATERIAL_TEXTURE_SHARED'))
})

test('a source the session draws after a read joins the table; one let go leaves it', async () => {
  const { api, draws, bark, barkSurface } = await scene()
  const ids = () => api.materials().map(({ id }) => id)
  assert.deepEqual(ids(), ['0', '1', '2', '3', '4'], 'the table read before the model joined')
  api.setMaterial('0', { roughness: 0.25 })
  // A model joins the running session (`Engine.addPlacements`): its source is drawn now.
  draws.push(bark)
  assert.deepEqual(ids(), ['0', '1', '2', '3', '4', '5'])
  assert.equal(api.material('5').name, 'bark')
  api.setMaterial('5', { roughness: 0.5 })
  assert.equal(barkSurface.roughness, 0.5, 'a write reaches the joined surface')
  assert.deepEqual(
    api.importedMaterials().map(({ id, roughness }) => [id, roughness]),
    [
      ['0', 1],
      ['1', 1],
      ['2', 1],
      ['3', 1],
      ['4', 1],
      ['5', 0.75],
    ],
    "the file's values, whatever was written before or after the join",
  )
  // Let go (`Engine.releasePlacements`): drawn no more, listed no more.
  draws.splice(draws.indexOf(bark), 1)
  assert.deepEqual(ids(), ['0', '1', '2', '3', '4'])
  assert.throws(() => api.setMaterial('5', { roughness: 0 }), coded('UNKNOWN_MATERIAL'))
})
