// The programs of a volume's graph (`programOf`) are held by its compiled graph, which its graph
// keeps, and the compile cache while it is among the last it compiled (`compileOnce`): asked again,
// the same; once an edit gave the volume another graph, the former let go and past the cache's
// bound, its programs go with it, where the scene kept every one by its text till it closed.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { ResolvedHeterogeneousVolume } from '../../../../sdk-core/src/scene/heterogeneousVolume/contracts.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { compiledOf, programOf, type State } from './liveShadingState.ts'

/** A volume whose graph reads a sparse volume times `scale`: a shape of its own each scale. */
function volume(scale: number) {
  const g = material.graph('volume')
  g.output(
    'emissive',
    g.multiply(g.channel(g.sparseVolumeTextureSample(0), 'rgb'), g.constant(scale)),
  )
  return { graph: g } as unknown as ResolvedHeterogeneousVolume
}

test("a volume graph's programs are asked once, and go with the graph an edit let go", async () => {
  const { device } = fakeDevice()
  const held = { scene: { programs: new WeakMap() } } as unknown as State
  const rt = {
    diag: { diagnosticFailure() {} },
    run: { gate: { resourcesChanged() {} } },
  } as unknown as WebgpuPagesRuntime
  const ask = (scale: number) =>
    programOf(held, rt, device, compiledOf(volume(scale))!, 'rgba16float', false)
  const kept = volume(2)
  const program = programOf(held, rt, device, compiledOf(kept)!, 'rgba16float', false)
  assert.equal(programOf(held, rt, device, compiledOf(kept)!, 'rgba16float', false), program)
  const gone = new WeakRef(ask(3))
  // Shapes enough to push the let go graph's compiled program out of the compile cache.
  for (let shape = 0; shape < 300; shape++) compiledOf(volume(10 + shape))
  assert.ok(await collectUntil(() => !gone.deref(), 20, 20), "the let go graph's program goes")
  assert.ok(program.layout, 'the graph still worn keeps its own')
})
