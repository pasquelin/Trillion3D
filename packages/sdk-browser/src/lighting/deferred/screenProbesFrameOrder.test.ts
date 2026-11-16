// The screen probes among the frame's passes: the order the frame calls them in, read from its source.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PASS_SLOTS } from '../../frame/slots/table.ts'

test('the frame stages the reflections, runs the screen probes, the radiance cache the screen probes did not update after them, the translucency lighting, the reflections’ trace, the occlusion after that, and the lighting binds their results after all', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const preLight = read('../../frame/render/preLight.ts')
  const order = [
    'stageReflections(rt, reflects(overrides))',
    'placeScreenProbes(rt, encoder)',
    'encodeQueuedBounce(rt, encoder, placed?.marks)',
    'traceScreenProbes(rt, encoder, placed)',
    'flushRadianceCache(rt, encoder)',
    'encodeTranslucencyGi(rt, device, encoder, cam)',
    'traceReflections(rt, encoder, reflections)',
    "encodePoint(rt, 'occlusion', device, encoder, cam)",
  ]
  const at = order.map((call) => preLight.indexOf(call))
  assert.ok(
    at.every((index) => index >= 0),
    `each is called: ${at}`,
  )
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
    'in this order',
  )
  const surfaces = read('../../frame/render/surfaceLighting.ts')
  assert.ok(
    surfaces.indexOf('encodePreLight(rt, device, encoder, cam, direct, overrides)') <
      surfaces.indexOf(
        'lightSurfaces(rt, device, encoder, cam, clear, raw, direct, !slotsReplaceLighting(rt))',
      ),
    'the lighting binds after the passes it reads',
  )
})

// Retaken when the volume and the scattering became one step (`surfaceLighting.ts`, 49172391ca),
// when the volume moved behind a row of the pass slots — the step's point encodes its row first —,
// and when the step, one call of its point, was inlined: the frame encodes its `beforeSky` point.
test('the frame builds the translucency lighting volume once the surfaces are lit, before the subsurface scattering and the blends that read it, and not in the pre-light step', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  // Its point is the frame's alone, not the pre-light step's; that the volume's code builds the
  // volume at that point, before the transparents, its session proves
  // (`modules/translucencyVolume/translucencyVolumeArrival.test.ts`).
  assert.ok(!read('../../frame/render/preLight.ts').includes("'beforeSky'"))
  const frame = read('../../frame/render/surfaceLighting.ts')
  const inFrame = (call: string) =>
    frame.indexOf(call, frame.indexOf('export function encodeSurfaceLighting'))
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
    ['translucencyVolume', 'subsurface'],
    'the volume before the scattering',
  )
})
