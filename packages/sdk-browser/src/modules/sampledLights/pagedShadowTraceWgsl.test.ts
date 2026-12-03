import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowFragmentTraceWgsl } from '../../lighting/direct/shadowTraceWgsl.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import {
  PAGED_SHADOW_TRACE_BINDING,
  PAGED_SHADOW_TRACE_ENTRY,
  pagedShadowTraceSamplesWgsl,
} from './pagedShadowTraceWgsl.ts'
import { PAGED_SHADOW_UNFILTERED_RAYS } from '../../../../sdk-core/src/contracts/shadowMapOptions.ts'

test('the map trace of the samples casts one ray for a local light and keeps the view’s count for the suns', () => {
  const code = pagedShadowTraceSamplesWgsl()
  assert.ok(code.includes(`fn ${PAGED_SHADOW_TRACE_ENTRY}(`))
  assert.ok(code.includes('fn pagedShadowTraceFactor('))
  assert.ok(code.includes('let rays=select(1u,pagedShadowView.traceRays.x,'))
  assert.ok(!code.includes('let rays=select(pagedShadowView.traceRays.y'))
})

test('the trace of every other caller reads the view’s count of rays, floored at the unfiltered count (a fragment’s own trace is never denoised)', () => {
  const trace = { view: PAGED_SHADOW_TRACE_BINDING.view, noise: PAGED_SHADOW_TRACE_BINDING.noise }
  const code = wgslModule(pagedShadowFragmentTraceWgsl(PAGED_SHADOW_TRACE_BINDING.pool, trace, 3))
  assert.ok(
    code.includes(
      'let viewRays=select(pagedShadowView.traceRays.y,pagedShadowView.traceRays.x,directional);',
    ),
  )
  assert.ok(
    code.includes(
      `let rays=select(viewRays,max(viewRays,${PAGED_SHADOW_UNFILTERED_RAYS}u),viewRays>0u);`,
    ),
  )
})

test('the map trace of several closures offsets its rays along the normal of the closure the pixel is lit as; one closure keeps the text', () => {
  for (const classic of [false, true]) {
    const several = pagedShadowTraceSamplesWgsl(classic, true)
    assert.ok(several.includes('pickedNormalLayer(vec2i(screen))'))
    assert.ok(several.includes('fn closuresHeld('))
    assert.equal(several.split('var blueNoiseMask').length, 2, 'the blue noise is declared once')
    assert.ok(!/pickedClosure|closuresHeld/.test(pagedShadowTraceSamplesWgsl(classic)))
  }
})
