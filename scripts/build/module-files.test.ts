// What a module publishes in a build: the files it alone asks, declared once (`MODULE_FILES`), each
// named as the build's own lists name it and none declared by two modules; the roots a build names
// from them (`moduleRoots`); and the files of a build only modules reach (`filesOfModules`), each
// with every module that reaches it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { basename } from 'node:path'
import { ENGINE_MODULES } from '../../packages/sdk-core/src/modules/table.ts'
import { FAMILY_MODULES } from './bundle-fold.ts'
import { RESOURCES } from './build-bundle.ts'
import { BUILT_RESOURCES } from './built-resources.ts'
import {
  filesOfModules,
  MODULE_FILES,
  moduleRoots,
  type BuildNames,
  type BuiltFile,
  type FileRoots,
  type ModuleFiles,
} from './module-files.ts'
import { WORKERS } from './workers.ts'

test('every module of the engine has its row, each name one the build lists, none two modules declare', () => {
  assert.deepEqual(Object.keys(MODULE_FILES).sort(), ENGINE_MODULES.map(({ name }) => name).sort())
  const owner = new Map<string, string>()
  for (const [module, row] of Object.entries(MODULE_FILES) as [string, ModuleFiles][]) {
    for (const family of row.families) assert.ok(family in FAMILY_MODULES, `${module}: ${family}`)
    for (const worker of row.workers) assert.ok(WORKERS.includes(worker), `${module}: ${worker}`)
    for (const resource of row.resources)
      assert.ok([...RESOURCES, ...BUILT_RESOURCES].includes(resource), `${module}: ${resource}`)
    for (const name of [...row.families, ...row.workers, ...row.resources]) {
      assert.equal(owner.get(name), undefined, `${name}: declared by ${owner.get(name)} too`)
      owner.set(name, module)
    }
  }
})

test('a build names each module its own families, workers and resources, and every other one always', () => {
  const names: BuildNames = {
    // The renderer's family folded into the core: no chunk of its own.
    family: (family) => (family === 'webgpu' ? [] : [`${family}.js`]),
    worker: (worker) => [basename(worker)],
    resource: (resource) => [`beside/${basename(resource)}`],
  }
  const roots = moduleRoots('entry.js', names)
  assert.deepEqual(roots.modules.physics, [
    'physics.js',
    'physicsWorker.js',
    'beside/joltPhysics.wasm',
    'beside/joltPhysicsThreads.wasm',
  ])
  assert.deepEqual(roots.modules.stats, ['statsPanel.js'])
  assert.deepEqual(roots.modules.sky, [
    'sky.js',
    'beside/cloudPattern.bin',
    'beside/cloudNoise.bin',
  ])
  assert.equal(roots.always[0], 'entry.js', "the page's entry first")
  const always = ['session.js', 'ragdoll.js', 'ragdollStage.js', 'pageWorker.js']
  // The animation's families: the page's makers, which name no world, fetch them.
  always.push('animationGraph.js', 'cinematics.js')
  for (const file of always)
    assert.ok(roots.always.includes(file), `${file}: no module declares it`)
  assert.deepEqual(roots.modules.animation, [], 'the animation declares none')
  for (const owned of ['physics.js', 'statsPanel.js', 'physicsWorker.js', 'webgpu.js'])
    assert.ok(!roots.always.includes(owned), owned)
})

/** An output file importing `statics` statically and `dynamics` dynamically. */
const output = (statics: string[], dynamics: string[] = []): BuiltFile => ({
  imports: [
    ...statics.map((path) => ({ path, kind: 'import-statement' })),
    ...dynamics.map((path) => ({ path, kind: 'dynamic-import' })),
  ],
})

