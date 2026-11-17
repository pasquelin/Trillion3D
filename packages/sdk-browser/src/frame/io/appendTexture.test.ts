// A live session's colour atlas takes a texture after open by the open's own path: a slot
// in its catalogue, its page table regrown by copy, the feedback counting its ranks, its
// tail pinned, every group naming the atlas rebuilt once, and its counters published. The first
// map of a scene that had none opens its lane's pool, its first layer allocated then.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import type { Engine } from '../../session/engine/types.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { camera, quadBackend } from '../backend/testScenes.fixture.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { queueTableGrowth } from '../prepare/growthQueue.ts'
import { appendWebgpuTexture } from './appendTexture.ts'
import { createMaterialTable } from '../../materials/table/materialTable.ts'

/** The images the history ring's members take to all have been bound after a rebuild. */
const RING_IMAGES = 5

type Group = { entries: Array<{ resource?: { buffer?: unknown } }> }

test('a texture appended after open joins the atlas, regrows its table and rebinds once', async () => {
  installGpuGlobals()
  const { device, buffers } = fakeDevice(BACKEND)
  const groups: Group[] = []
  const createBindGroup = device.createBindGroup.bind(device)
  device.createBindGroup = (descriptor) => (
    groups.push(descriptor as unknown as Group),
    createBindGroup(descriptor)
  )
  const diagnostics: EngineDiagnostic[] = []
  const { fixture, backend } = quadBackend(device, {
    onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
  })
  const labelled = (label: string) => buffers.filter((buffer) => buffer.label?.includes(label))
  const host = G.dataTexture(new Uint8Array(512 * 512 * 4), 512, 512)
  const map = host
  try {
    await backend.prepare()
    backend.render(camera())
    const before = backend.metrics()
    assert.equal(typeof before.textureTilesResident, 'number')
    const slot = await (backend as Engine).appendTexture(map, 'color')
    assert.equal(await (backend as Engine).appendTexture(map, 'color'), slot, 'held: the same slot')
    const appended = diagnostics.filter(({ phase }) => phase === 'material-texture-appended')
    assert.equal(appended.length, 1)
    const { catalogue, pageTables, pool } = appended[0].context as {
      catalogue: { count: number; host: number }
      pageTables: { color: { slots: number; bytes: number } }
      pool: { bytes: number }
    }
    assert.deepEqual([catalogue.count, catalogue.host], [slot, 1])
    assert.equal(pageTables.color.slots, slot + 1)
    const pages = labelled('texture pages color')
    assert.equal(pages.length, 2, 'the table regrown by copy into a buffer of its new size')
    assert.equal(pages[1].size, pageTables.color.bytes)
    assert.equal(labelled('texture pages data').length, 2, 'the data ranks moved behind it')
    // The counters and their list, made again at the new count; the one readback ring is kept, each
    // take sizing its buffer (`feedback.ts`).
    const counters = buffers.filter(({ label }) => label === 'Trillion3D texture feedback')
    assert.deepEqual(
      counters.map(({ size }) => size),
      [16, 21 * 4],
      'the feedback counts the 21 new ranks',
    )
    assert.equal(labelled('texture feedback hits').length, 2, 'and lists them')
    assert.equal(labelled('texture feedback readback').length, 2, 'through the one ring')
    groups.length = 0
    backend.render(camera())
    const naming = groups.filter((group) =>
      group.entries.some((entry) => entry.resource?.buffer === pages[1]),
    )
    assert.ok(naming.length > 0, 'the groups naming the atlas are rebuilt on the new table')
    // The temporal histories keep their frames in a ring (the two slots of the last images, the slots
    // kept for good), each member made, with the groups that bind it, the first time an image
    // reaches it: the groups settle on the fifth image after the append, not on the second.
    for (let image = 1; image < RING_IMAGES - 1; image++) backend.render(camera())
    groups.length = 0
    backend.render(camera())
    assert.equal(groups.length, 0, 'once the ring has been through every member')
    const after = backend.metrics()
    // A scene with no map opens with no layer: the map opens its lane, the fill with it.
    assert.deepEqual([before.textureTilesResident, before.texturePoolBytes], [0, 0])
    assert.equal(after.textureTilesResident, 2, 'its tail pinned, and the white fill beside it')
    assert.equal(after.texturePoolBytes, pool.bytes, 'the lane opened: its first layer')
    assert.ok(pool.bytes > 0)
    const failed = diagnostics.filter(({ phase }) => /fail|refused|refusal/.test(phase))
    assert.deepEqual(failed, [])
  } finally {
    await backend.dispose()
    fixture.geometry.dispose()
    fixture.material.dispose()
  }
})

// Appends ran in a chain of their own beside the session's growth queue: one could draw its lane
// while a growth asked before it still moved the tables.
test('an append waits in the growth queue, behind a growth asked before it', async () => {
  const texture = {} as Texture
  const rt = {
    setup: {},
    layout: { growing: undefined },
    // A session's own table: a texture taken again tells it (`MaterialTable.dropsRelease`).
    vis: {
      mapLayer: new Map([[texture, 3]]),
      dataLayer: new Map(),
      materialTable: createMaterialTable(),
    },
  } as unknown as WebgpuPagesRuntime
  const order: string[] = []
  let release = () => {}
  void queueTableGrowth(rt, async () => {
    await new Promise<void>((done) => (release = done))
    order.push('growth')
  })
  const slot = appendWebgpuTexture(rt, texture, 'color').then(
    (held) => (order.push('append'), held),
  )
  await new Promise((settle) => setTimeout(settle))
  assert.deepEqual(order, [], 'the append waits for the growth')
  release()
  assert.equal(await slot, 3, 'the slot it holds')
  assert.deepEqual(order, ['growth', 'append'])
})
