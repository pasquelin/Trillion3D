// The page's compile hands the compiler its material graphs translated, as the Node adapter does
// (`pagePrepareArguments`, `withBakedGraphs`): the WebAssembly compiler reads the same translation
// as the native one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { pagePrepareArguments } from './pageCompile.ts'

test("the page's compile hands the compiler its material graphs translated", () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  const materials = { 'Materials/M.mtlx': { graph: { graph: g.toJSON() } } }
  const source = { files: new Map<string, Uint8Array>(), main: 'scene.gltf' }
  const args = pagePrepareArguments(source, { resourceBaseUrl: '/assets/', materials })
  const named = args.find((arg) => arg.startsWith('--materials='))
  assert.ok(named?.includes('"drawn"'), named)
})
