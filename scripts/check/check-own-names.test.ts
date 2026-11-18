import test from 'node:test'
import assert from 'node:assert/strict'
import { allow, ownNameHits, pathHits, surfaceHits } from './check-own-names.ts'
import { foreignSymbolHits } from './own-names-hits.ts'
import { countsOf, ratchet } from './own-names-ratchet.ts'
import { knownNames } from './cited-symbols.ts'
import { LIBRARY_NAMES } from './own-names-terms.ts'

/** Each hit of `text` as its line and its term. */
const found = (text: string) => ownNameHits('a.ts', text).map((hit) => [hit.line, hit.term])
/** The terms of `text`'s hits, in order. */
const termsOf = (text: string) => ownNameHits('a.ts', text).map((hit) => hit.term)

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
  ].join('\n')
  assert.deepEqual(found(text), [
    [1, 'the reference'],
    [3, 'the reference'],
    [5, 'the reference'],
    [7, 'reference engine'],
    [8, 'the reference'],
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

test('an allowed line passes, the rest of its file is counted, and an idle entry is reported', () => {
  const guard = 'packages/x/programs.test.ts'
  const text = 'assert.doesNotMatch(text, /Unreal|Epic|Lumen|Nanite|Substrate/)\n// as Unreal does'
  const guarded = { file: guard, line: /unreal\|epic/i }
  const idle = { file: 'packages/x/gone.test.ts', line: /unreal\|epic/i }
  const { kept, unused } = allow(ownNameHits(guard, text), [guarded, idle])
  assert.deepEqual(
    kept.map((hit) => [hit.line, hit.term]),
    [[2, 'Unreal']],
  )
  assert.deepEqual(unused, [idle])
})

test('a prefix entry allows every path under it, a path hit included, and its idle one is reported', () => {
  const text = '// a Unity scene, as Unreal does'
  const hits = [
    ...ownNameHits('driver/unity/a.rs', text),
    ...ownNameHits('driver/other.rs', text),
    ...pathHits(['driver/Unity-things/a.rs']),
  ]
  const under = { under: 'driver/unity', terms: ['Unity'] }
  const folder = { under: 'driver/Unity', terms: ['Unity'] }
  const idle = { under: 'nowhere/' }
  const { kept, unused } = allow(hits, [under, folder, idle])
  assert.deepEqual(
    kept.map((hit) => [hit.file, hit.term]),
    [
      ['driver/unity/a.rs', 'Unreal'],
      ['driver/other.rs', 'Unity'],
      ['driver/other.rs', 'Unreal'],
    ],
  )
  assert.deepEqual(unused, [idle])
})

test('an entry with terms allows those terms and no other, one without allows every term', () => {
  const hits = ownNameHits('a.ts', 'unityScene(); // as Unreal does, with three.js')
  assert.deepEqual(
    hits.map((hit) => hit.term),
    ['Unity', 'Unreal', 'three.js'],
  )
  const some = { file: 'a.ts', terms: ['Unity', 'three.js'] }
  const missing = { file: 'a.ts', terms: ['Godot'] }
  const partial = allow(hits, [some, missing])
  assert.deepEqual(
    partial.kept.map((hit) => hit.term),
    ['Unreal'],
  )
  assert.deepEqual(partial.unused, [missing])
  const all = { file: 'a.ts' }
  assert.deepEqual(allow(hits, [all]), { kept: [], unused: [] })
})

test('a symbol of another engine cited in a comment or a doc is counted, a name of ours is not', () => {
  const known = {
    basenames: new Set(['shade.wgsl']),
    declared: new Set(['PagedShadowView']),
    used: new Set(LIBRARY_NAMES),
  }
  const code = [
    '// As `Foo.usf` and `FSceneView::Init` do (`GetFooBar`, `bUseCache`).',
    '/** Our `PagedShadowView` in `shade.wgsl`, refused with an `AbortError`. */',
    "const cited = '`GetFooBar`' // `WebgpuRun.frame`, `ABeautifulGame.gltf`",
  ].join('\n')
  const hits = (file: string, text: string) =>
    foreignSymbolHits(file, text, known).map((hit) => [hit.line, hit.term, hit.context.length > 0])
  const symbol = (line: number) => [line, 'foreign symbol', true]
  assert.deepEqual(hits('a.ts', code), [symbol(1), symbol(1), symbol(1), symbol(1)])
  const doc = '`TargetArmLength`, `PagedShadowView`\n```ts\nwatch(`GetFooBar`)\n```\n`Foo.cpp:12`'
  assert.deepEqual(hits('a.md', doc), [symbol(1), symbol(5)])
})

test('a shader file of another engine and a bare line citation in a comment are counted, our file:line is not', () => {
  const known = { basenames: new Set(['volumeLod.ts']), declared: new Set<string>() }
  const lines = (text: string, file = 'a.ts') =>
    foreignSymbolHits(file, text, known).map((hit) => hit.line)
  // Unticked file names, with or without a line range.
  assert.deepEqual(
    lines('// the pass (Composite.usf:26-35, Common.ush)\n// and Other.usf'),
    [1, 1, 2],
  )
  // A lone ticked or parenthesised number, the first of a list or after a comma.
  assert.deepEqual(lines('/** The factor (`:877`) and (:76, :81). */'), [1, 1, 1])
  // Our own file and line, a time, a ratio and a type annotation are not citations.
  assert.deepEqual(lines('// see volumeLod.ts:52 and (volumeLod.ts:52) at 12:30, a: 5, x:1'), [])
  assert.deepEqual(lines('const a = (:9)\nconst b = { x:42 }\n'), [])
  assert.deepEqual(lines('Read the pass (Composite.usf:26) and `:9`.', 'a.md'), [1, 1])
  // Another line of our file, after it in a list, is ours; a lone line after a sentence is not.
  assert.deepEqual(lines('| `frame/prepare/preparePages.ts:62`, `:67`, `:70` |', 'a.md'), [])
  assert.deepEqual(lines('// read in volumeLod.ts:52, :60 and then the factor (`:877`)'), [1])
})

test('a name the code uses, or its end from an inner capital, is ours; a word of a comment is not', () => {
  const texts = new Map([
    ['a.ts', "const rayTracedShadowsPointLights = 'WorldNormal' // `GetFooBar`\n"],
    ['b.md', '`GetBarBaz`'],
  ])
  const { used } = knownNames(import.meta.dirname, [], texts, ['UsdLux'])
  for (const name of ['rayTracedShadowsPointLights', 'PointLights', 'WorldNormal', 'UsdLux'])
    assert.ok(used?.has(name), name)
  for (const name of ['GetFooBar', 'GetBarBaz']) assert.equal(used?.has(name), false, name)
})
