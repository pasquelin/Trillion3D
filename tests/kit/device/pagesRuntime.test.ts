// A world's runtime kept from outside (`keepWorldRuntime`): a keeper hands the family's page raster
// the runtime it is handed, so keepers laid one over another keep the one the engine draws with.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { families } from '../../../packages/sdk-browser/src/session/host/families.ts'
import { keepWorldRuntime } from './pagesRuntime.ts'

test('keepers laid one over another keep the runtime the outer one is handed, the engine’s', () => {
  const family = families.webgpu
  const get = family.get
  const drawnWith: unknown[] = []
  const code = {
    webgpuPagesEngine: (_context: never, runtime: unknown) => void drawnWith.push(runtime),
  }
  family.get = (() => code) as unknown as typeof family.get
  try {
    const inner = keepWorldRuntime()
    const outer = keepWorldRuntime()
    const handed = {}
    family.get()!.webgpuPagesEngine({} as never, handed as never)
    assert.equal(drawnWith[0], handed)
    assert.equal(inner(), handed)
    assert.equal(outer(), handed)
  } finally {
    family.get = get
  }
})
