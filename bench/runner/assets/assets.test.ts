import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { machineBudget, selectedScenes } from './assets.ts'
import { SAMPLE_MODELS, kebab, sceneGltfFile, scenesOnDisk } from './assetsCatalogue.ts'
import { missingModels } from './assetsFetch.ts'
import { plantedTree } from '../../../scripts/build/plantedPackage.fixture.ts'

test('a repository model name becomes the scene folder name', () => {
  assert.equal(kebab('Sponza'), 'sponza')
  assert.equal(kebab('SciFiHelmet'), 'sci-fi-helmet')
  assert.equal(kebab('ABeautifulGame'), 'abeautiful-game')
  assert.equal(kebab('NormalTangentMirrorTest'), 'normal-tangent-mirror-test')
})

test('every catalogue model says what it is kept for', () => {
  const models = Object.entries(SAMPLE_MODELS)
  assert.equal(models.length, 14)
  for (const [name, purpose] of models) {
    assert.match(name, /^[A-Za-z]+$/)
    assert.ok(purpose.length > 0, `${name} has no purpose`)
  }
})

test('a scene folder is one that holds a glTF, and a derived cache is not one', (t) => {
  const root = plantedTree(t, 'trillion3d-assets-', {
    'duck/Duck.gltf': '{}',
    'duck-derived/Duck.gltf': '{}',
    'facade-7/facade.gltf': '{}',
  })
  mkdirSync(join(root, 'notes'))
  // Catalogue order first, then whatever else was generated there.
  assert.deepEqual(scenesOnDisk(root), ['duck', 'facade-7'])
  assert.equal(sceneGltfFile(join(root, 'notes')), null)
  assert.equal(sceneGltfFile(join(root, 'nowhere')), null)
  assert.deepEqual(missingModels(root, ['Duck', 'Sponza']), ['Sponza'])
})

test('--only limits both steps, its absence takes the catalogue and the disk', () => {
  const models = ['Duck', 'Sponza']
  assert.deepEqual(selectedScenes(undefined, ['duck', 'facade-7'], models), {
    fetch: models,
    compile: ['duck', 'facade-7'],
  })
  assert.deepEqual(selectedScenes('sponza,facade-7', ['duck'], models), {
    fetch: ['Sponza'],
    compile: ['sponza', 'facade-7'],
  })
})

test('the compile budget is read off the machine, never chosen', () => {
  assert.deepEqual(machineBudget(12, 96 * 2 ** 30), { threads: 12, ramMb: 49152 })
  // A machine that reports nothing usable still gets a job it can run.
  assert.deepEqual(machineBudget(0, 0), { threads: 1, ramMb: 1 })
})
