import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { git as gitIn } from '../git/git-paths.ts'
import { foreignSymbolHits, undigested } from './own-names-hits.ts'
import { ownNameHits } from './check-own-names.ts'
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

test('a checked-out submodule adds no name of ours: the gate reads the same with it or without it', () => {
  const root = mkdtempSync(join(tmpdir(), 'own-names-submodule-'))
  const git = (cwd: string, ...args: string[]) =>
    gitIn(cwd, '-c', 'protocol.file.allow=always', ...args)
  const commit = (cwd: string) =>
    git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'c')
  try {
    const library = join(root, 'library')
    mkdirSync(library)
    writeFileSync(
      join(library, 'SpringPart.h'),
      'class SpringPart { void GetSubmergedVolume(); };\n',
    )
    git(library, 'init', '-q')
    git(library, 'add', '.')
    commit(library)
    const tree = join(root, 'tree')
    mkdirSync(tree)
    git(tree, 'init', '-q')
    git(tree, 'submodule', 'add', '-q', library, 'lib')
    commit(tree)
    const comment = '// As `SpringPart.h` holds it (`GetSubmergedVolume`).\n'
    const known = knownNames(tree, ['a.ts'], new Map([['a.ts', comment]]), [])
    assert.equal(known.basenames.has('SpringPart.h'), false)
    assert.equal(known.declared.has('SpringPart'), false)
    assert.equal(known.used?.has('GetSubmergedVolume'), false)
    assert.equal(foreignSymbolHits('a.ts', comment, known).length, 2)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("a golden's digests name nothing, whatever their letters spell; its keys do, and any other file's text", () => {
  const golden = 'packages/a/census.golden.json'
  const hits = (file: string, text: string) =>
    ownNameHits(file, undigested(file, text)).map(({ line, term }) => [line, term])
  const digests = '{\n  "pipelineLayouts": "veIP4r9ue4K1 184",\n  "frames[4]": "TMchn4IV0nwA 4"\n}'
  assert.deepEqual(hits(golden, digests), [])
  assert.deepEqual(hits('packages/a/other.json', digests), [[2, 'UE']])
  assert.deepEqual(hits(golden, '{\n  "UE shadows": "abcdefghijkl 3"\n}'), [[2, 'UE']])
  // A value of another shape is no digest.
  assert.deepEqual(hits(golden, '{\n  "shadows": "UE shadows"\n}'), [[2, 'UE']])
})
