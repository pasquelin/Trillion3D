// A module says what it is, in one sentence an editor's list shows: a descriptor with none, or a
// blank one, is refused where it is declared. The engine's table of modules is the one list its
// worlds, an editor and the docs read: its names unique, each module it requires one of its own,
// each module's part names unique.
import test from 'node:test'
import assert from 'node:assert/strict'
import { defineModule } from './descriptor.ts'
import { ENGINE_MODULES } from './table.ts'

test('a module with no summary, or a blank one, is refused', () => {
  const declared = (summary: string) =>
    defineModule({ name: 'told', summary, enabledByDefault: false, requires: [], parts: [] })
  for (const summary of ['', '   ', '\n\t'])
    assert.throws(() => declared(summary), {
      name: 'TypeError',
      message: /^Module told has no summary/,
    })
  assert.throws(() => declared(undefined as never), TypeError)
  assert.equal(declared('A module of a test.').summary, 'A module of a test.')
})

test('the table names each module once, requires only its own, and each module its parts once', () => {
  const names = ENGINE_MODULES.map(({ name }) => name)
  assert.deepEqual(
    names,
    [
      'sky',
      'stats',
      'physics',
      'terrain',
      'particles',
      'audio',
      'animation',
      'effects',
      'benchmark',
      'guides',
      'pathTracing',
      'compiler',
      'volumes',
      'decals',
      'subsurface',
      'sampledLights',
      'deformation',
      'water',
      'ambientOcclusion',
      'hair',
      'fog',
      'translucencyVolume',
      'reflectionCaptures',
      'planarReflections',
      'lightProfiles',
      'lightFunctions',
      'autoExposure',
      'rectLightPictures',
      'displacement',
      'virtualTextures',
      'bakedLight',
      'foliage',
      'instruments',
      'gltfExport',
      'pawn',
      'worldPartition',
      'sortedTranslucency',
      'reflections',
      'bounce',
      'shadows',
    ],
    'every module, in its order',
  )
  assert.equal(new Set(names).size, names.length, 'each name once')
  for (const { name, requires, parts, summary } of ENGINE_MODULES) {
    for (const required of requires)
      assert.ok(names.includes(required as never), `${name} requires ${required}, in the table`)
    assert.equal(new Set<string>(parts).size, parts.length, `${name} names each part once`)
    assert.ok(summary.trim(), `${name} says what it is`)
  }
  assert.ok(Object.isFrozen(ENGINE_MODULES), 'the table is not written')
})
