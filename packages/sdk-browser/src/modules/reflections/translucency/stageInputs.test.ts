// The see-through surfaces drawn by rays read the lights and the fog of their own image, never the
// opaque trace's record (`ReflectionTrace.inputs`), which only an image that traces the reflections
// binds: with the reflections off, or the module turned on while the trace's kernels compile, the
// see-through surfaces are traced all the same; with the traced translucency off, none of its passes is
// encoded. The lit quad's session drawn, then its traced
// translucency encoded over a scene trace standing in for the lighting's (the quad holds no
// acceleration structure), until its kernels landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession, turn } from '../../../frame/slots/passSlot.fixture.ts'
import { TRACE_TRACED_FOG } from '../../../lighting/rays/sceneTrace/tracedBindings.ts'
import { rayFogReadOf } from '../../../lighting/rays/view/rayFog.ts'
import { frontStamp } from '../../../lighting/reflections/frontLayer.ts'
import { untag } from '../../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { encodeTracedTranslucency } from './stage.ts'
import { GRANTS, sceneRays } from './stage.fixture.ts'

type Session = ReturnType<typeof litSession>

/** The traced translucency of `session`'s last image encoded until its kernels landed, over the
 *  stand-in scene trace: whether it drew, and what its trace's group 0 bound at the lights and the
 *  fog. */
async function traced({ rt, gpu }: Session) {
  const kept = rt.surfaceAtlas
  const reflection = rt.gpu.reflection!
  reflection.front.drawn = frontStamp(rt.run.frame)
  Object.assign(rt, { surfaceAtlas: { lighting: { rays: sceneRays(rt.run.frame) } } })
  let drew = false
  try {
    for (let at = 0; at < 50 && !drew; at++) {
      drew = encodeTracedTranslucency(rt, rt.gpu.device!, rt.gpu.device!.createCommandEncoder())
      await turn()
    }
  } finally {
    Object.assign(rt, { surfaceAtlas: kept })
  }
  // The device records the label it received: the session's handle tagged it (`untag`).
  const group = gpu.bindGroups
    .filter(({ label }) => untag(label) === 'Trillion3D traced translucency trace')
    .at(-1)
  const entries = Array.from(group?.entries ?? [])
  const bound = (binding: number) => entries.find((entry) => entry.binding === binding)?.resource
  return {
    drew,
    lights: (bound(TRACE_TRACED_FOG.lights) as GPUBufferBinding | undefined)?.buffer,
    cubemap: bound(TRACE_TRACED_FOG.cubemap),
  }
}

/** Asserts the see-through surfaces of `session` drawn by rays, over the lights and the fog of
 *  its image, the opaque trace having bound none. */
async function assertOwnInputs(session: Session) {
  const { rt } = session
  assert.equal(rt.gpu.reflection!.traced.inputs.fog, undefined, 'no reflection traced')
  const { drew, lights, cubemap } = await traced(session)
  assert.equal(drew, true, 'the see-through surfaces drawn by rays')
  assert.equal(lights, rt.lights.buffer, "the image's lights")
  assert.equal(cubemap, rayFogReadOf(rt.gpu, rt.gpu.deferred!.placeholders).cubemap, 'its fog')
}

test('the reflections off, the see-through surfaces traced: they read their own lights and fog', async (t) => {
  const context = { reflectionQuality: 'off', rayTracedTranslucency: 'on' }
  const session = litSession(context as never, undefined, GRANTS)
  t.after(() => session.close())
  await session.backend.prepare()
  await draw(session.backend, 2)
  await assertOwnInputs(session)
})

test("the module turned on while the trace's kernels compile: the see-through surfaces read their own lights and fog", async (t) => {
  const gate = { drawn: false }
  const context = { rayTracedTranslucency: 'on', reflectionsGate: gate }
  const session = litSession(context as never, undefined, GRANTS)
  t.after(() => session.close())
  await session.backend.prepare()
  await draw(session.backend, 2)
  gate.drawn = true
  assert.equal(session.rt.vis.reflectionPipelines, undefined, "the trace's kernels not made")
  await assertOwnInputs(session)
})

test('the traced translucency off: none of its passes is encoded, the raster draws the see-through surfaces', async (t) => {
  const context = { rayTracedTranslucency: 'off' }
  const session = litSession(context as never, undefined, GRANTS)
  t.after(() => session.close())
  await session.backend.prepare()
  await draw(session.backend, 2)
  const { drew } = await traced(session)
  assert.equal(drew, false, 'not drawn by rays')
  assert.equal(session.passes('Trillion3D traced translucency'), 0, 'none of its passes')
})
