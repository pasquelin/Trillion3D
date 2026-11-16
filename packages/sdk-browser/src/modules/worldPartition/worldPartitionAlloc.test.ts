// A page that asks its partition whether the streaming is complete at every frame creates nothing
// while the world partition module runs, its sources named or not — those it names that stream are
// written into a list the partition holds (`streamingOf`), where each poll made one: whether it runs
// is the feed's word its life writes, never the world's modules asked (`refusePartitionOff`) —
// measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { worldPartition } from '../../api/partitionFamily.ts'
import { partitionWorld } from './worldPartitionModule.fixture.ts'

test("a poll of the streaming's completion at every frame creates nothing while the module runs", async (t) => {
  const { parts } = partitionWorld(t)
  const partition = await worldPartition(parts)
  const poll = () => void partition.isStreamingComplete()
  const bytes = grown(poll, [poll]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes a frame`)
})

test("a poll naming its sources at every frame creates nothing", async (t) => {
  const { parts } = partitionWorld(t)
  const partition = await worldPartition(parts)
  const asked = [partition.addSource({ object: new Object3D() })]
  const poll = () => void partition.isStreamingComplete(asked)
  const bytes = grown(poll, [poll]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes a frame`)
})
