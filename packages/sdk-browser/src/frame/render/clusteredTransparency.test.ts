import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import {
  installGpuGlobals,
  layerMotionDraws,
  transparentDraws,
} from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND, writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  backendOf,
  quadScene,
  camera,
  streamingQuadBackend,
} from '../backend/testScenes.fixture.ts'
import { coarseQuadScene } from '../backend/coarseQuads.fixture.ts'
import type { Engine } from '../../session/engine/types.ts'
import { settledImage } from '../backend/settledImage.fixture.ts'
import type { PageMesh } from '../../geometry/pages/pageMesh.ts'

test('clustered transparency submits only visible pages in one two-sided mesh draw', async () => {
  installGpuGlobals()
  const fixture = quadScene(),
    { device, draws, writes } = fakeDevice(BACKEND)
  fixture.material.transparent = true
  G.sided(fixture.material, G.DOUBLE_SIDE)
  fixture.material.twoSidedPasses = true
  fixture.geometry.setAttribute(
    'position',
    G.floatAttribute([-1, -1, 0, 1, -1, 0, 0, 1, 0, 99, -1, 0, 101, -1, 0, 100, 1, 0], 3),
  )
  fixture.geometry.setIndex(G.indices([0, 1, 2, 3, 4, 5]))
  fixture.indices.set('1', new Uint32Array([3, 4, 5]))
  const primitive = fixture.metadata.primitives[0]
  primitive.pass = 'clustered-blend'
  primitive.pages[1].min = [99, -1, 0]
  primitive.pages[1].max = [101, 1, 0]
  const backend = backendOf({
    ...fixture,
    gpuDevice: device,
  }) as Engine
  try {
    await backend.prepare()
    // The pose settled first: a cut adopted between two images moves the resources, and the image
    // after it draws the layers' motion pass besides (`layerMotionPass`); the settled pose's next
    // image is still, its draws the transparent's alone.
    await settledImage(backend)
    draws.length = 0
    backend.render(camera())
    // One visible cluster of one triangle, rasterised by both faces in ONE draw: the vertex stage
    // culls for each (plan.ts, VERTEX CULL), so the back and the face share the pipeline.
    assert.equal(backend.metrics().transparentSubmittedTriangles, 1)
    assert.equal(backend.metrics().transparentDrawCalls, 1)
    assert.equal(backend.metrics().transparentMeshes, 1)
    const blend = transparentDraws(draws).filter((d) => d.indirect)
    assert.equal(blend.length, 1, 'both faces draw in one indirect call')
    assert.equal(blend[0].instanceCount, 2, 'the kept cluster, once per face')
    const uploads = writes.length
    backend.render(camera())
    assert.equal(
      writes.slice(uploads).filter((w) => writtenBytes(w).byteLength === 12).length,
      0,
      'stable cuts do not upload indices again',
    )
  } finally {
    await backend.dispose()
    fixture.geometry.dispose()
    fixture.material.dispose()
  }
})

