// A surface the host rewrites in place (`setMaterial`) reaches its one record in the material table
// at the values refresh, which its clusters and items name: an opaque one's colour writes that
// record alone, no cluster record; a move between opaque and masked writes its clusters' records
// again, once the masked class landed, the scene moved in place at the frame they take it, never
// at the next.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FLAG_MASK,
  MATERIAL_RANK_MASK,
  PAGE_INFO_STRIDE,
  ROW_WORDS,
} from '../../visibility/types.ts'
import { MATERIAL_RECORD, MATERIAL_RECORD_WORDS } from '../../materials/table/materialLayout.ts'
import { BLEND_ITEM_SHIPPED } from '../../blend/itemLayout.fixture.ts'
import { materialRecordsSent } from '../../materials/table/materialRecordsSent.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND, writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { backendOf, quadScene, camera, disposeQuadRun } from '../backend/testScenes.fixture.ts'
import { PAGE_INFO } from '../../visibility/pageInfo.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { gateCompiles } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { landWhenTold } from '../../materials/table/materialTable.fixture.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { failures, world } from '../prepare/sharedPages.fixture.ts'
import { sentFloats } from '../../materials/table/materialTable.fixture.ts'

test('a blended surface rewritten in place reaches its record at the values refresh', async () => {
  installGpuGlobals()
  const fixture = quadScene(),
    { device, writes, textureWrites } = fakeDevice(BACKEND)
  fixture.material.transparent = true
  fixture.material.opacity = 0.5
  const backend = backendOf({
    ...fixture,
    gpuDevice: device,
    // The front stage compiles apart and holds the frames that need it; its record is the blend's.
    reflectionFrontLayer: false,
  } as Parameters<typeof backendOf>[0])
  /** The colour and opacity of the record the item names (its material word, `BlendItem.material`). */
  const rgba = () => {
    const last = writes.filter((w) => w.buffer.label === 'Trillion3D blend item records').at(-1)!
    const rank =
      new Uint32Array(writtenBytes(last).slice().buffer)[BLEND_ITEM_SHIPPED.at.material] &
      MATERIAL_RANK_MASK
    const words = sentFloats(materialRecordsSent(textureWrites)),
      at = rank * MATERIAL_RECORD_WORDS + MATERIAL_RECORD.at.baseColor
    return [...words.subarray(at, at + 3), words[at + 3]]
  }
  try {
    await backend.prepare()
    backend.render(camera())
    assert.deepEqual(rgba(), [1, 0, 0, 0.5])
    fixture.material.baseColor = [0, 0.5, 1]
    fixture.material.opacity = 0.25
    surfaceWritten(fixture.material)
    backend.refreshMaterials?.(true)
    backend.render(camera())
    assert.deepEqual(rgba(), [0, 0.5, 1, 0.25])
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

// A colour is a value of the record alone: the table writes the surface's one record (ten texels),
// and the decoded clusters that name it, which hold none of its values, are written by no host.
test('an opaque colour rewritten in place writes its one record and no cluster', async () => {
  installGpuGlobals()
  const fixture = quadScene(),
    { device, writes, textureWrites } = fakeDevice(BACKEND)
  const backend = backendOf({
    ...fixture,
    gpuDevice: device,
    maxResidentPages: 4,
  })
  const rowWrites = () =>
    writes.filter((w) => w.buffer.label === 'Trillion3D decoded clusters').length
  try {
    await backend.prepare()
    backend.render(camera())
    await backend.flush()
    backend.render(camera())
    const [rows, records] = [rowWrites(), textureWrites.length]
    fixture.material.baseColor = [0.25, 0.5, 0.75]
    surfaceWritten(fixture.material)
    backend.refreshMaterials?.(true)
    backend.render(camera())
    assert.equal(rowWrites(), rows, 'no cluster written')
    const sent = materialRecordsSent(textureWrites.slice(records))
    assert.equal(sent.length, 1, 'one write of the table')
    assert.deepEqual(sent[0].size, [MATERIAL_RECORD_WORDS / 4, 1, 1], 'of one record, one layer')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

// A material moved between opaque and masked inside the session: the visibility passes
// draw both, told apart by the cluster's cutout flag.
test('an opaque surface turned masked cuts every cluster of its material', async () => {
  installGpuGlobals()
  const fixture = quadScene(),
    { device, buffers } = fakeDevice(BACKEND)
  gateCompiles(device, { auto: true })
  const backend = backendOf({
    ...fixture,
    gpuDevice: device,
    maxResidentPages: 4,
  })
  const masked = () => {
    const table = buffers.findLast((buffer) => buffer.label === 'Trillion3D decoded clusters')!
    const ints = new Uint32Array(table.data.buffer, table.data.byteOffset, table.size / 4)
    const rows = Array.from({ length: table.size / PAGE_INFO_STRIDE }, (_, row) => row * ROW_WORDS)
    const drawn = rows.filter((base) => ints[base + PAGE_INFO.at.indexCount] > 0)
    assert.ok(drawn.length, 'the quad has clusters')
    return drawn.every((base) => (ints[base + PAGE_INFO.at.flags] & FLAG_MASK) !== 0)
  }
  try {
    await backend.prepare()
    backend.render(camera())
    assert.equal(masked(), false)
    await pipelinesSettled(device)
    // From here a compile lands when the test says.
    const { land } = gateCompiles(device)
    fixture.material.alphaTest = 0.5
    surfaceWritten(fixture.material)
    backend.refreshMaterials?.(true, { surfaces: [fixture.material], from: 'opaque', to: 'mask' })
    // The masked class compiles off the frame, never asked by it: the images are drawn with the
    // class and the record the clusters wore (`materialHold.ts`).
    for (let image = 0; image < 3; image++) {
      backend.render(camera())
      await turns(1)
    }
    assert.equal(pipelinesSettled(device, true), undefined, 'no frame waits for the class')
    assert.equal(masked(), false, 'drawn as it was while the masked class compiles')
    // A page's read waits for the class (`barrierAnswer`): the image it takes cuts them.
    let read = false
    const flushed = backend.flush().then(() => (read = true))
    await turns(5)
    assert.equal(read, false, 'the read waits for the class')
    await land()
    await flushed
    assert.equal(masked(), true, 'every cluster of the material cuts at its cutoff')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('a cutoff written in place moves the scene again at the frame whose rows take it, its class landed: as a material written', async () => {
  installGpuGlobals()
  const surface = G.basicSurface({ color: 0xffffff })
  const a = await world(fakeDevice(BACKEND), surface)
  // The masked class compiles until the test lands it (`landWhenTold`).
  const told = landWhenTold(a.rt.vis.materialTable)
  const scene = () => a.rt.run.gate.revisions.scene
  // Written as a world's material write reaches the session (`../../session/world/repaint.ts`).
  surface.alphaTest = 0.5
  surfaceWritten(surface)
  a.backend.refreshMaterials?.(true, { surfaces: [surface], from: 'opaque', to: 'mask' })
  await a.draw(2)
  // What a frame moves of the scene while the rows keep the class and the values they wore.
  const before = scene()
  await a.draw(1)
  const still = scene() - before
  const landing = scene()
  told.compiled = true
  await a.draw(1)
  assert.equal(scene() - landing, still + 1, 'the frame that takes the cutoff moves it once more')
  // The hand-over is told once: the frame after moves it no more than a still frame.
  const taken = scene()
  await a.draw(1)
  assert.ok(scene() - taken <= still, `the frame after moved it ${scene() - taken}, ${still} still`)
  assert.equal(failures(a), 0)
  await a.close()
})
