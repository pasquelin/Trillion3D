import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { moduleSpecifier, writeTree, plantedTree } from './plantedPackage.fixture.ts'
import { basename, join } from 'node:path'
import { build, type Metafile } from 'esbuild'
import {
  CORE_ENTRY,
  FAMILY_MODULES,
  RENDERER_FAMILIES,
  foldDynamicImports,
  foldPlugin,
  hoistedInto,
  linkedToCore,
  rendererMember,
  rendererModule,
  sharedBeside,
  sourceFoldPlugin,
  staticClosure,
} from './bundle-fold.ts'
import { BUNDLE_ENTRY, BUNDLE_PRELOAD, hostedBuild } from './build-bundle.ts'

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

test("the bundle keeps as chunks exactly the engine's families, physics among them", () => {
  const registry = readFileSync('packages/sdk-browser/src/session/host/families.ts', 'utf8')
  const loaded = [...registry.matchAll(/import\('\.\.\/\.\.\/([^']+)\.ts'\)/g)].map(
    ([, path]) => `sdk-browser/src/${path}.js`,
  )
  assert.deepEqual(Object.values(FAMILY_MODULES).flat().sort(), loaded.sort())
})

test('a module linked to the core keeps every line in its place', () => {
  const source = 'export const x = 1;\nexport const y = 2;'
  assert.deepEqual(linkedToCore(source).split('\n').slice(0, 2), source.split('\n'))
})

