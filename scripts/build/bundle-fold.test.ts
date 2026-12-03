import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { build } from 'esbuild'
import {
  CORE_ENTRY,
  FAMILY_MODULES,
  foldDynamicImports,
  foldPlugin,
  linkedToCore,
} from './bundle-fold.ts'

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

/** Writes the modules `files` (path under `root`: source). */
function writeModules(root: string, files: Record<string, string>) {
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), source)
  }
}

/** The specifier of the module `to` from the module `from`, both under one root. */
function specifier(from: string, to: string) {
  const path = relative(dirname(from), to)
  return path.startsWith('.') ? path : `./${path}`
}

test('the core is one chunk whichever families share its modules, and nothing warns', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 't3d-fold-')))
  const [webgpu] = FAMILY_MODULES.webgpu,
    [physics] = FAMILY_MODULES.physics
  // The core holds `a` and `b`, each shared with one family; `c` is the two families' alone.
  const uses = (from: string, names: string[]) =>
    names.map((name) => `import { ${name} } from '${specifier(from, `sdk/${name}.js`)}';`).join('')
  try {
    writeModules(root, {
      // The package declares no effects, as the engine's does.
      'sdk/package.json': '{ "sideEffects": false }',
      [CORE_ENTRY]: `${uses(CORE_ENTRY, ['a', 'b'])}export const open = () => [a(), b(),
import('${specifier(CORE_ENTRY, webgpu)}'), import('${specifier(CORE_ENTRY, physics)}')];`,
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
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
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
