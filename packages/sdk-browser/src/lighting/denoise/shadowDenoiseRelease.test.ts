// The shadow denoiser's view state let go retires each texture with the bytes the ledger knows of it
// and its kept surfaces with the bytes they declare (`DenoiseMeta.bytes`, `retireDisposable`):
// every byte given back to the room at once, destroyed once no image may name them. Its size is
// compared by number: an image of the allocated size held keeps the state.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import {
  commitSubmitted,
  destroyRetired,
  dropSubmitted,
  openEncoder,
} from '../../gpu/core/frameRetire.ts'
import { stampRecord } from '../../gpu/core/stampOnSubmit.ts'
import { releaseShadowDenoise, STAGED, stateFor } from './shadowDenoiseFrame.ts'

test("the shadow denoiser's view state is given back whole to the ledger at its release", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 26 })
  const gpu: { allocatedSize: [number, number]; viewKey?: object } = { allocatedSize: [64, 32] }
  const state = stateFor(gpu, device)
  assert.ok(ledger.bytes > 0, 'its textures and kept surfaces made')
  gpu.allocatedSize = [64, 32]
  assert.equal(stateFor(gpu, device), state, 'the same size, another array: kept')
  const held = ledger.bytes
  const room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  releaseShadowDenoise(gpu)
  assert.equal(ledger.room - room, held, 'every byte given back to the room at once')
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes, 0, 'all destroyed once no image may name them')
})

// A staged record emptied (`STAGED.clear`, as its encoder settles) holds none of the histories it
// staged: a light let go since (`dropHistory`) is reachable from no pooled record.
test('a staged record emptied holds none of the histories it staged', () => {
  const record = STAGED.make()
  const held = { pair: [] } as unknown as Parameters<typeof STAGED.apply>[1]['histories'][0]['held']
  const rect = {} as Parameters<typeof STAGED.apply>[1]['histories'][0]['rect']
  record.histories.push({ held, frame: 1, rect }, { held, frame: 1, rect })
  record.count = 2
  STAGED.clear(record)
  assert.equal(record.count, 0)
  for (const entry of record.histories)
    assert.deepEqual([entry.held, entry.rect], [undefined, undefined], 'no history held')
})

// A staged record is emptied as its encoder settles (`stampRecord`): applied where it was submitted,
// dropped where it was not, it holds none of the histories it staged though no later encoder takes
// its slot again — a light trimmed since (`trimShadowDenoise`) is reachable from no pooled record.
test('a staged record holds none of its histories once its encoder settled, applied or dropped', () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const state = stateFor({ allocatedSize: [8, 8], viewKey: {} }, device)
  type Entry = Parameters<typeof STAGED.apply>[1]['histories'][0]
  const history = () => ({ pair: [], turn: 0, last: -1 }) as unknown as Entry['held']
  const submitted = openEncoder(device, () => device.createCommandEncoder()),
    dropped = openEncoder(device, () => device.createCommandEncoder())
  const records = [submitted, dropped].map((encoder) => {
    const record = stampRecord(encoder, state, STAGED)
    record.histories.push({ held: history(), frame: 1, rect: {} as Entry['rect'] })
    record.count = 1
    return record
  })
  const applied = records[0]!.histories[0]!.held as unknown as { turn: number }
  commitSubmitted(submitted)
  dropSubmitted(dropped)
  assert.equal(applied.turn, 1, 'the submitted one applied')
  for (const record of records) {
    assert.equal(record.count, 0)
    for (const entry of record.histories)
      assert.deepEqual([entry.held, entry.rect], [undefined, undefined], 'no history held')
  }
})
