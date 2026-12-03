// A feedback variant built aside replaces the class set in place only once every class of the census
// is compiled in it (`classSetLanded`): a class it lacks — one a drawable came to wear while it
// compiled — is swapped in, the set in place drawing meanwhile, where the replaced set's first frame
// asked it and held every frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { createWebgpuShadePipelines } from '../../visibility/passes/shadePipelines.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { worldVariant } from './contractLight.ts'
import { followFeedback, wantsFeedback } from './feedbackVariant.ts'

test("a feedback variant built aside lacking a class of the census holds no frame: the set in place draws until the class landed in it, a page's read waiting for it, then it is installed", async () => {
  const { rt } = await drawnQuad()
  const { vis } = rt,
    device = rt.gpu.device!
  noteFirstImage(device)
  assert.ok(vis.shadeCensus!.keys.length > 0, 'the quad wears a class')
  // A variant built before the census's classes were known: none of them compiled in it.
  const { shadeClasses } = await createWebgpuShadePipelines(
    device,
    vis.shadeModule!,
    [],
    undefined,
    vis.writesFeedback,
    vis.shadeBindGroupLayout,
    vis.writesEmissiveAo,
    () => vis.rasters,
  )
  const told: number[] = []
  const { gate } = rt.run,
    heard = gate.resourcesChanged.bind(gate)
  gate.resourcesChanged = (cause: number) => {
    told.push(cause)
    heard(cause)
  }
  const inPlace = vis.shadeClasses
  vis.feedbackAside = {
    feedback: wantsFeedback(rt),
    emissiveAo: vis.writesEmissiveAo,
    transmits: !!vis.blendPipelines?.transmission,
    world: {
      exclusion: worldVariant(rt).exclusion,
      objectShadow: !!vis.blendPipelines?.world.objectShadow,
      oit: !!vis.blendPipelines?.world.oit,
    },
    set: { shadeClasses, blendPipelines: undefined },
  }
  followFeedback(rt, device)
  assert.equal(vis.shadeClasses, inPlace, 'the set in place draws on')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for the class it lacks')
  const read = swapsSettled(device)
  assert.ok(read, "a page's read waits for it")
  await read
  assert.ok(told.includes(CAUSE.programLanded), 'its landing draws the view again')
  followFeedback(rt, device)
  assert.equal(vis.shadeClasses, shadeClasses, 'installed once it landed')
})
