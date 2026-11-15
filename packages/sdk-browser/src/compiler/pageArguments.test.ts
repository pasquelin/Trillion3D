// The page's compile hands the compiler its material graphs translated, as the Node adapter does
// (`pagePrepareArguments`, `withBakedGraphs`): the WebAssembly compiler reads the same translation
// as the native one. A memory budget the page cannot size the job's memory from is the job's
// refusal, before any module is fetched.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { pagePrepareArguments, prepareInPage } from './pageCompile.ts'

test("the page's compile hands the compiler its material graphs translated", () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  const materials = { 'Materials/M.mtlx': { graph: { graph: g.toJSON() } } }
  const source = { files: new Map<string, Uint8Array>(), main: 'scene.gltf' }
  const args = pagePrepareArguments(source, { resourceBaseUrl: '/assets/', materials })
  const named = args.find((arg) => arg.startsWith('--materials='))
  assert.ok(named?.includes('"drawn"'), named)
})

test("a ramBudgetMb that is no positive number is the job's refusal, before any module is fetched", async (t) => {
  Object.defineProperty(globalThis, 'crossOriginIsolated', { value: true, configurable: true })
  t.after(() => delete (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated)
  const fetched = t.mock.method(globalThis, 'fetch')
  const source = { files: new Map([['scene.gltf', new Uint8Array()]]), main: 'scene.gltf' }
  for (const ramBudgetMb of [Number.NaN, 0, -1, Infinity])
    await assert.rejects(prepareInPage(source, { resourceBaseUrl: '/assets/', ramBudgetMb }), {
      code: 'INVALID_OPTIONS',
      message: `ramBudgetMb must be a positive number, not ${ramBudgetMb}`,
    })
  assert.equal(fetched.mock.callCount(), 0, 'no module fetched')
})