test('the core is one chunk whichever families share its modules, and nothing warns', async (t) => {
  const root = plantedTree(t, 't3d-fold-')
  const [webgpu] = FAMILY_MODULES.webgpu,
    [physics] = FAMILY_MODULES.physics
  // The core holds `a` and `b`, each shared with one family; `c` is the two families' alone.
  const uses = (from: string, names: string[]) =>
    names
      .map((name) => `import { ${name} } from '${moduleSpecifier(from, `sdk/${name}.js`)}';`)
      .join('')
  writeTree(root, {
    // The package declares no effects, as the engine's does.
    'sdk/package.json': '{ "sideEffects": false }',
    [CORE_ENTRY]: `${uses(CORE_ENTRY, ['a', 'b'])}export const open = () => [a(), b(),
import('${moduleSpecifier(CORE_ENTRY, webgpu)}'), import('${moduleSpecifier(CORE_ENTRY, physics)}')];`,
    'sdk/a.js': 'export const a = () => "a";',
    'sdk/b.js': 'export const b = () => "b";',
    'sdk/c.js': 'export const c = () => "c";',
    [webgpu]: `${uses(webgpu, ['a', 'c'])}export const draw = () => a() + c();`,
    [physics]: `${uses(physics, ['b', 'c'])}export const step = () => b() + c();`,
  })
  const out = join(root, 'out')
  const { warnings } = await build({
    entryPoints: { core: join(root, CORE_ENTRY) },
    bundle: true,
    format: 'esm',
    splitting: true,
    outdir: out,
    logLevel: 'silent',
    plugins: [foldPlugin(root)],
  })
  assert.deepEqual(warnings, [])
  // Unlinked, `a` and `b` would each be a chunk of its own the core's entry imports.
  const core = readFileSync(join(out, 'core.js'), 'utf8')
  const imported = [...core.matchAll(/(?:\bfrom\s*|\bimport\s*)"\.\/[^"]+"/g)]
  assert.ok(imported.length <= 1, `the core's entry imports one chunk at most: ${core}`)
  // The core's entry and what it imports, the families' shared module, each family.
  assert.equal(readdirSync(out).length, 4 + imported.length, readdirSync(out).join(', '))
})

test('a module hoisted into another keeps every line in its place, and nothing hoisted changes nothing', () => {
  const source = 'export const x = 1;\nexport const y = 2;'
  assert.equal(hoistedInto(source, []), source)
  const hoisted = hoistedInto(source, ['/a.js', '/b.js'])
  assert.deepEqual(hoisted.split('\n').slice(0, 2), source.split('\n'))
  assert.match(hoisted, /\nimport \{\} from "\/a\.js";\nimport \{\} from "\/b\.js";\n$/)
})

test('every row of the pass slots is a renderer family', () => {
  const slots = readdirSync('packages/sdk-browser/src/modules', {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((file) => file.endsWith('engine.ts'))
    .flatMap((file) => {
      const source = readFileSync(join('packages/sdk-browser/src/modules', file), 'utf8')
      return /: PassSlot = \{\s*family: '(\w+)'/.exec(source)?.[1] ?? []
    })
  assert.ok(slots.length > 20, `the rows found: ${slots.join(', ')}`)
  assert.deepEqual(
    slots.filter((family) => !(RENDERER_FAMILIES as readonly string[]).includes(family)),
    [],
  )
})

test('the renderer is one file with what its families share, the core apart; a module it may not hold stays a chunk', async (t) => {
  const root = plantedTree(t, 't3d-host-')
  const [webgpu] = FAMILY_MODULES.webgpu,
    [ao] = FAMILY_MODULES.ambientOcclusion,
    [sky] = FAMILY_MODULES.sky,
    [physics] = FAMILY_MODULES.physics
  const uses = (from: string, names: string[]) =>
    names
      .map((name) => `import { ${name} } from '${moduleSpecifier(from, `sdk/${name}.js`)}';`)
      .join('')
  // `r` the renderer shares with both rows, `s` the rows share alone, `kept` too, which the
  // renderer may not hold, and `t`, which imports it; `p` a row shares with physics, which no
  // image asks. `s` also exports `unread`, which no module imports.
  const dynamic = (to: string) => `import('${moduleSpecifier(CORE_ENTRY, to)}')`
  writeTree(root, {
    'sdk/package.json': '{ "sideEffects": false }',
    [CORE_ENTRY]: `export const open = () => [${[webgpu, ao, sky, physics].map(dynamic).join(', ')}];`,
    'sdk/r.js': 'export const r = () => "r";',
    'sdk/s.js': 'export const s = () => "s";\nexport const unread = () => "unread by any row";',
    'sdk/kept.js': 'export const kept = () => "kept";',
    'sdk/p.js': 'export const p = () => "p";',
    'sdk/t.js': `${uses('sdk/t.js', ['kept'])}export const t = () => kept();`,
    [webgpu]: `${uses(webgpu, ['r'])}export const draw = () => r();`,
    [ao]: `${uses(ao, ['r', 's', 't', 'p'])}export const ao = () => r() + s() + t() + p();`,
    [sky]: `${uses(sky, ['r', 's', 't'])}export const sky = () => r() + s() + t();`,
    [physics]: `${uses(physics, ['p'])}export const step = () => p();`,
  })
  const out = join(root, 'out')
  const options = {
    entryPoints: { core: join(root, CORE_ENTRY) },
    absWorkingDir: root,
    bundle: true,
    format: 'esm',
    splitting: true,
    outdir: out,
    logLevel: 'silent',
    metafile: true,
  } as const
  const { hoisted, result } = await hostedBuild(options, (shared) => [foldPlugin(root, shared)], {
    host: rendererModule(root),
    member: rendererMember(root),
    may: (path) => !path.endsWith('kept.js'),
  })
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(hoisted, [join(root, 'sdk/s.js')])
  const holding = (name: string) =>
    Object.entries(result.metafile.outputs)
      .filter(([, { inputs }]) =>
        Object.keys(inputs).some((input) => input.endsWith(`/${name}.js`)),
      )
      .map(([file]) => basename(file))
  const [renderer] = holding('webgpuCode')
  assert.deepEqual(holding('r'), [renderer], 'shared with the renderer: the renderer’s file')
  assert.deepEqual(holding('s'), [renderer], 'shared by its rows alone: hoisted into it')
  const written = readFileSync(join(out, renderer!), 'utf8')
  assert.ok(
    !written.includes('unread by any row'),
    'an export of a hoisted module that no module imports: shaken off, never written in the renderer',
  )
  assert.notEqual(holding('kept')[0], renderer, 'one it may not hold: a chunk of the rows')
  assert.notEqual(holding('t')[0], renderer, 'nor one that imports it')
  assert.notEqual(holding('p')[0], renderer, 'shared with physics: never the renderer’s')
})

test('a module in a cycle with one that imports a refused module is refused too, whichever is met first', (t) => {
  // `a` imports `b` and `c`, `b` imports `a` back, and the host may not hold `c`: met first, `a`
  // is still under way when `b` reads it, and `b` must not keep that unfinished answer.
  const root = plantedTree(t, 't3d-cycle-', {
    'host.js': '',
    'member.js': '',
    'a.js': '',
    'b.js': '',
    'c.js': '',
  })
  const statically = (...paths: string[]) =>
    paths.map((path) => ({ path, kind: 'import-statement' as const }))
  const metafile = {
    inputs: {
      'a.js': { imports: statically('b.js', 'c.js') },
      'b.js': { imports: statically('a.js') },
      'c.js': { imports: [] },
    },
    outputs: {
      'out/host.js': { entryPoint: 'host.js', imports: [], inputs: { 'host.js': {} } },
      'out/member.js': {
        entryPoint: 'member.js',
        imports: statically('out/chunk.js'),
        inputs: { 'member.js': {} },
      },
      'out/chunk.js': { imports: [], inputs: { 'a.js': {}, 'b.js': {}, 'c.js': {} } },
    },
  } as unknown as Metafile
  const hoisted = sharedBeside(metafile, {
    root,
    host: join(root, 'host.js'),
    member: (entry) => entry === join(root, 'member.js'),
    may: (path) => !path.endsWith('c.js'),
  })
  assert.deepEqual(hoisted, [], '`b` imports `a`, which brings `c`: none of the three is hoisted')
})

test("a page preloads the build's entry and every file it imports statically, none it imports on demand", async (t) => {
  const root = plantedTree(t, 't3d-preload-', {
    'core.js': "import { a } from './a.js'; export const open = () => [a, import('./family.js')];",
    'a.js': 'export const a = 1;',
    'family.js': "import { a } from './a.js'; import { b } from './b.js'; export const f = a + b;",
    'b.js': 'export const b = 2;',
  })
  const options = {
    entryPoints: { core: 'core.js' },
    absWorkingDir: root,
    bundle: true,
    format: 'esm',
    splitting: true,
    chunkNames: 'chunk-[hash]',
    outdir: join(root, 'out'),
    logLevel: 'silent',
    metafile: true,
  } as const
  const { preload, result } = await hostedBuild(options, () => [], {
    host: join(root, 'family.js'),
    member: () => true,
  })
  const { outputs } = result.metafile
  const files = Object.keys(outputs).filter((file) => file.endsWith('.js'))
  const family = files.find((file) => outputs[file]!.entryPoint === 'family.js')!
  const shared = files.filter((file) => file !== family && !outputs[file]!.entryPoint)
  assert.equal(shared.length, 1, 'the module the entry shares with the family: one chunk')
  assert.deepEqual(
    preload,
    ['core.js', basename(shared[0]!)],
    'the family left out; each file by its path under the folder written',
  )
  assert.deepEqual(
    staticClosure(outputs, family),
    [family, shared[0]],
    "a family's own closure: the family and what it imports statically",
  )
  assert.ok(BUNDLE_PRELOAD.startsWith(BUNDLE_ENTRY), 'removed with the bundle (`cleanBundle`)')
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

// Another repository's build imports the build's lists alone, from a checkout of `packages/` and
// `scripts/build/` (`module-files.ts`): their modules import only `node:` modules, types, and one
// another.
test("the build's lists import nothing outside the build's folder", () => {
  for (const file of ['bundle-fold.ts', 'module-files.ts', 'workers.ts']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    const outside = [...source.matchAll(/^import (?!type )[^;]*?from '([^']+)'/gms)]
      .map(([, specifier]) => specifier!)
      .filter((specifier) => !specifier.startsWith('node:') && !/^\.\/[\w-]+\.ts$/.test(specifier))
    assert.deepEqual(outside, [], file)
  }
})
