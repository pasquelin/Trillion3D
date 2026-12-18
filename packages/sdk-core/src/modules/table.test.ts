// A module says what it is, in one sentence an editor's list shows: a descriptor with none, or a
// blank one, is refused where it is declared. The engine's table of modules is the one list its
// worlds, an editor and the docs read: its names unique, each module it requires one of its own,
// each module's part names unique. Each module runs by default but those named off, requires none
// and has the parts it names, and a settings family is one module's whole or none: the one table
// every module's declaration is read in. The settings a module is a switch over and its views are
// frozen with it, none where it names none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { defineModule, type ModuleDescriptor, type ModuleSwitches } from './descriptor.ts'
import { ENGINE_MODULES, type EngineModuleName } from './table.ts'
import { MODULE_SETTING_FAMILIES } from './settingFamilies.ts'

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
      'marks',
      'subsurface',
      'sampledLights',
      'deformation',
      'water',
      'ambientOcclusion',
      'hair',
      'fog',
      'translucentLightVolume',
      'cubeCaptures',
      'planarReflections',
      'lightProfiles',
      'lightPatterns',
      'autoExposure',
      'rectLightPictures',
      'displacement',
      'virtualTextures',
      'bakedLight',
      'foliage',
      'instruments',
      'gltfExport',
      'avatar',
      'worldGrid',
      'sortedTranslucency',
      'reflections',
      'bounce',
      'shadows',
      'vehicleSounds',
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

test('each module runs by default but those named off, requires none and has no part but those named', () => {
  const off: readonly string[] = ['sky', 'stats', 'physics', 'pathTracing', 'sampledLights']
  const named: Partial<Record<EngineModuleName, readonly string[]>> = {
    sky: ['atmosphere', 'sun', 'skyLight', 'heightFog', 'clouds', 'backdrop'],
    stats: ['page', 'gpu', 'cpu', 'shadows', 'memory', 'scene', 'why', 'panel'],
    terrain: ['grass'],
    animation: ['cinematics'],
    effects: ['bloom', 'depthOfField', 'motionBlur', 'outline'],
    guides: ['transform'],
    worldGrid: ['hlod'],
  }
  for (const { name, enabledByDefault, requires, parts } of ENGINE_MODULES)
    assert.deepEqual(
      [enabledByDefault, requires, parts],
      [!off.includes(name), [], named[name] ?? []],
      name,
    )
})

test("the settings families of one module's alone, each with it; the others no module's", () => {
  // No module's, among others: the exposure and the volumetric fog; the foliage (the grass grows by
  // the family too); the light patterns (the cache's masks read its format); the rect light atlas
  // (the sampled lighting picks its program by `sampledLightsTexturedRectLights`); the texture
  // filtering (the headers every textured program reads by); and the view probes' light
  // (`indirectLight`). None is the instruments', the avatar's, the glTF export's nor the world grid's.
  // Read module by module: each module's families, sorted.
  const byModule: Partial<Record<EngineModuleName, string[]>> = {}
  for (const [family, module] of Object.entries(MODULE_SETTING_FAMILIES))
    (byModule[module!] ??= []).push(family)
  for (const families of Object.values(byModule)) families!.sort()
  assert.deepEqual(byModule, {
    ambientOcclusion: ['ambientOcclusion'],
    bakedLight: ['bakedLightVolume'],
    bounce: ['translucentBounce'],
    cubeCaptures: ['cubeCapture'],
    deformation: ['animation'],
    displacement: ['tessellation'],
    effects: ['bloom', 'depthOfField', 'motionBlur'],
    hair: ['hairStrands'],
    lightProfiles: ['lightProfile'],
    marks: ['marks'],
    pathTracing: ['pathTracing'],
    sky: ['skyQuality'],
    vehicleSounds: ['vehicleSounds'],
    volumes: ['densityVolumeRendering'],
  })
})

test('a module holds the settings it is a switch over and its views frozen, none where it names none', () => {
  const declared = (more: Partial<ModuleDescriptor>): ModuleDescriptor =>
    defineModule({
      name: 'told',
      summary: 'A module of a test.',
      enabledByDefault: true,
      requires: [],
      parts: [],
      ...more,
    })
  const plain = declared({})
  assert.deepEqual([plain.switches, plain.views], [{}, []])
  const named = declared({ switches: { shadowQuality: 0 }, views: ['rect-light-atlas'] })
  assert.deepEqual([named.switches, named.views], [{ shadowQuality: 0 }, ['rect-light-atlas']])
  for (const { name, switches, views } of [plain, named, ...ENGINE_MODULES] as ModuleDescriptor[])
    assert.ok(Object.isFrozen(switches) && Object.isFrozen(views), `${name}: frozen`)
})

test('the foliage module is a switch over the density of the copies that scale with it, at 0: none drawn, as while it is off', () => {
  const foliage = (ENGINE_MODULES as readonly ModuleDescriptor[]).find(
    ({ name }) => name === 'foliage',
  )
  assert.deepEqual(foliage?.switches, { foliageDensityScale: 0 })
})

test("a module's switches name settings of the world's registry, each at a value it takes", () => {
  const taken: ModuleSwitches = { shadowQuality: 0, bounce: false }
  // @ts-expect-error a name the registry holds none of
  const renamed: ModuleSwitches = { shadowQualty: 0 }
  // @ts-expect-error a value the setting cannot take
  const impossible: ModuleSwitches = { shadowQuality: 'off' }
  // @ts-expect-error the bounce is a switch
  const counted: ModuleSwitches = { bounce: 0 }
  assert.deepEqual([taken, renamed, impossible, counted].flatMap(Object.keys), [
    'shadowQuality',
    'bounce',
    'shadowQualty',
    'shadowQuality',
    'bounce',
  ])
})