test('a file is listed with every module whose roots alone reach it, sorted, and never when any world reaches it', () => {
  const outputs: Record<string, BuiltFile> = {
    // The entry: a chunk it shares, the families it asks, a dynamic import of no family (a
    // fallback), a module of the platform.
    'entry.js': {
      imports: [
        ...output(['core.js'], ['physics.js', 'panel.js', 'fallback.js']).imports,
        { path: 'node:fs', kind: 'import-statement', external: true },
      ],
    },
    'core.js': output([]),
    'fallback.js': output([]),
    // Each family links the entry; the physics' asks the panel, which counts for the stats alone.
    'physics.js': output(['entry.js', 'core.js', 'physicsAlone.js', 'shared.js'], ['panel.js']),
    'physicsAlone.js': output([]),
    'panel.js': output(['entry.js', 'shared.js']),
    'shared.js': output([]),
    'physics.js.map': output([]),
    'pageWorker.js': output([]),
  }
  const roots: FileRoots = {
    always: ['entry.js', 'pageWorker.js'],
    // The physics' worker and WebAssembly lie beside the bundle, out of the graph; the sky asks
    // nothing here.
    modules: {
      stats: ['panel.js'],
      physics: ['physics.js', 'physicsWorker.js', 'joltPhysics.wasm'],
      sky: [],
    },
  }
  const listed = filesOfModules(outputs, roots)
  assert.deepEqual(Object.entries(listed), [
    ['joltPhysics.wasm', ['physics']],
    ['panel.js', ['stats']],
    ['physics.js', ['physics']],
    ['physicsAlone.js', ['physics']],
    ['physicsWorker.js', ['physics']],
    ['shared.js', ['physics', 'stats']],
  ])
})

test('a root a world asks always is no module’s, even when a module declares it too', () => {
  const outputs = { 'entry.js': output(['chunk.js']), 'chunk.js': output([]) }
  assert.deepEqual(
    filesOfModules(outputs, { always: ['entry.js'], modules: { physics: ['chunk.js'] } }),
    {},
  )
})

test("the compiler's row is its family, its two workers and its WebAssembly, the compiler's alone with the physics on", () => {
  assert.deepEqual(MODULE_FILES.compiler, {
    families: ['browserCompiler'],
    workers: [
      'sdk-browser/src/compiler/compilerHostWorker.js',
      'sdk-browser/src/compiler/compilerThreadWorker.js',
    ],
    resources: ['sdk-browser/src/compiler/trillion3d-compiler.wasm'],
  })
  const names: BuildNames = {
    family: (family) => (family === 'webgpu' ? [] : [`${family}.js`]),
    worker: (worker) => [basename(worker)],
    resource: (resource) => [basename(resource)],
  }
  const roots = moduleRoots('entry.js', names)
  const own = [
    'browserCompiler.js',
    'compilerHostWorker.js',
    'compilerThreadWorker.js',
    'trillion3d-compiler.wasm',
  ]
  assert.deepEqual(roots.modules.compiler, own)
  assert.ok(roots.always.includes('ragdoll.js'), "the ragdolls' family is no module's")
  // The build's graph a ragdoll's fit makes: the entry (the code families) asks the compiler's
  // chunk, the ragdolls' and the physics'; the ragdolls' chunk shares a chunk with the compiler's,
  // and the physics' chunk shares another with it and asks the compiler's family too.
  const outputs: Record<string, BuiltFile> = {
    'entry.js': output([], ['browserCompiler.js', 'ragdoll.js', 'physics.js']),
    'ragdoll.js': output(['entry.js', 'shared.js']),
    'browserCompiler.js': output(['entry.js', 'shared.js', 'withPhysics.js', 'compilerOnly.js']),
    'compilerOnly.js': output([]),
    'shared.js': output([]),
    'withPhysics.js': output([]),
    'physics.js': output(['entry.js', 'withPhysics.js'], ['browserCompiler.js']),
  }
  const listed = filesOfModules(outputs, roots)
  for (const file of [...own, 'compilerOnly.js'])
    assert.deepEqual(listed[file], ['compiler'], `${file}: the compiler's alone, left out with it`)
  assert.equal(listed['shared.js'], undefined, 'what the ragdolls share with it is always asked')
  assert.deepEqual(listed['withPhysics.js'], ['compiler', 'physics'], 'kept while either runs')
})
