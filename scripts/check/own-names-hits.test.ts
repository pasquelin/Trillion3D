import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { foreignSymbolHits } from './own-names-hits.ts'
import { knownNames } from './cited-symbols.ts'
import { LIBRARY_NAMES } from './own-names-terms.ts'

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

test("the physics module's code declares names though a caller lists it without its text", () => {
  const root = join(import.meta.dirname, '..', '..')
  const layout = 'packages/physics-jolt-wasm/src/layout.h'
  const { declared } = knownNames(root, [layout], new Map())
  assert.ok(declared.has('ShapeKind'))
})
