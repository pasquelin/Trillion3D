// The projection's programs of the classic shadows (`shadowVirtualEnable` off): the trace is one filtered read of the dense maps (`pagedShadowClassicShadow`), none of the soft rays', and the
// virtual maps' programs are what they were. The cascades' and the biases' words are the view's (`classicView.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowLayout } from '../pagedShadow/layout.ts'
import {
  pagedShadowLocalsProjectionWgsl,
  pagedShadowSunsProjectionWgsl,
} from '../../../modules/shadows/kit.fixture.ts'

const options = { coverMode: 'suns' as const, fullMapCapacity: 127, sunMapCapacity: 35 }

test('a classic layout traces by the filter, a virtual one by the rays', () => {
  const classic = pagedShadowLayout({ ...options, classic: true })
  assert.equal(classic.classic, true)
  assert.equal(pagedShadowLayout(options).classic, false)
  for (const code of [
    pagedShadowSunsProjectionWgsl(classic),
    pagedShadowLocalsProjectionWgsl(classic, 'rg32uint'),
  ]) {
    assert.ok(code.includes('fn pagedShadowClassicShadow('))
    assert.ok(
      code.includes(
        'result.shadowFactor=pagedShadowClassicShadow(light,P,n,axis,dist,directional);',
      ),
    )
    assert.ok(!code.includes('pagedShadowRayNoise4(pixel.pos'), 'no soft ray is cast')
  }
  const virtual = pagedShadowSunsProjectionWgsl(pagedShadowLayout(options))
  assert.ok(!virtual.includes('pagedShadowClassicShadow'))
  assert.ok(virtual.includes('pagedShadowRayNoise4(pixel.pos'))
})
