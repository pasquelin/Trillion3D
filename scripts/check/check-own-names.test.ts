import test from 'node:test'
import assert from 'node:assert/strict'
import { ownNameHits, pathHits, readsContent, surfaceHits } from './check-own-names.ts'
import { found, termsOf } from './check-own-names.fixture.ts'
import { countsOf, ratchet } from './own-names-ratchet.ts'

test('a coined name is caught inside a camel, snake or kebab identifier', () => {
  assert.deepEqual(found('const screenProbeView = VSM_PAGE\nload("surface-cache-cards")'), [
    [1, 'screen probe'],
    [1, 'VSM'],
    [2, 'surface cache'],
  ])
  assert.deepEqual(found('// the virtual shadow\n// maps and their capsuleShadows'), [
    [1, 'virtual shadow map'],
    [2, 'capsule shadow'],
  ])
})

test('a part of a coined name is caught in an identifier, an English word in prose is not', () => {
  const code = [
    'planVirtualShadowFrame(sceneLocalFog, LOCAL_FOG_SLOT)',
    'TRANSLUCENCY_LIGHTING_CODE.forward; translucencyLightingOf(flags)',
    'publishHeterogeneousCamera(screenShortRange(), SHORT_RANGE, shortRange)',
  ].join('\n')
  assert.deepEqual(found(code), [
    [1, 'virtual shadow'],
    [1, 'local fog'],
    [1, 'local fog'],
    [2, 'translucency lighting'],
    [2, 'translucency lighting'],
    [3, 'heterogeneous'],
    [3, 'short range'],
    [3, 'short range'],
    [3, 'short range'],
  ])
  const prose =
    '// a short-range ray, a short range, heterogeneous media; Heterogeneous at the start'
  assert.deepEqual(found(prose), [])
})

test("another engine's initials opening a name of code are caught, the same letters otherwise not", () => {
  const code = [
    'const hvView = HV_BINDING.view; struct HvVolume{}',
    'fn tvSlab(); TvTexel; TV_SH_WGSL',
    'let tv=t.tv_sec; const hv=h0; tvos; hvac; setHvView; MY_TV_X',
    `const table = '${'HvQy5c' + 'A'.repeat(100)}'`,
  ].join('\n')
  assert.deepEqual(found(code), [
    [1, 'HV initials'],
    [1, 'HV initials'],
    [1, 'HV initials'],
    [2, 'TV initials'],
    [2, 'TV initials'],
    [2, 'TV initials'],
  ])
})

test("another engine's collision names are caught spelt as its code spells them, the same words otherwise not", () => {
  const code = [
    "{ profile: 'BlockAllDynamic', objectType: 'worldStatic', enabled: 'queryOnly' }",
    'CAST_AT_OBJECT_TYPES; query.objectTypes; objectTypeWords(types); IgnoreOnlyPawn',
  ].join('\n')
  assert.deepEqual(found(code), [
    [1, 'BlockAllDynamic'],
    [1, 'objectType'],
    [1, 'worldStatic'],
    [1, 'queryOnly'],
    [2, 'objectType'],
    [2, 'objectType'],
    [2, 'objectType'],
    [2, 'pawn'],
  ])
  const ours = [
    'PhysicsBodyOptions; type ObjectType; createWorldDynamic(); createBlockAllocator()',
    'cNoCollisionValue; field.IsNoCollision(i, j); model.noCollision; isQueryOnlyish',
    '// an object type, a world static and dynamic, no collision, physics only',
  ].join('\n')
  assert.deepEqual(found(ours), [])
})

test('the universal words of 3D are no hit', () => {
  const universal =
    'clipmap froxel hzb HZB_MIP distanceField finalGather bentNormal skyLight hairStrands ' +
    'lightShafts hlod virtualTexturing shadowCascades radiosity reservoirGather'
  assert.deepEqual(found(universal), [])
})

test('a product is caught in any case, the English word and the unit alone left', () => {
  const products = 'Unreal UE5 UE_KINDA LUMEN_MAX_VIEWS lumenScene isNaniteMesh MegaLights'
  const more = 'NiagaraRibbon Chaos MetaHuman'
  assert.equal(
    termsOf(`${products} ${more}`).join(', '),
    'Unreal, UE, UE, Lumen, Lumen, Nanite, MegaLights, Niagara, Chaos, Metahuman',
  )
  assert.deepEqual(found("a lamp's lumen, 800 lumens, chaos, a substrate, an epic tale"), [])
  // An escape is no word: `\ue000` spells no product.
  assert.deepEqual(found("const mark = '\\ue000'"), [])
})

