// The world the path tracer's proofs trace (`pathTracingArrival.test.ts`, `pathTracingWanted.test.ts`,
// `pathTracingModule.test.ts`): a floor under a sun on the kit's device, its mesh bringing the
// acceleration structures the tracer casts through, its session opened with `given`.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Light } from '../../../../sdk-core/src/world/light/light.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'
import type { MeasuredWorldOptions } from '../../session/options.ts'

/** The tracer's pass of an image: one an image it traced. */
export const SAMPLE = 'Trillion3D path tracer sample'

/** A world drawing a floor under a sun, its session opened with `given`: the labels of the compute
 *  passes it encoded from `from` on, whether one of them is the tracer's (`traced`), and frames led,
 *  whatever each shows — a view at rest holds its image —, the last one's metrics returned. */
export function floorWorld(t: TestContext, given: Partial<MeasuredWorldOptions> = {}) {
  const world = engineWorld(t, undefined, undefined, { given })
  world.scene.add(
    object.mesh(geometry.box(4, 0.1, 4), material.meshStandard()),
    new Light('directional', { intensity: 3 }),
  )
  const passes = (from = 0) =>
    (world.gpu.computePasses as { label?: string }[]).slice(from).map((pass) => pass.label ?? '')
  const lead = async (count = 1) => {
    let metrics: FrameMetrics | null = null
    for (let frame = 0; frame < count; frame++) {
      assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
      metrics = world.runtime.render() as FrameMetrics | null
      await Promise.all([new Promise((done) => setTimeout(done, 16)), world.runtime.settled()])
    }
    return metrics
  }
  return { world, passes, traced: (from = 0) => passes(from).includes(SAMPLE), lead }
}
