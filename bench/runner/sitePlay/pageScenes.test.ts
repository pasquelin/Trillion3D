// The scenes whose caches a page loads (`pageScenes.ts`): named whole, or built from the page's
// constants and words; a path no scene of the recipe explains is refused.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pageScenes, servedCache, type SiteScene } from './pageScenes.ts'
import { PAGE, SCENE } from './caches.fixture.ts'

test('a page loads the caches it names whole, or by its scene’s folder joined to its cache', () => {
  const horse = { ...SCENE, directory: 'site/assets/examples/animals', cache: 'cache-horse' }
  const scenes = { district: SCENE, horse }
  const names = (text: string) => pageScenes(text, scenes).map(servedCache)
  assert.deepEqual(names(PAGE), ['assets/examples/district/cache'])
  assert.deepEqual(
    names("const A = '../assets/examples/animals'; load(`${A}/cache-horse/native/full/x`)"),
    ['assets/examples/animals/cache-horse'],
  )
  assert.deepEqual(
    names("const S = '../assets/examples/district/'; load(`${S}cache/native/full/x`)"),
    ['assets/examples/district/cache'],
  )
  assert.deepEqual(
    names("texture('../assets/examples/district/source/a.png')"),
    [],
    'a folder named for its sources alone loads no cache',
  )
})

test('a page that builds a cache’s path loads every scene its words can name', () => {
  const example = (name: string, cache?: string): SiteScene => ({
    ...SCENE,
    directory: `site/assets/examples/${name}`,
    ...(cache ? { cache } : {}),
  })
  const scenes = {
    tiles: example('terrain-tiles'),
    exact: example('terrain-tiles', 'cache-none'),
    kept: example('kept-triangles'),
    room: example('room'),
    coarse: example('room', 'cache-coarse'),
    fbx: example('interchange-fbx'),
    maya: example('interchange-maya'),
    blend: example('interchange-blend'),
  }
  const names = (text: string) => pageScenes(text, scenes).map(servedCache).sort()
  assert.deepEqual(
    names(
      "const cook = new Map([['exact', ['terrain-tiles/cache-none', 1]]]).get(model);\n" +
        "const [cache] = cook ?? ['kept-triangles/cache'];\n" +
        'load(`../assets/examples/${cache}/native/full/manifest.json`)',
    ),
    ['assets/examples/kept-triangles/cache', 'assets/examples/terrain-tiles/cache-none'],
  )
  assert.deepEqual(
    names(
      "const BAKES = { fine: 'cache', coarse: 'cache-coarse' };\n" +
        'load(`../assets/examples/room/${BAKES[bake]}/native/full/manifest.json`)',
    ),
    ['assets/examples/room/cache', 'assets/examples/room/cache-coarse'],
  )
  assert.deepEqual(
    names(
      "const FILES = ['fbx', 'maya'];\n" +
        'FILES.map((f) => load(`../assets/examples/interchange-${f}/cache/native/full/x`))',
    ),
    ['assets/examples/interchange-fbx/cache', 'assets/examples/interchange-maya/cache'],
  )
})

test('a page that loads a cache no scene of the recipe explains is refused', () => {
  for (const text of [
    "load('../hero/cache/native/x')",
    "load('../assets/examples/' + name + '/cache/native/full/x')",
    'load(`../assets/examples/${name}/native/full/x`)',
  ])
    assert.throws(() => pageScenes(text, { district: SCENE }), /SITE_PLAY_CACHES: .*native/, text)
})
