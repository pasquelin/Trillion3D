import test from 'node:test'
import assert from 'node:assert/strict'
import { missingBeside, unresolvedUrls } from './beside.ts'

const kernels = { path: 'chunk-A.js', text: 'new URL("./kernels.wasm", import.meta.url)' }
const physics = { path: 'session-B.js', text: '"./joltPhysics.wasm"' }
const physicsFiles = ['physicsWorker.js', 'joltPhysics.wasm', 'joltPhysicsThreads.wasm']

test('a chunk at the bundle root finds the kernels module beside it (#568)', () => {
  // The chunks sit beside the entries since #397: the module lands at the root, no folder.
  assert.deepEqual(
    missingBeside([kernels, physics], ['chunk-A.js', 'kernels.wasm', ...physicsFiles]),
    [],
  )
})

test('a module missing beside its chunk, or in another folder, is named', () => {
  assert.deepEqual(missingBeside([kernels, physics], ['chunks/kernels.wasm', ...physicsFiles]), [
    'chunk-A.js does not find kernels.wasm beside it',
  ])
  const nested = { ...kernels, path: 'chunks/chunk-A.js' }
  assert.deepEqual(missingBeside([nested, physics], ['chunks/kernels.wasm', ...physicsFiles]), [])
})

test('a bundle with no chunk that loads a module says so', () => {
  assert.deepEqual(missingBeside([physics], physicsFiles), ['no chunk names kernels.wasm'])
})

// The CDN bundle names each file it fetches by its own URL where the package ships it: every such
// URL, minified or not, is resolved from its chunk's folder and found among the package's files.
test('a URL a chunk names by its own is found where it points, or named', () => {
  const chunk = {
    path: 'trillion3d-chunk-A.js',
    text: 'new URL("./sdk-browser/src/wasm/kernels.wasm",import.meta.url);new URL(\'./gone.bin\', import.meta.url)',
  }
  const nested = {
    path: 'sdk/b.js',
    text: 'new URL("../sdk-browser/src/wasm/kernels.wasm",import.meta.url)',
  }
  assert.deepEqual(unresolvedUrls([chunk, nested], ['sdk-browser/src/wasm/kernels.wasm']), [
    'trillion3d-chunk-A.js names ./gone.bin, which the package does not hold',
  ])
})

// A resource a local setup builds (`BUILT_RESOURCES`) is shipped only where it was built: the
// release builds none, and the engine refuses its absence by name. A chunk naming it is no fault.
test('a URL to a built resource the package does not hold is no fault', () => {
  const chunk = {
    path: 'trillion3d-pageCompile-A.js',
    text: 'new URL("./sdk-browser/src/compiler/trillion3d-compiler.wasm",import.meta.url)',
  }
  assert.deepEqual(unresolvedUrls([chunk], []), [])
})
