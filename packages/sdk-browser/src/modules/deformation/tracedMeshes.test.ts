// #1867, the pass that poses the meshes the rays meet (`tracedMeshes.ts`): each vertex once, then the nodes a depth at a time, the deepest first, in
// the image that casts the rays and before them. Mutants, each red: the depths run from the root's; a node or a vertex left out, or written twice;
// the meshes posed after the pass that culls the placements for the rays, or in another image's encoder; the jobs written again
// while the crowd stands; a buffer made when a body stops; the jobs of the crowd before run.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { rayTracingTreeOf } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { posedNodes, posedVertices } from '../../lighting/rays/sceneTrace/poseSource.ts'
import { cullTracedPlacements } from '../../lighting/rays/sceneTrace/sceneTraceImage.ts'
import { createTracedMeshes, depthsOf, tracedJobs } from './tracedMeshes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { TRACED_JOB_WORDS } from './tracedMeshesWgsl.ts'

const treeOf = (rings: number) => {
  const { positions, indices } = drawnTriangles(geometry.sphere(1, 2 * rings, rings), 'triangles')!
  return rayTracingTreeOf(positions, indices)!
}
const small = { rank: 4, tree: treeOf(3) },
  large = { rank: 7, tree: treeOf(24) }

test('the depths of a tree hold every node once, a node’s children one deeper', () => {
  for (const { tree } of [small, large]) {
    const depths = depthsOf(tree.nodes)
    assert.equal(depths.at(-1), posedNodes(tree))
    const depthOf = (node: number) => depths.findLastIndex((first) => first <= node)
    for (let node = 0; node < posedNodes(tree); node++) {
      const mask = tree.nodes[20 * node + 3] >>> 24
      const children = mask.toString(2).replaceAll('0', '').length
      for (let child = 0; child < children; child++)
        assert.equal(depthOf(tree.nodes[20 * node + 4] + child), depthOf(node) + 1)
    }
  }
  assert.ok(depthsOf(large.tree.nodes).length > depthsOf(small.tree.nodes).length)
})

test('every vertex, then every node after what lies under it, whatever the length of a dispatch', () => {
  for (const most of [3, 65535]) {
    // Laid over another crowd's, longer: none of it is left.
    const room = tracedJobs([large, large, small], most).jobs
    const { jobs, words, ranges } = tracedJobs([small, large], most, room)
    assert.equal(jobs, room)
    assert.equal(words, ranges.reduce((sum, { count }) => sum + count, 0) * TRACED_JOB_WORDS)
    const done = new Map<string, number>()
    ranges.forEach(({ first, count, vertices }, dispatch) => {
      assert.ok(count > 0 && count <= most)
      for (let job = first; job < first + count; job++) {
        const [rank, from, items] = jobs.slice(TRACED_JOB_WORDS * job)
        for (let k = from; k < from + items; k++) {
          const name = `${rank} ${vertices ? 'vertex' : 'node'} ${k}`
          assert.ok(!done.has(name), `${name} twice`)
          done.set(name, dispatch)
        }
      }
    })
    for (const { rank, tree } of [small, large]) {
      const last = maxOf(
        Array.from({ length: posedVertices(tree) }, (_, v) => done.get(`${rank} vertex ${v}`)!),
      )
      for (let node = 0; node < posedNodes(tree); node++) {
        const own = done.get(`${rank} node ${node}`)!
        assert.ok(own > last, 'after the vertices')
        if (tree.nodes[20 * node + 3] >>> 24)
          assert.ok(own > done.get(`${rank} node ${tree.nodes[20 * node + 4]}`)!, 'after its child')
      }
    }
  }
})

test('the meshes are posed on the encoder of the image, after the palettes and before the rays’ placements are chosen', () => {
  const steps: string[] = [],
    encoder = {}
  const step = (name: string) => (on: unknown) => {
    assert.equal(on, encoder)
    steps.push(name)
  }
  const pose = step('meshes')
  const trace = {
    copyPoses(on: unknown, pool: unknown, posing: typeof pose) {
      if (pool) step('palettes')(on)
      posing(on)
    },
    cullPlacements: step('placements'),
  }
  const rt = {
    vis: { concatPos: {}, deformationCompute: { traced: { encode: pose } } },
    run: {},
  }
  cullTracedPlacements(rt as never, encoder as never, trace as never, {} as never)
  assert.deepEqual(steps, ['palettes', 'meshes', 'placements'])
})

test('a crowd whose movers change makes no buffer, the pass running the jobs of those that move; a larger one gives the first ones back', async () => {
  const { device } = fakeDevice()
  const meshes = createTracedMeshes(device)
  const buffer = (usage = GPUBufferUsage.STORAGE) => device.createBuffer({ size: 1 << 16, usage })
  const into = {
    device,
    params: buffer(GPUBufferUsage.UNIFORM),
    geometry: buffer(),
    table: buffer(),
  }
  const gate = { invalidate: () => {} } as never
  meshes.ready(gate)
  await new Promise((done) => setTimeout(done))
  const image = (posed: (typeof small)[]) =>
    meshes.encode(device.createCommandEncoder(), into, posed)
  image([small])
  const { bytes } = meshes
  let made = 0
  const sent: number[] = []
  const make = device.createBuffer.bind(device),
    write = device.queue.writeBuffer.bind(device.queue)
  device.createBuffer = (descriptor) => (made++, make(descriptor))
  device.queue.writeBuffer = (...args: Parameters<GPUQueue['writeBuffer']>) => {
    sent.push((args[2] as Uint32Array)[0])
    write(...args)
  }
  image([small])
  assert.deepEqual([made, sent], [0, []], 'the same crowd')
  image([small, large])
  assert.equal(made, 2, 'its jobs and its dispatches')
  const grown = meshes.bytes
  assert.ok(grown > bytes)
  sent.length = 0
  image([large])
  assert.deepEqual(sent, [large.rank, 0], 'the jobs of the one that still moves')
  image([small, large])
  assert.deepEqual([made, meshes.bytes], [2, grown], 'one stops, one starts: no buffer')
  meshes.dispose()
  assert.equal(meshes.bytes, 0)
})
