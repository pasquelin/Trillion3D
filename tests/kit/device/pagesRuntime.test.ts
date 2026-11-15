// A world's runtime kept from outside (`keepWorldRuntime`): a keeper hands the family's page raster
// the runtime it is handed, so keepers laid one over another keep the one the engine draws with;
// released, the last first, they put the family back as they found it.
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

// Mutant: a release that leaves the family as it is (`void (family.get = found)` made
// `void found`), red: the outer keeper still keeps, the family never put back.
test('keepers released, the last laid first, put the family back as they found it', () => {
  const family = families.webgpu
  const get = family.get
  const code = { webgpuPagesEngine: () => undefined }
  const laid = (() => code) as unknown as typeof family.get
  family.get = laid
  try {
    const inner = keepWorldRuntime()
    const outer = keepWorldRuntime()
    outer.release()
    const handed = {}
    family.get()!.webgpuPagesEngine({} as never, handed as never)
    assert.equal(inner(), handed, 'the inner keeper still keeps')
    assert.equal(outer(), undefined, 'the outer one, released, keeps nothing')
    inner.release()
    assert.equal(family.get, laid, 'the family as the keepers found it')
  } finally {
    family.get = get
  }
})
