// The water's programs are asked (`passSlot.ask`) in the lit variant of the session's own lights' key,
// read pure at the ask (`pickKeyOf`), the one its image draws with (`directLightResources`): the key
// the frame holds shared (`heldDirectLightResources`) is the last image's, any session's, and the
// preparation asks before this session resolved any — a variant asked on it would be compiled for
// nothing, the preparation waiting on it.
import test from 'node:test'
import assert from 'node:assert/strict'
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
