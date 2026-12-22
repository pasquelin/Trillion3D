import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { build } from 'esbuild'
import { plantedTree } from './plantedPackage.fixture.ts'
import { staticClosure } from './bundle-hoist.ts'
import { foldDynamicImports, hoistedInto, linkedToCore } from './bundle-rewrite.ts'
// Read where a host that builds the engine from its sources imports it.
import { sourceFoldPlugin } from './bundle-fold.ts'

test('an engine dynamic import folds into its module, a family one stays a chunk', () => {
  const source = [
    'const codec = await import("./sdkWasm.js");',
    "loading ??= import('./session.js');",
    'const other = import(variable);',
  ].join('\n')
  const folded = foldDynamicImports(source, (specifier) => specifier === './session.js')
  // Every line keeps its place: the hoisted import is appended, the source map stays true.
  assert.deepEqual(folded.split('\n').slice(0, 3), [
    'const codec = await Promise.resolve(__folded0);',
    "loading ??= import('./session.js');",
    'const other = import(variable);',
  ])
  assert.match(folded, /\nimport \* as __folded0 from "\.\/sdkWasm\.js";\n$/)
})

test('a module without a dynamic import is left as it is', () => {
  const source = 'export const x = 1;\n'
  assert.equal(
    foldDynamicImports(source, () => false),
    source,
  )
})

test('a module linked to the core keeps every line in its place', () => {
  const source = 'export const x = 1;\nexport const y = 2;'
  assert.deepEqual(linkedToCore(source).split('\n').slice(0, 2), source.split('\n'))
})

test('a module hoisted into another keeps every line in its place, and nothing hoisted changes nothing', () => {
  const source = 'export const x = 1;\nexport const y = 2;'
  assert.equal(hoistedInto(source, []), source)
  const hoisted = hoistedInto(source, ['/a.js', '/b.js'])
  assert.deepEqual(hoisted.split('\n').slice(0, 2), source.split('\n'))
  assert.match(hoisted, /\nimport \{\} from "\/a\.js";\nimport \{\} from "\/b\.js";\n$/)
})

test("a host's build of the engine's sources folds as the engine's: one core with what it shares and what is hoisted, a chunk per family", async (t) => {
  // The host's entry re-exports the engine; the engine's module folds `codec`, keeps both families
  // as chunks, and names a type by `import('…')`, a module no build may fetch. `a` the core shares
  // with a family; `shared` the two families share alone, hoisted into the core.
  const root = plantedTree(t, 't3d-source-fold-', {
    'host/engine.ts': "export * from '../packages/sdk/index.ts';",
    'packages/sdk/package.json': '{ "sideEffects": false }',
    'packages/sdk/index.ts': `import { a } from './a.ts';
export type Shape = import('./types.ts').Shape;
export const open = (shape?: import('./types.ts').Shape) =>
  [a(), shape, import('./codec.ts'), import('./family.ts'), import('./other.ts')];`,
    'packages/sdk/a.ts': 'export const a = (): string => "a";',
    'packages/sdk/codec.ts': 'export const decode = (): string => "codec";',
    'packages/sdk/shared.ts': 'export const shared = (): string => "shared";',
    'packages/sdk/family.ts':
      "import { a } from './a.ts'; import { shared } from './shared.ts'; export const f = () => a() + shared();",
    'packages/sdk/other.ts':
      "import { shared } from './shared.ts'; export const g = () => shared();",
  })
  const families = new Map(
    ['family', 'other'].map((name) => [join(root, `packages/sdk/${name}.ts`), `sdk/${name}.js`]),
  )
  const { metafile, warnings } = await build({
    entryPoints: { engine: 'host/engine.ts' },
    absWorkingDir: root,
    bundle: true,
    format: 'esm',
    splitting: true,
    outdir: join(root, 'out'),
    logLevel: 'silent',
    metafile: true,
    plugins: [
      sourceFoldPlugin({
        root,
        entry: 'host/engine.ts',
        families,
        packages: join(root, 'packages'),
        hoisted: [join(root, 'packages/sdk/shared.ts')],
      }),
    ],
  })
  assert.deepEqual(warnings, [])
  const { outputs } = metafile
  const holding = (name: string) =>
    Object.keys(outputs).filter((file) =>
      Object.keys(outputs[file]!.inputs).some((input) => input.endsWith(`/${name}.ts`)),
    )
  // The core: its entry and the one chunk at most it imports statically, as the engine's own build
  // makes it (`foldPlugin`).
  const core = staticClosure(outputs, 'out/engine.js')
  assert.ok(core.length <= 2, `the core's entry imports one chunk at most: ${core.join(', ')}`)
  const inCore = (name: string) => {
    const files = holding(name)
    return files.length === 1 && core.includes(files[0]!)
  }
  assert.ok(inCore('codec'), "an engine's dynamic import: folded into the core")
  assert.ok(inCore('a'), 'shared with the core: the core’s, by the link')
  assert.ok(inCore('shared'), 'shared by the families alone: hoisted into the core')
  const [family] = holding('family'),
    [other] = holding('other')
  assert.ok(family && !core.includes(family), 'a family: a chunk of its own')
  assert.ok(other && other !== family && !core.includes(other), 'each family: its own chunk')
  assert.equal(Object.keys(outputs).length, core.length + 2, Object.keys(outputs).join(', '))
})
