// The water's programs are asked (`passSlot.ask`) in the lit variant of the session's own lights' key,
// read pure at the ask (`pickKeyOf`), the one its image draws with (`directLightResources`): the key
// the frame holds shared (`heldDirectLightResources`) is the last image's, any session's, and the
// preparation asks before this session resolved any — a variant asked on it would be compiled for
// nothing, the preparation waiting on it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { createDeferred } from '../../../../../sdk-core/src/runtime/deferred.ts'
import { servedFamily } from '../../../frame/slots/passSlot.fixture.ts'
import {
  directLightResources,
  heldDirectLightResources,
} from '../../../frame/prepare/contractLight.ts'
import {
  cutsIn,
  withoutContactSet,
  type ContractKey,
} from '../../../lighting/deferred/contractCuts.ts'
import { loadWaterCode } from '../kit.fixture.ts'
import { waterSession } from '../waterSession.fixture.ts'

/** The set of cuts a lit program of `key` is picked on (as `blend/litKey.test.ts` reads it). */
const setOf = (key: Partial<ContractKey>, lobed: boolean) => withoutContactSet(cutsIn(key, lobed))

test("the water's programs are asked under the session's own lights' key, whatever key another image left shared", async () => {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = waterSession()
  try {
    await session.backend.prepare()
    await session.draw(2)
    const { rt } = session
    const own = setOf(directLightResources(rt), rt.blendState.lobed)
    // Another session's image resolved the shared key last: its capture's cut the other way.
    const shared = heldDirectLightResources()
    shared.captureless = !shared.captureless
    assert.notEqual(setOf(shared, rt.blendState.lobed), own, 'the shared key is another')
    const programs = rt.vis.blendPipelines!
    const { lit } = programs
    const asked: number[] = []
    programs.lit = (key, lobed, gate) => (asked.push(setOf(key, lobed)), lit(key, lobed, gate))
    const { passSlot } = await loadWaterCode()
    passSlot.ask!(rt, rt.gpu.device!)
    assert.deepEqual(asked, [own], "asked once, on the session's own key")
  } finally {
    await session.close()
    served.restore()
  }
})

test("a view held still stays held when the program of the water's vectors over its tiles lands", async () => {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = waterSession({}, true, undefined, { temporalAntialiasing: true })
  const { device } = session.gpu
  const { gate } = session.rt.run
  const told: number[] = []
  let asked = 0,
    landed = false
  // The compile ends when the test says, once the view is held, whatever the images take.
  const { promise: compiled, resolve: land } = createDeferred<void>()
  const make = device.createComputePipeline.bind(device)
  device.createComputePipelineAsync = async (descriptor) => {
    if (descriptor.compute.entryPoint === 'waterTileVelocity') {
      asked++
      await compiled
      landed = true
    }
    return make(descriptor)
  }
  const tell = gate.resourcesChanged
  gate.resourcesChanged = (cause) => {
    if (landed) told.push(cause)
    tell.call(gate, cause)
  }
  try {
    await session.backend.prepare()
    let drawn = -1
    while (drawn !== session.drawnImages()) {
      drawn = session.drawnImages()
      await session.draw(8)
    }
    assert.equal(asked, 1)
    assert.equal(landed, false, 'the view is held, no image waited for it')
    land()
    await setImmediate()
    assert.ok(landed)
    await session.draw(12)
    assert.deepEqual(told, [], 'its landing is told to no one')
    assert.equal(session.drawnImages(), drawn, 'and draws nothing again')
  } finally {
    await session.close()
    served.restore()
  }
})
