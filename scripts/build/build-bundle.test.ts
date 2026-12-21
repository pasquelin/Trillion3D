import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { moduleSpecifier, writeTree, plantedTree } from './plantedPackage.fixture.ts'
import { basename, dirname, join } from 'node:path'
import { build } from 'esbuild'
import {
  BUNDLE_ENTRY,
  BUNDLE_MODULES,
  BUNDLE_PRELOAD,
  bundleModules,
  bundleOptions,
  entryChunks,
  hostedBuild,
  preloadManifest,
  stripShaderComments,
} from './build-bundle.ts'
import {
  CHUNK_PREFIX,
  CORE_ENTRY,
  FAMILY_MODULES,
  familyChunks,
  foldPlugin,
  type Family,
} from './bundle-fold.ts'
import { staticClosure } from './bundle-hoist.ts'
import { ownUrlsPlugin } from './bundle-rewrite.ts'
import { ENGINE_SHADERS } from '../../packages/sdk-browser/src/gpu/core/engineShaders.fixture.ts'
import { withoutComments } from '../../packages/math/src/wgsl/comments.fixture.ts'

test("a shader's comment lines leave the bundle, every line and all its code in place", () => {
  const source = [
    'const a=`fn f()->f32{',
    ' // the shader compiler never reads this',
    ' return 1.0;',
    '/* a block\n // gone with the block that holds it */',
    '  // kept: ${x} is code',
    ' // kept: \\n may be a line break',
    '// kept: it ends at the backtick`;const b=`',
    '// @license kept',
    '`;',
    '//# sourceMappingURL=a.js.map',
    '',
  ].join('\n')
  assert.equal(
    stripShaderComments(source),
    source
      .replace(' // the shader compiler never reads this', '')
      .replace('/* a block\n // gone with the block that holds it */', '\n'),
  )
})

test("a shader's block comments that fill their lines leave the bundle; one that shares a line with code, nests another or names a licence stays", () => {
  const kept = [
    '/* shares its line */ let a=1.0;',
    '/* nests /* another */ */',
    '/** @license kept */',
    '/*! kept */',
    '/* ${x} is code */',
    '/* ends at the backtick */`;const c=`',
    '/* closes */ let b=2.0; /* and opens again */',
  ]
  const gone = ['/** a doc comment, \\`name\\` quoted,\n *  on two lines */', '  /* one */  ']
  const source = ['const s=`fn f(){', ...kept, ...gone, '}`;', ''].join('\n')
  const stripped = stripShaderComments(source)
  assert.equal(stripped.split('\n').length, source.split('\n').length, 'every line in its place')
  for (const line of kept) assert.ok(stripped.includes(line), line)
  for (const block of gone) assert.ok(!stripped.includes(block), block)
})

/** `text` as the bundle writes it in a template literal, and back. */
const asTemplate = (text: string) =>
  `const s=\`${text.replace(/[\\`]/g, '\\$&').replace(/\$\{/g, '\\${')}\`;\n`
