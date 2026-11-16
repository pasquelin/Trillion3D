// A row's code that asks programs of its own (`PassSlotCode.ask`) and arrives after the preparation's
// last ask (`finishPreparation`): the preparation asks them once more at its end and waits for them,
// so the first image finds them made. The occlusion's family served by the test with a stand-in code
// whose one program lands a few milliseconds after it is asked; the preparation's asks seen through
// the occlusion's row, which each of them reads while its code is absent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { track } from '../../lighting/deferred/compileLedger.ts'
import { AMBIENT_OCCLUSION_SLOT } from '../../modules/ambientOcclusion/engine.ts'
import { litSession, servedFamily, turn } from './passSlot.fixture.ts'
import type { PassSlotCode } from './passSlot.ts'

test("a row's code arriving after the preparation's last ask has its programs asked and landed before the preparation ends", async (t) => {
  const program = { asked: 0, landed: false }
  const code: PassSlotCode = {
    ask(_rt, device) {
      if (program.asked++) return
      const landing = new Promise<void>((land) => setTimeout(land, 5))
      track(
        device,
        landing.then(() => void (program.landed = true)),
        true,
        'a row program',
      )
    },
  }
  const asks = t.mock.method(AMBIENT_OCCLUSION_SLOT, 'wanted')
  const served = servedFamily('ambientOcclusion', async () => ({ passSlot: code }))
  const session = litSession()
  try {
    let prepared = false
    const preparing = session.backend.prepare().then(() => void (prepared = true))
    // The preparation past its last ask: held on the code alone, and asking no more for a while.
    const onCodeAlone = () => session.waitedFor().join() === 'ambientOcclusion code'
    let seen = -1
    for (let waited = 0, still = 0; waited < 5000 && still < 200; waited++) {
      await turn()
      const count = asks.mock.callCount()
      still = onCodeAlone() && count === seen ? still + 1 : 0
      seen = count
    }
    assert.ok(onCodeAlone(), 'the preparation waits for the code alone')
    assert.deepEqual([prepared, program.asked], [false, 0], 'nothing asked of a code absent')
    served.open()
    await preparing
    assert.ok(program.asked > 0, 'its programs asked at the preparation')
    assert.equal(program.landed, true, 'and landed before it ended')
  } finally {
    session.close()
    served.restore()
  }
})

// A row's code that arrived before the preparation asks at each of its entries' asks, and not once
// more at its end (`slotsAsking`): nothing arrived during the wait, so the preparation waits for
// nothing more. Each entry's ask reads the scene's volume count once before the rows ask
// (`noticeVolumesUnseen`): an ask made outside an entry's reads the count of the entry before it.
test("a row's code that arrived before the preparation asks once at each entry, never again at its end", async () => {
  const volumes = {
    reads: 0,
    values: [],
    get count() {
      volumes.reads++
      return 0
    },
  }
  const asks: number[] = []
  const code: PassSlotCode = { ask: () => void asks.push(volumes.reads) }
  const served = servedFamily('ambientOcclusion', async () => ({ passSlot: code }))
  served.open()
  await served.demand.load()
  const session = litSession({ sceneVolumes: volumes as never })
  try {
    await session.backend.prepare()
    assert.ok(asks.length > 0, 'its programs asked at the preparation')
    assert.equal(new Set(asks).size, asks.length, `one ask an entry, none after: ${asks.join()}`)
  } finally {
    session.close()
    served.restore()
  }
})