test('a physics or animation product is caught in any case, the English words left', () => {
  assert.deepEqual(termsOf('Euphoria EUPHORIA euphoria'), ['Euphoria', 'Euphoria', 'Euphoria'])
  assert.deepEqual(termsOf('NaturalMotion and Natural Motion'), ['NaturalMotion', 'NaturalMotion'])
  assert.deepEqual(found('the most natural motion of a body'), [])
  assert.deepEqual(termsOf('Godot Havok'), ['Godot', 'Havok'])
  assert.deepEqual(termsOf('PhysX createPhysXWorld PHYSX_STEP'), ['PhysX', 'PhysX', 'PhysX'])
  // Our own field, a physical x, is no product.
  assert.deepEqual(found('page.physX; const physX = 0\nphysX: 0'), [])
})

test('Unity is caught capitalised or inside an identifier, the English word alone is not', () => {
  assert.deepEqual(termsOf('Unity unityScene UNITY_TOOLS'), ['Unity', 'Unity', 'Unity'])
  assert.deepEqual(found('they live in unity with the rest'), [])
})

test('a scene or game library is caught, its look-alike words are not', () => {
  assert.deepEqual(termsOf('three.js Three.js threejs'), ['three.js', 'three.js', 'three.js'])
  assert.deepEqual(termsOf('const threeJs = THREE_JS'), ['three.js', 'three.js'])
  assert.deepEqual(found('three js files, three.encode(), three.json'), [])
  assert.deepEqual(termsOf('babylon.js babylonjs babylonJs BABYLON_JS'), [
    'Babylon.js',
    'Babylon.js',
    'Babylon.js',
    'Babylon.js',
  ])
  assert.deepEqual(termsOf('PlayCanvas, Babylon.js, CryEngine and Frostbite'), [
    'PlayCanvas',
    'Babylon.js',
    'CryEngine',
    'Frostbite',
  ])
  assert.deepEqual(found('a display canvas, babylon in prose, a play canvas, frostbite'), [])
})

test('a two-word product is caught joined or with both words capitalised, not as prose', () => {
  assert.deepEqual(
    termsOf('naturalmotion naturalMotion NaturalMotion NATURAL_MOTION Natural Motion'),
    Array(5).fill('NaturalMotion'),
  )
  assert.deepEqual(
    termsOf('playcanvas playCanvas PlayCanvas PLAY_CANVAS Play Canvas'),
    Array(5).fill('PlayCanvas'),
  )
  assert.deepEqual(
    termsOf('cryengine cryEngine CryEngine CRY_ENGINE Cry Engine'),
    Array(5).fill('CryEngine'),
  )
  const prose = [
    'Natural motion of the arms, the most natural motion',
    'Play canvas, a play canvas',
    'Cry engine, a cry engine',
  ].join('\n')
  assert.deepEqual(found(prose), [])
})

test('the kebab, namespace, module and package spellings of a library are caught, look-alikes are not', () => {
  assert.deepEqual(termsOf('three-js babylon-js'), ['three.js', 'Babylon.js'])
  assert.deepEqual(found('three-jsons, babylon-jsons'), [])
  assert.deepEqual(termsOf('new THREE.Mesh(THREE.Box3)'), ['three.js', 'three.js'])
  assert.deepEqual(found('THREE alone, three.encode(), THREE.x'), [])
  const modules = [
    "import { Mesh } from 'three'",
    "import 'three'",
    'const x = await import("three/addons/x.js")',
    "const t = require('three')",
  ].join('\n')
  assert.deepEqual(termsOf(modules), Array(4).fill('three.js'))
  assert.deepEqual(found("const list = ['one', 'two', 'three']; from 'threeish'"), [])
  assert.deepEqual(termsOf('install physx and @x/physx-js'), ['PhysX', 'PhysX'])
  assert.deepEqual(found('page.physX; physXs; physx_x'), [])
})

