import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { moduleSpecifier, writeTree, plantedTree } from './plantedPackage.fixture.ts'
import { basename, join } from 'node:path'
import { build } from 'esbuild'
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
} from './bundle-fold.ts'
import { hostedBuild } from './build-bundle.ts'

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
  assert.match(
    hoisted,
    /import \* as __hoisted1 from "\/b\.js";\nexport const __trillion3dHoisted = \[__hoisted0, __hoisted1\];\n$/,
  )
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
  // image asks.
  const dynamic = (to: string) => `import('${moduleSpecifier(CORE_ENTRY, to)}')`
  writeTree(root, {
    'sdk/package.json': '{ "sideEffects": false }',
    [CORE_ENTRY]: `export const open = () => [${[webgpu, ao, sky, physics].map(dynamic).join(', ')}];`,
    'sdk/r.js': 'export const r = () => "r";',
    'sdk/s.js': 'export const s = () => "s";',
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
  assert.notEqual(holding('kept')[0], renderer, 'one it may not hold: a chunk of the rows')
  assert.notEqual(holding('t')[0], renderer, 'nor one that imports it')
  assert.notEqual(holding('p')[0], renderer, 'shared with physics: never the renderer’s')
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
