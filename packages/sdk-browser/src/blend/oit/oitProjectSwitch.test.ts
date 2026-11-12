// The project switch of the sorted translucency (`oitSortedPixels`) written while the session runs is applied: the world asks programs of the
// other verdict (`worldVariant`), built again off the frame (`followBlendWorld`) while those in place go on drawing, their landing drawing the view
// again; a barrier waits for them (`blendWorldLanding`). A device that cannot bind the sorted buffers is asked nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { flushWebgpuPages } from '../../frame/render/flush.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { blendWorldLanding } from '../growth.ts'
import { buildBlendPipelines } from '../../frame/prepare/visibilitySteps.ts'
import { gateCompiles } from '../../lighting/deferred/gatedDevice.fixture.ts'

/** The kit's device, binding the ten storage buffers a fragment stage the sorting asks (`grantsOit`). */
const GRANTS = { ...BACKEND, limits: { ...BACKEND.limits, maxStorageBuffersPerShaderStage: 10 } }

test('the project switch written while the session runs builds the programs again with the stage that collects, those in place drawing meanwhile, and draws the view again once they land; turned off, without it', async () => {
  const { rt } = await drawnQuad({}, undefined, GRANTS)
  const opened = rt.vis.blendPipelines
  assert.ok(opened, "the session's blend programs")
  assert.equal(opened.oit, undefined, 'opened without the switch: no stage that collects')
  const causes: number[] = []
  const { gate } = rt.run,
    told = gate.resourcesChanged
  gate.resourcesChanged = (cause: number) => {
    causes.push(cause)
    told(cause)
  }
  Object.assign(rt.context, { oitSortedPixels: true })
  const landing = blendWorldLanding(rt)
  assert.ok(landing, 'built again for the switch')
  assert.equal(rt.vis.blendPipelines, opened, 'off the frame: those in place draw meanwhile')
  await landing
  const sorting = rt.vis.blendPipelines
  assert.ok(sorting?.oit, 'landed: the programs collect')
  assert.equal(sorting.world.oit, true)
  assert.ok(causes.includes(CAUSE.blendPipelines), 'their landing draws the view again')
  assert.equal(blendWorldLanding(rt), undefined, 'in step: nothing built again')
  Object.assign(rt.context, { oitSortedPixels: false })
  await blendWorldLanding(rt)
  assert.notEqual(rt.vis.blendPipelines, sorting)
  assert.equal(rt.vis.blendPipelines?.oit, undefined, 'turned off: built again without it')
})

test('programs built for another cause while the switch waits — a grant, a feedback variant — keep the verdict of those in place, whose layout is bound', async () => {
  const { rt, gpu } = await drawnQuad({}, undefined, GRANTS)
  Object.assign(rt.context, { oitSortedPixels: true })
  const built = await buildBlendPipelines(rt, gpu.device, rt.blendState.blendGpu)
  assert.ok(built, 'built')
  assert.equal(built.blendPipelines.world.oit, false, 'the verdict in place')
  assert.equal(built.blendPipelines.oit, undefined, 'no stage that collects')
})

test('a barrier after the switch is written waits for the programs built for it: held while they compile, ended with them in place', async () => {
  // A device with the async compiles a browser's has, as the session opens: its handle forwards only
  // the creates the device had then (`sessionHandle.ts`) — without them, every compile is made at the
  // call, which no gate holds.
  const { rt, gpu } = await drawnQuad({}, undefined, { ...GRANTS, asyncPipelines: true })
  // The compiles from here on land when the test says: the programs built for the switch are held.
  const { compiled, land } = gateCompiles(gpu.device)
  Object.assign(rt.context, { oitSortedPixels: true })
  let atEnd: unknown = 'not ended'
  const flushed = flushWebgpuPages(rt).then(() => void (atEnd = rt.vis.blendPipelines?.oit))
  for (let turn = 0; turn < 10; turn++) await new Promise((next) => setImmediate(next))
  assert.ok(compiled.async > 0, 'the programs built for the switch are compiled through the gate')
  assert.equal(rt.vis.blendPipelines?.oit, undefined, 'held: the programs in place draw meanwhile')
  assert.equal(atEnd, 'not ended', 'held while the programs compile')
  for (let tries = 0; tries < 20 && atEnd === 'not ended'; tries++) await land()
  await flushed
  assert.ok(atEnd, 'the image it ends on is drawn with them: in place as the barrier ended')
})

test('a device that cannot bind the sorted buffers is asked no programs for the switch, and says so once, by name', async () => {
  const { rt } = await drawnQuad()
  const opened = rt.vis.blendPipelines
  const warnings: string[] = [],
    warn = console.warn
  console.warn = (text: string) => void warnings.push(text)
  try {
    Object.assign(rt.context, { oitSortedPixels: true })
    assert.equal(blendWorldLanding(rt), undefined, 'nothing built: the layers stay blended')
    assert.equal(blendWorldLanding(rt), undefined)
  } finally {
    console.warn = warn
  }
  assert.equal(rt.vis.blendPipelines, opened)
  const said = warnings.filter((text) => text.includes('oitSortedPixels'))
  assert.equal(said.length, 1, `said once: ${warnings}`)
  assert.match(said[0]!, /binds 8\b/, 'the storage buffers the device binds')
})