test('"the reference" meaning another engine is caught, a reference picture or number is not', () => {
  const text = [
    'as the reference does',
    'the reference image',
    'The reference',
    '// keeps it',
    'the reference engine',
    'the references',
    'a reference engine',
    'the',
    '// reference does',
    'a reference editor, two reference editors',
    'as the reference editor does',
    'the referenceEngine field',
    'the reference engines',
    'the reference engineering team',
    'the reference',
    '// editor does',
  ].join('\n')
  assert.deepEqual(found(text), [
    [1, 'the reference'],
    [3, 'the reference'],
    [5, 'reference engine'],
    [7, 'reference engine'],
    [8, 'the reference'],
    [10, 'reference editor'],
    [10, 'reference editor'],
    [11, 'reference editor'],
    [12, 'reference engine'],
    [13, 'reference engine'],
    [14, 'the reference'],
    [15, 'reference editor'],
  ])
})

test('a console variable is caught, a field read is not', () => {
  const text = '`r.Lumen.ScreenProbeGather.*` and `r.ScreenProbeGather 0`; r.P+=r.NoV;'
  assert.deepEqual(termsOf(text), [
    'r.* console variable',
    'Lumen',
    'screen probe',
    'r.* console variable',
    'screen probe',
  ])
})

test('a folder is reported once, a file by its own name', () => {
  const files = [
    'packages/a/screenProbe/x.ts',
    'packages/a/screenProbe/y.ts',
    'docs/surface-cache.md',
    'packages/a/hzb/z.ts',
  ]
  const hits = pathHits(files).map((hit) => [hit.file, hit.line, hit.term])
  assert.deepEqual(hits, [
    ['packages/a/screenProbe', 0, 'screen probe'],
    ['docs/surface-cache.md', 0, 'surface cache'],
  ])
})

test('a setting family, its keys and the module names are read', () => {
  const families = {
    surfaceCache: { rules: { surfaceCacheAtlasSize: {}, clipmapLevels: {} } },
    sky: { rules: { skyLightIntensity: {} } },
  }
  const modules = [{ name: 'pawn' }, { name: 'sky' }]
  const hits = surfaceHits(families, modules).map((hit) => [hit.file, hit.term, hit.context])
  assert.deepEqual(hits, [
    ['settings:surfaceCache', 'surface cache', 'surfaceCache'],
    ['settings:surfaceCache', 'surface cache', 'surfaceCacheAtlasSize'],
    ['modules', 'pawn', 'pawn'],
  ])
})

test('a new hit fails, a new file with one too, and a removed hit passes', () => {
  const baseline = countsOf(ownNameHits('a.ts', 'vsmPage()\nvsmTable()'))
  assert.deepEqual(baseline, { 'a.ts': { VSM: 2 } })
  assert.deepEqual(ratchet(baseline, baseline), { risen: [], fallen: [] })
  const added = countsOf(ownNameHits('a.ts', 'vsmPage()\nvsmTable()\nvsmView()'))
  assert.deepEqual(ratchet(baseline, added), {
    risen: [{ file: 'a.ts', term: 'VSM', count: 3, allowed: 2 }],
    fallen: [],
  })
  const newFile = countsOf([
    ...ownNameHits('a.ts', 'vsmPage()\nvsmTable()'),
    ...ownNameHits('b.ts', 'screenProbe'),
  ])
  assert.deepEqual(ratchet(baseline, newFile).risen, [
    { file: 'b.ts', term: 'screen probe', count: 1, allowed: 0 },
  ])
  const removed = countsOf(ownNameHits('a.ts', 'vsmPage()'))
  assert.deepEqual(ratchet(baseline, removed), {
    risen: [],
    fallen: [{ file: 'a.ts', term: 'VSM', count: 1, allowed: 2 }],
  })
  assert.deepEqual(ratchet(baseline, countsOf([])).fallen, [
    { file: 'a.ts', term: 'VSM', count: 0, allowed: 2 },
  ])
})

test('a recorded file of hashes is not read for names, the data beside it is', () => {
  assert.equal(readsContent('packages/sdk-browser/src/frame/slots/census.golden.json'), false)
  assert.equal(readsContent('packages/sdk-node/src/messages/messages.json'), true)
  assert.equal(readsContent('packages/sdk-browser/src/frame/slots/census.test.ts'), true)
})