const fromTemplate = (source: string) =>
  source.slice(source.indexOf('`') + 1, source.lastIndexOf('`')).replace(/\\([\\`$])/g, '$1')

/** The code of `text`: its words and signs, comments and spacing aside. */
const codeOf = (text: string) => withoutComments(text).split(/\s+/).filter(Boolean)

test("every shader the engine compiles keeps its code, word for word, once the bundle's comments are stripped", () => {
  let before = 0,
    after = 0
  for (const [name, text] of Object.entries(ENGINE_SHADERS)) {
    const stripped = fromTemplate(stripShaderComments(asTemplate(text)))
    assert.deepEqual(codeOf(stripped), codeOf(text), name)
    before += text.length
    after += stripped.length
  }
  assert.ok(after < before * 0.95, `the comments are stripped: ${before} to ${after} characters`)
})

/** The modules `files` (path under `root`: source) written and bundled as the CDN's are, into
 *  `root` beside them as the build bundles its own `dist/`: the bundle's metafile. */
async function bundled(root: string, files: Record<string, string>) {
  writeTree(root, files)
  const { metafile } = await build({
    ...bundleOptions(root),
    entryPoints: { [BUNDLE_ENTRY.replace(/\.js$/, '')]: join(root, CORE_ENTRY) },
    splitting: true,
    chunkNames: `${CHUNK_PREFIX}[name]-[hash]`,
    logLevel: 'silent',
    metafile: true,
    plugins: [foldPlugin(root)],
  })
  return metafile
}

// A file a module fetches by its own URL is named, in the bundle at the root of `dist/`, by its
// path in the module tree, where the package ships its one copy: the core's chunks and each
// worker, whatever the quotes and the lines of the call.
test("the bundle names each module's own files where the module tree ships them", async (t) => {
  const root = plantedTree(t, 't3d-urls-')
  const worker = 'sdk-browser/src/w/aWorker.js'
  await bundled(root, {
    [CORE_ENTRY]: "export const u = () => new URL('./r.bin', import.meta.url).href;",
    [worker]: 'postMessage(new URL(\n  "../wasm/k.wasm",\n  import.meta.url,\n).href);',
  })
  await build({
    ...bundleOptions(root),
    entryNames: '[name]',
    entryPoints: [join(root, worker)],
    plugins: [ownUrlsPlugin(root)],
  })
  assert.match(
    readFileSync(join(root, BUNDLE_ENTRY), 'utf8'),
    /new URL\("\.\/sdk\/r\.bin",import\.meta\.url\)/,
  )
  assert.match(
    readFileSync(join(root, 'aWorker.js'), 'utf8'),
    /new URL\("\.\/sdk-browser\/src\/wasm\/k\.wasm",import\.meta\.url\)/,
  )
})

// The bundle's source maps carry no copy of the sources: each names its modules by their path
// beside the bundle, where the package ships them, so a debugger reads them there; a copy in every
// map doubled the package's weight.
test('the source maps name the modules the package ships beside them, without a copy', async (t) => {
  const root = plantedTree(t, 't3d-maps-')
  await bundled(root, {
    [CORE_ENTRY]: "import { a } from './a.js'; export const open = () => a();",
    [join(dirname(CORE_ENTRY), 'a.js')]: 'export const a = () => "the module\'s own words";',
  })
  const map = JSON.parse(readFileSync(join(root, `${BUNDLE_ENTRY}.map`), 'utf8')) as {
    sources: string[]
    sourcesContent?: unknown
  }
  assert.equal(map.sourcesContent, undefined)
  assert.ok(map.sources.length >= 2)
  for (const source of map.sources)
    assert.ok(readFileSync(join(root, source), 'utf8'), `${source} beside the bundle`)
})

// The files only modules ask (`BUNDLE_MODULES`), on a bundle built as the CDN's is: the folded core
// and its family chunks, each module's chunks and the chunk two modules share alone listed, the
// renderer's family, the core and what it shares with a family never, and no source map.
test('the bundle lists the chunks, workers and resources only modules ask, each with its modules', async (t) => {
  const root = plantedTree(t, 't3d-modules-')
  const [webgpu] = FAMILY_MODULES.webgpu,
    [physics] = FAMILY_MODULES.physics,
    [panel] = FAMILY_MODULES.statsPanel
  const uses = (from: string, names: string[]) =>
    names
      .map((name) => `import { ${name} } from '${moduleSpecifier(from, `sdk/${name}.js`)}';`)
      .join('')
  // `a` is the core's and the physics'; `c` the physics' and the panel's alone.
  const metafile = await bundled(root, {
    'sdk/package.json': '{ "sideEffects": false }',
    [CORE_ENTRY]: `${uses(CORE_ENTRY, ['a'])}export const open = () => [a(),
import('${moduleSpecifier(CORE_ENTRY, webgpu)}'), import('${moduleSpecifier(CORE_ENTRY, physics)}'),
import('${moduleSpecifier(CORE_ENTRY, panel)}')];`,
    'sdk/a.js': 'export const a = () => "a";',
    'sdk/c.js': 'export const c = () => "c";',
    [webgpu]: `${uses(webgpu, ['a'])}export const draw = () => a();`,
    [physics]: `${uses(physics, ['a', 'c'])}export const step = () => a() + c();`,
    [panel]: `${uses(panel, ['c'])}export const mount = () => c();`,
  })
  const listed = bundleModules(metafile, root)
  const chunks = (name: string) =>
    Object.keys(listed).filter((file) => file.startsWith(`${CHUNK_PREFIX}${name}-`))
  assert.deepEqual(
    chunks('session').map((file) => listed[file]),
    [['physics']],
  )
  assert.deepEqual(
    chunks('panel').map((file) => listed[file]),
    [['stats']],
  )
  assert.deepEqual(
    chunks('chunk').map((file) => listed[file]),
    [['physics', 'stats']],
    'the chunk the physics and the panel share alone lists both',
  )
  // The workers beside the bundle; the resources where the module tree ships them, the one copy.
  for (const file of [
    'physicsWorker.js',
    'sdk-browser/src/physics/joltPhysics.wasm',
    'sdk-browser/src/physics/joltPhysicsThreads.wasm',
  ])
    assert.deepEqual(listed[file], ['physics'], file)
  for (const file of [
    'sdk-browser/src/modules/sky/clouds/cloudPattern.bin',
    'sdk-browser/src/modules/sky/clouds/cloudNoise.bin',
  ])
    assert.deepEqual(listed[file], ['sky'], file)
  const never = (file: string) =>
    file.endsWith('.map') || file.startsWith(BUNDLE_ENTRY) || file.includes('webgpuCode')
  assert.deepEqual(Object.keys(listed).filter(never), [], 'the core, the renderer, no map')
  assert.ok(BUNDLE_MODULES.startsWith(BUNDLE_ENTRY), 'removed with the bundle (`cleanBundle`)')
})

// The chunks of two families whose modules share a base name (`graphCode`) share their name but its
// hash: each family finds its own, by the build's metafile (`entryChunks`) and, with the bundle
// alone (the size gate, the installed package's proof), by the chunks' source maps.
test('two families whose modules share a base name each find their own chunk', async (t) => {
  const [animation] = FAMILY_MODULES.animationGraph,
    [material] = FAMILY_MODULES.materialGraph
  assert.equal(basename(animation), basename(material), 'one base name')
  const root = plantedTree(t, 't3d-graphs-')
  const metafile = await bundled(root, {
    [CORE_ENTRY]: `export const open = () => [import('${moduleSpecifier(CORE_ENTRY, animation)}'),
import('${moduleSpecifier(CORE_ENTRY, material)}')];`,
    [animation]: 'export const graph = () => "the animation graph";',
    [material]: 'export const graph = () => "the material graph";',
  })
  const text = (family: Family, entries?: ReadonlyMap<string, string>) =>
    familyChunks(root, family, entries).map(({ chunk }) =>
      chunk ? readFileSync(join(root, chunk), 'utf8') : 'no chunk',
    )
  for (const entries of [entryChunks(metafile, root), undefined]) {
    const by = entries ? 'metafile' : 'source maps'
    assert.match(text('animationGraph', entries)[0]!, /the animation graph/, by)
    assert.match(text('materialGraph', entries)[0]!, /the material graph/, by)
  }
  // One chunk of that name alone, the other family's module folded into the core: the chunk is
  // its own family's, never the folded one's.
  const [{ chunk: gone }] = familyChunks(root, 'animationGraph')
  for (const file of [gone!, `${gone!}.map`]) rmSync(join(root, file))
  assert.deepEqual(text('animationGraph'), ['no chunk'])
  assert.match(text('materialGraph')[0]!, /the material graph/)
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
  // A host that builds its own entry (the site's) names its list as the bundle names its own.
  assert.equal(
    preloadManifest('site.module.js'),
    'site.module.js.preload.json',
    'one name for the list, built or hosted',
  )
})
