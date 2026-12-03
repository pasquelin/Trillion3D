// The view probes among the frame's passes: the order the frame calls them in, read from its source.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PASS_SLOTS } from '../../frame/slots/table.ts'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
/** `text` with no whitespace and no comma before a closing parenthesis: a call reads the same
 *  whether the formatter keeps it on one line or splits it an argument a line (`const held =
 *  lightSurfaces(`, 22c48a1fb1). */
const flat = (text: string) => text.replace(/\s+/g, '').replace(/,\)/g, ')')

test('the frame stages the reflections, runs the view probes, the probe cache the view probes did not update after them, the translucent bounce, the reflections’ trace, the occlusion after that, and the lighting binds their results after all', () => {
  const preLight = flat(read('../../frame/render/preLight.ts'))
  const order = [
    'stageReflections(rt, reflects(overrides))',
    'placeViewProbes(rt, encoder)',
    'encodeQueuedBounce(rt, encoder, placed?.marks)',
    'traceViewProbes(rt, encoder, placed)',
    'flushProbeCache(rt, encoder)',
    'encodeTranslucentBounce(rt, device, encoder, cam)',
    'traceReflections(rt, encoder, reflections)',
    "encodePoint(rt, 'occlusion', device, encoder, cam)",
  ]
  const at = order.map((call) => preLight.indexOf(flat(call)))
  assert.ok(
    at.every((index) => index >= 0),
    `each is called: ${at}`,
  )
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
    'in this order',
  )
  const surfaces = flat(read('../../frame/render/surfaceLighting.ts'))
  const prepared = surfaces.indexOf(
    flat('encodePreLight(rt, device, encoder, cam, direct, overrides)'),
  )
  const lit = surfaces.indexOf(
    flat('lightSurfaces(rt, device, encoder, cam, clear, raw, direct, !slotsReplaceLighting(rt))'),
  )
  assert.ok(prepared >= 0 && prepared < lit, 'the lighting binds after the passes it reads')
})

// Retaken when the volume and the scattering became one step (`surfaceLighting.ts`, 49172391ca),
// when the volume moved behind a row of the pass slots — the step's point encodes its row first —,
// and when the step, one call of its point, was inlined: the frame encodes its `beforeSky` point.
test('the frame builds the translucent light volume once the surfaces are lit, before the subsurface scattering and the blends that read it, and not in the pre-light step', () => {
  // Its point is the frame's alone, not the pre-light step's; that the volume's code builds the
  // volume at that point, before the transparents, its session proves
  // (`modules/translucentLightVolume/translucentLightVolumeArrival.test.ts`).
  assert.ok(!read('../../frame/render/preLight.ts').includes("'beforeSky'"))
  const frame = read('../../frame/render/surfaceLighting.ts')
  const calls = flat(frame)
  const start = calls.indexOf(flat('export function encodeSurfaceLighting'))
  const inFrame = (call: string) => calls.indexOf(flat(call), start)
  // The frame's steps, split under the function bound (0e3d228b60): the pre-light step in the
  // lighting's preparation, the transparents in the step that draws what stands over the lit image.
  const body = (name: string) => {
    const from = frame.indexOf(`function ${name}(`)
    return frame.slice(from, frame.indexOf('\n}\n', from))
  }
  assert.ok(
    body('prepareLighting').includes('encodePreLight(rt, device, encoder, cam, direct, overrides)'),
  )
  assert.ok(body('drawOverLitAndAbove').includes('drawOverLit('))
  const order = [
    'prepareLighting(rt, device, encoder, cam, overrides)',
    'lightSurfaces(rt, device, encoder, cam, clear, raw, direct, !slotsReplaceLighting(rt))',
    "encodePoint(rt, 'beforeSky', device, encoder, cam)",
    'drawOverLitAndAbove(',
  ].map(inFrame)
  assert.ok(
    order.every((at) => at >= 0),
    `each is called: ${order}`,
  )
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    'in this order',
  )
  // The point builds the volume, then scatters the subsurface light over the lit image: both rows
  // stand at it (`../../frame/slots/table.ts`), the volume's first.
  const rows = PASS_SLOTS.filter(({ points }) => points.includes('beforeSky'))
  assert.deepEqual(
    rows.map(({ family }) => family),
    ['translucentLightVolume', 'subsurface'],
    'the volume before the scattering',
  )
})
