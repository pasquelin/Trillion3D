// A ragdoll's fit names a world's object, so the compiler module of the world whose scene holds
// its root is its word (`compilerForFit`, the compiler's gate the fit reads): a model under the
// scene of a world whose module runs is fitted as ever; the module switched off while the ragdolls'
// code arrives, `refit` and `fitPart` are refused before the compiler is asked. The compiler stands
// in by its answer (`ragdollFit.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdoll } from '../../api/ragdollFamily.ts'
import { compilerWorld } from '../../compiler/kit.fixture.ts'
import { families } from '../../session/host/families.ts'
import { humanoid } from './ragdollHumanoid.fixture.ts'
import { source, withCompiler } from './ragdollFit.fixture.ts'

test("a fit in a world whose compiler runs is fitted; switched off as the ragdolls' code arrives, refused before the compiler is asked", async (t) => {
  const { scene, modules } = compilerWorld()
  const { model, asset } = humanoid()
  scene.add(model)
  await withCompiler(
    () => asset,
    async (asked) => {
      assert.equal(await ragdoll.refit(model, { source }), asset, 'on by default: fitted')
      // The stand-in's load, counted from here on.
      const compilerLoads = t.mock.method(families.browserCompiler, 'load')
      const code = await families.ragdoll.load()
      // The ragdolls' code arrives once the world's compiler is switched off.
      t.mock.method(families.ragdoll, 'load', async () => {
        modules.set('compiler', false)
        return code
      })
      const refused = { code: 'MODULE_OFF', message: /^A ragdoll's fit asks the compiler module/ }
      await assert.rejects(ragdoll.refit(model, { source }), refused)
      modules.set('compiler', true)
      await assert.rejects(ragdoll.fitPart(model, 'handL', { source }), refused)
      assert.equal(compilerLoads.mock.callCount(), 0, "the compiler's family never asked")
      assert.equal(asked.length, 1, 'the compiler run by the first fit alone')
    },
  )
})
