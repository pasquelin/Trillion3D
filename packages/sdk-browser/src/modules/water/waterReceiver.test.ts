// The water's receivers, written beside its depth ahead of the page marking (`fsWaterReceiver`): the normal its shading shades with, after
// the normal map, and the kinds of light its fragment traces (`WATER_RECEIVER`), by the project's switch or the surface's own ask.
import test from 'node:test'
import assert from 'node:assert/strict'
import { waterSession } from './waterSession.fixture.ts'
import { loadWaterCode } from './kit.fixture.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import {
  TRANSLUCENT_SHADOW_FLAG_SHIFT,
  TRANSLUCENT_SHADOW_MARK,
} from '../../materials/surface/surfaceModelWord.ts'
import { WATER_RECEIVER } from '../../lighting/shadows/pagedShadow/waterReceiver.ts'
import type { TranslucentShadow } from '../../lighting/direct/shadowWgsl.ts'
import { waterTraces, waterWgsl } from './waterStageWgsl.ts'

const codeOf = (shadow?: TranslucentShadow) =>
  wgslModule(waterWgsl({}, undefined, undefined, false, undefined, false, shadow))
const TRACED = { quality: 1, localShadows: true },
  SAMPLED = { quality: 0, localShadows: true },
  ASKED = { ...SAMPLED, materials: { directionalTrace: true, localTrace: true } }
const ALL = WATER_RECEIVER.tracesSuns | WATER_RECEIVER.tracesLocals

/** The texel the receivers' pass writes for a fragment of normal `N` whose item carries `marks`. */
function texel(shadow: TranslucentShadow, marks: number, N = [0.6, 0, 0.8]) {
  const run = shaderRun<{ fsWaterReceiver(vertex: object, front: boolean): number[] }>(
    codeOf(shadow),
    ['fsWaterReceiver'],
    {
      blendGrads: () => ({}),
      blendBase: () => [1, 1, 1, 1],
      waterKeeps: () => true,
      blendLayerBegin: () => ({ N }),
    },
  )
  return run.fsWaterReceiver({ ids: [0, (marks << TRANSLUCENT_SHADOW_FLAG_SHIFT) >>> 0] }, true)
}

test('the receiver is the shading normal and every kind of light where the project traces', () => {
  assert.deepEqual(texel(TRACED, 0), [0.6, 0, 0.8, ALL])
})

test('where the project samples, the receiver traces the kinds its own surface asks', () => {
  const { directionalTrace, localTrace } = TRANSLUCENT_SHADOW_MARK
  assert.equal(texel(ASKED, 0)[3], 0)
  assert.equal(texel(ASKED, directionalTrace)[3], WATER_RECEIVER.tracesSuns)
  assert.equal(texel(ASKED, localTrace)[3], WATER_RECEIVER.tracesLocals)
  assert.equal(texel(ASKED, directionalTrace | localTrace)[3], ALL)
})

test('a program whose water traces nothing holds no receiver pass', () => {
  assert.ok(waterTraces(TRACED) && waterTraces(ASKED))
  assert.ok(!waterTraces(SAMPLED) && !waterTraces({ ...TRACED, classic: true }))
  for (const shadow of [undefined, SAMPLED]) assert.doesNotMatch(codeOf(shadow), /fsWaterReceiver/)
})

test('the depth pass ahead of the marking writes the receivers where the water traces, the depth alone where it samples', async () => {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  try {
    for (const quality of [1, 0]) {
      const session = waterSession({ shadowTranslucentQuality: quality })
      try {
        await session.backend.prepare()
        await session.draw(4)
        const { rt, gpu } = session,
          targets = rt.blendState.waterTargets!
        const from = gpu.commands.length
        await session.draw(1)
        const passes = gpu.commands.slice(from),
          depth = 'render Trillion3D water depth'
        const [first, again] = [passes.indexOf(depth), passes.lastIndexOf(depth)]
        assert.ok(first >= 0 && first === again, 'drawn once')
        assert.ok(first < passes.indexOf('compute pagedShadow.projection'), 'ahead of the reads')
        assert.equal(targets.receiversAhead, quality > 0, `quality ${quality}`)
        const pass = gpu.passDescriptors.findLast(
          ({ label }) => label === 'Trillion3D water depth',
        )!
        const colours = [...pass.colorAttachments].map((attachment) => attachment?.view)
        assert.deepEqual(colours, quality > 0 ? [targets.views.normals] : [])
      } finally {
        await session.close()
      }
    }
  } finally {
    served.restore()
  }
})
