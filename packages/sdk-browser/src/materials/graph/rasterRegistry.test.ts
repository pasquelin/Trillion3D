// The programs of one raster output (`rasterRegistry`) are held by the compiled program they read:
// one the compile cache let go and no material wears takes its raster programs with it, where a
// registry made once for the page kept every program a page ever compiled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { rasterRegistry } from './outputProgram.ts'
import type { SurfaceProgram } from './surfaceProgram.ts'

const registry = rasterRegistry('worldPositionOffset', { kinds: ['resolve'], suffix: () => '' })

/** A program of its own whose compiled offset reads nothing. */
const programOfOwn = (id: number) =>
  ({
    kind: 'resolve',
    id,
    graph: {},
    compiled: { outputs: [{ name: 'worldPositionOffset', uses: {} }] },
  }) as unknown as SurfaceProgram

test('a raster program goes with the compiled program it reads, made once while it lives', async () => {
  const made = (() => {
    const program = programOfOwn(9001)
    const raster = registry.ofProgram(program)
    assert.ok(raster)
    assert.equal(registry.ofProgram(program), raster, 'made once')
    assert.equal(registry.ofProgram(program, false), registry.ofProgram(program, false))
    return new WeakRef(raster)
  })()
  assert.ok(await collectUntil(() => !made.deref()), 'let go with its program')
})
