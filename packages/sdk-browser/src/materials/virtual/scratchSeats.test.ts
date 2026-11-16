// The working textures of the host textures are counted for every seat on the pages at once
// (`MAX_SCRATCHES` a pass): a seat at rest or leaving lets go of those it asked or had built
// (`forget`), the live ones kept, so another seat's asks find room again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScratches } from './scratchBuilds.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

test("a seat that forgets its working textures lets another seat's asks in, the live ones kept", async () => {
  installGpuGlobals()
  const { device } = fakeDevice(BACKEND)
  const destroyed: number[] = []
  const build = (_: unknown, slot: number) => ({
    bytes: 16,
    destroy: () => void destroyed.push(slot),
    // One level: its mips reduce nothing.
    chain: () => ({ width: 1, height: 1 }),
    settle: () => {},
    reduce: () => {},
    fill: () => {},
  })
  const scratches = createScratches(device, build as never, (phase) => assert.fail(phase))
  // Its pictures fill their tiles as laid out: four host textures of 4 × 4.
  const image = { width: 4, height: 4 }
  const texture = { layout: { width: 4, height: 4 }, source: { kind: 'host', map: { image } } }
  const atlas = { textures: [texture, texture, texture, texture] } as never
  const resting = {},
    other = {}
  scratches.refresh(atlas, 3, 3, () => {})
  scratches.ask(0, 1, atlas, 0, resting)
  scratches.ask(1, 1, atlas, 1, resting)
  await scratches.building
  scratches.ask(2, 1, atlas, 2, other)
  assert.equal(scratches.get(2), undefined, 'the pass is full: the other seat waits')
  assert.equal(scratches.forget(resting), true, 'the resting seat held two')
  assert.deepEqual(destroyed.sort(), [0, 1], 'its built working textures destroyed')
  assert.ok(scratches.get(3), 'the live one kept')
  scratches.ask(2, 1, atlas, 2, other)
  await scratches.building
  assert.ok(scratches.get(2), "the other seat's ask built")
  assert.equal(scratches.forget(resting), false, 'nothing more to let go')
})