test('clustered transparency reads the opaque geometry instead of copying it', async () => {
  installGpuGlobals()
  const allocations: number[] = []
  // The paged transparent pass reads the CONCATENATED geometry, the one the opaque pass already
  // reads: that is what lets it share a single bind group for all its items. The same primitive
  // must therefore cost exactly the same, drawn opaque or transparent; a copy owned by transparents
  // would show up here as extra bytes.
  for (const pass of ['exact-clusters', 'clustered-blend']) {
    const fixture = quadScene(),
      { device } = fakeDevice(BACKEND)
    fixture.material.transparent = pass === 'clustered-blend'
    fixture.metadata.primitives[0].pass = pass
    const positions = new Float32Array(3000)
    positions.set(fixture.geometry.getAttribute('position')!.array)
    fixture.geometry.setAttribute('position', new BufferAttribute(positions, 3))
    const backend = backendOf({
      ...fixture,
      gpuDevice: device,
    })
    try {
      await backend.prepare()
      backend.render(camera())
      const bytes = backend.metrics().geometryAllocationBytes
      assert.ok(typeof bytes === 'number')
      allocations.push(bytes)
    } finally {
      await backend.dispose()
      fixture.geometry.dispose()
      fixture.material.dispose()
    }
  }
  assert.ok(
    allocations[1] <= allocations[0] + 1024,
    'page indices may add slots; forward vertices must not be copied a second time',
  )
})
test('clustered transparency switches LOD with resident coverage and retains both faces', async () => {
  installGpuGlobals()
  const fixture = coarseQuadScene(),
    { device, draws } = fakeDevice(BACKEND)
  fixture.material.transparent = true
  G.sided(fixture.material, G.DOUBLE_SIDE)
  fixture.material.twoSidedPasses = true
  fixture.metadata.primitives[0].pass = 'clustered-blend'
  fixture.metadata.primitives[0].pages[2].count = 3
  fixture.metadata.primitives[0].pages[2].bytes = 12
  fixture.indices.set('2', new Uint32Array([0, 1, 2]))
  const backend = streamingQuadBackend(fixture, device) as Engine
  /** One pose under the GPU cut, the engine's one cut (#1483): its readback lands one image later,
   *  so the image is drawn, flushed — that readback adopted —, then drawn again and counted. */
  const image = async () => {
    backend.render(camera())
    await backend.flush()
    backend.render(camera())
  }
  try {
    await backend.prepare()
    await image()
    assert.equal(
      backend.metrics().transparentSubmittedTriangles,
      1,
      'coarse coverage drawn while detail is missing',
    )
    backend.acceptPage('0', fixture.indices.get('0')!)
    backend.syncResident()
    await image()
    assert.equal(
      backend.metrics().transparentSubmittedTriangles,
      1,
      'partial detail cannot replace coverage',
    )
    backend.acceptPage('1', fixture.indices.get('1')!)
    backend.syncResident()
    // The detail enters the residency the image after its bytes, the cut on it read back the
    // image after that: drawn and drained until the pose settles.
    await settledImage(backend)
    assert.equal(backend.metrics().transparentSubmittedTriangles, 2)
    // The settled pose drawn once more, its draws counted: the colour's, and the layers' motion pass's
    // where the image moves — the runs once more, through its own vertex stage —, the count both.
    draws.length = 0
    backend.render(camera())
    const colour = transparentDraws(draws).filter((draw) => draw.indirect),
      motion = layerMotionDraws(draws)
    assert.equal(
      colour.length,
      1,
      'one indirect draw for both faces, however many clusters the compaction kept',
    )
    assert.ok(motion.length <= 1, 'the motion pass, where it draws, one draw for both faces too')
    assert.equal(backend.metrics().transparentDrawCalls, colour.length + motion.length)
  } finally {
    await backend.dispose()
    fixture.geometry.dispose()
    fixture.material.dispose()
  }
})

/** A transparent's material belongs to the host, which shares it with the mesh and can switch it
 *  to double-sided between two images. The item then posts TWO plan entries instead of one, and
 *  its expanded list must hold instances of both — otherwise the kernel silently drops out-of-bounds
 *  writes, and the transparent geometry vanishes without an error. */
test('a transparent switched to double-sided still expands all its instances', async () => {
  installGpuGlobals()
  const fixture = quadScene(),
    { device, draws, buffers } = fakeDevice(BACKEND)
  fixture.material.transparent = true
  // Single-sided at prepare: one plan entry, and half the room.
  G.sided(fixture.material, G.FRONT_SIDE)
  fixture.metadata.primitives[0].pass = 'clustered-blend'
  const mesh = fixture.source.children[0] as PageMesh
  const backend = backendOf({
    ...fixture,
    gpuDevice: device,
  }) as Engine
  try {
    await backend.prepare()
    backend.render(camera())
    await backend.flush()
    G.sided(fixture.material, G.DOUBLE_SIDE)
    fixture.material.twoSidedPasses = true
    // Journaled, the frame finds a surface that asks more room than the statics hold and mounts them
    // again before the plan: that is where the item gains its second entry. A move all the same.
    mesh.position.x = 0.1
    mesh.updateMatrixWorld(true)
    draws.length = 0
    backend.render(camera())
    const blend = transparentDraws(draws).filter((draw) => draw.indirect)
    assert.equal(blend.length, 1, 'both faces are encoded, in one draw')
    const instances = blend.reduce((total, draw) => total + (draw.instanceCount ?? 0), 0)
    assert.ok(instances > 0, 'both faces expand instances')
    // The mesh moved: the layers' motion pass draws both faces once more, in one draw of its own.
    const motion = layerMotionDraws(draws)
    assert.deepEqual(
      motion.map((draw) => draw.instanceCount),
      [blend[0].instanceCount],
      "the motion pass's one draw, the colour's instances",
    )
    const etale = buffers.findLast(
      (buffer) => buffer.label === 'Trillion3D blend expanded instances',
    )
    assert.ok(
      etale && etale.data.length >= instances * 8,
      `the expanded list holds ${instances} instances`,
    )
  } finally {
    await backend.dispose()
    fixture.geometry.dispose()
    fixture.material.dispose()
  }
})
