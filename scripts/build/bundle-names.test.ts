import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SourceMap } from 'node:module'
import { build } from 'esbuild'
import { BUNDLE_ENTRY, bundleOptions } from './build-bundle.ts'
import { namedOnce, shiftedMappings, writeNamesOnce } from './bundle-names.ts'
import { plantedTree } from './plantedPackage.fixture.ts'

const file = (source: string) => ({ source, mappings: '' })

test("a shared chunk exports its symbols by its code's own names, and its importers ask them so", () => {
  const written = namedOnce(
    new Map([
      ['page.js', file('import{a as x,b as y}from"./shared.js";export{y as Open,x as Alpha};\n')],
      [
        'shared.js',
        file('var q=1,k=2;export{q as a,k as b};\n//# sourceMappingURL=shared.js.map\n'),
      ],
      ['family.js', file('import{a as r}from"./shared.js";var a=r+1;export{a as step};\n')],
      ['other.js', file('import{step as s}from"./family.js";import"./bare.js";s();\n')],
    ]),
    new Set(['shared.js']),
  )
  const source = (name: string) => written.get(name)!.source
  assert.equal(source('page.js'), 'export{q as Alpha,k as Open}from"./shared.js";\n')
  assert.equal(
    source('shared.js'),
    'var q=1,k=2;export{k,q};\n//# sourceMappingURL=shared.js.map\n',
  )
  assert.equal(
    source('family.js'),
    'import{q as r}from"./shared.js";var a=r+1;export{a as step};\n',
  )
  assert.equal(
    source('other.js'),
    'import{step as s}from"./family.js";import"./bare.js";s();\n',
    "a family's own names stay, and a bare import",
  )
})

test('a file that exports code of its own keeps its imports', () => {
  const page = 'import{a as x}from"./shared.js";export{x as Alpha,z as Own};\n'
  const written = namedOnce(new Map([['page.js', file(page)]]), new Set(['shared.js']))
  assert.equal(written.get('page.js')!.source, page)
})

test('an import or an export of a form not read is refused, never left on a name that is gone', () => {
  const shared = { source: 'var x=1;export{x as a};\n', mappings: '' }
  const written = (chunk: string, page: string) =>
    namedOnce(
      new Map([
        ['chunk.js', { ...shared, source: chunk }],
        ['page.js', { source: page, mappings: '' }],
      ]),
      new Set(['chunk.js']),
    )
  const page = 'import{a as y}from"./chunk.js";console.log(y);\n'
  assert.match(written(shared.source, page).get('page.js')!.source, /^import\{x as y\}/)
  assert.throws(
    () => written(shared.source, `/* a banner */${page}`),
    /page\.js: its import of chunk/,
  )
  assert.throws(
    () => written('var x=1;export{x as a};/*! a licence */\n', page),
    /chunk\.js: its export/,
  )
})

test("the first line's first segment alone moves with its code", () => {
  // A column of 0, 16 and 400 more (`A`, `gB`, `gZ`), and one taken back.
  assert.equal(shiftedMappings('AAAA,CAAC', 16), 'gBAAA,CAAC')
  assert.equal(shiftedMappings('gBAAA,CAAC', -16), 'AAAA,CAAC')
  assert.equal(shiftedMappings('AAAA', 400), 'gZAAA')
  assert.equal(shiftedMappings(';AAAA', 16), ';AAAA', 'no code on the first line')
})

// A bundle built as the CDN's is: a page's entry, a family fetched on demand, what they share.
test('the bundle written again runs the same, and its maps name each line of its sources', async (t) => {
  const long = (name: string) => `export const ${name} = (n) => n > 2 ? ${name}(n - 1) + n : n;\n`
  const root = plantedTree(t, 't3d-names-', {
    'package.json': '{ "type": "module" }',
    'core.js': `export { first, second } from './shared.js';
export const family = () => import('./family.js');\nexport const own = 7;\n`,
    'shared.js': `${long('first')}${long('second')}${long('third')}`,
    'family.js': `import { first, third } from './shared.js';
export const total = () => first(4) * third(3);\nexport const fails = () => { throw new Error('here'); };\n`,
  })
  const { metafile } = await build({
    ...bundleOptions(root),
    entryPoints: { [BUNDLE_ENTRY.replace(/\.js$/, '')]: join(root, 'core.js') },
    splitting: true,
    metafile: true,
  })
  const mapped = (name: string) => {
    const source = readFileSync(join(root, name), 'utf8')
    const map = new SourceMap(JSON.parse(readFileSync(join(root, `${name}.map`), 'utf8')) as never)
    const column = source.split('\n')[0].indexOf('throw')
    const { originalSource, originalLine } = map.findEntry(0, column) as {
      originalSource: string
      originalLine: number
    }
    return [originalSource, originalLine]
  }
  const family = Object.keys(metafile.outputs).find((path) => /family-\w+\.js$/.test(path))!
  const name = family.slice(family.lastIndexOf('/') + 1)
  const before = mapped(name)
  assert.deepEqual(before, ['family.js', 2])
  writeNamesOnce(root, metafile, BUNDLE_ENTRY)
  assert.deepEqual(mapped(name), before, 'the map follows the code')
  const page = (await import(pathToFileURL(join(root, BUNDLE_ENTRY)).href)) as {
    first(n: number): number
    own: number
    family(): Promise<{ total(): number }>
  }
  assert.equal(page.first(3), 5)
  assert.equal(page.own, 7)
  assert.equal((await page.family()).total(), 45)
})
