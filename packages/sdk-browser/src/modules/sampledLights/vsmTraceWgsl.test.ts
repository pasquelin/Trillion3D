import test from 'node:test'
import assert from 'node:assert/strict'
import { vsmFragmentTraceWgsl } from '../../lighting/direct/shadowTraceWgsl.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { VSM_TRACE_BINDING, VSM_TRACE_ENTRY, vsmTraceSamplesWgsl } from './vsmTraceWgsl.ts'
import { VSM_UNFILTERED_RAYS } from '../../../../sdk-core/src/contracts/shadowMapOptions.ts'

test('the map trace of the samples casts one ray for a local light and keeps the view’s count for the suns', () => {
  const code = vsmTraceSamplesWgsl()
  assert.ok(code.includes(`fn ${VSM_TRACE_ENTRY}(`))
  assert.ok(code.includes('fn vsmTraceFactor('))
  assert.ok(code.includes('let rays=select(1u,vsmView.traceRays.x,'))
  assert.ok(!code.includes('let rays=select(vsmView.traceRays.y'))
})

test('the trace of every other caller reads the view’s count of rays, floored at the unfiltered count (a fragment’s own trace is never denoised)', () => {
  const trace = { view: VSM_TRACE_BINDING.view, noise: VSM_TRACE_BINDING.noise }
  const code = wgslModule(vsmFragmentTraceWgsl(VSM_TRACE_BINDING.pool, trace, 3))
  assert.ok(
    code.includes('let viewRays=select(vsmView.traceRays.y,vsmView.traceRays.x,directional);'),
  )
  assert.ok(
    code.includes(`let rays=select(viewRays,max(viewRays,${VSM_UNFILTERED_RAYS}u),viewRays>0u);`),
  )
})

test('the map trace of several closures offsets its rays along the normal of the closure the pixel is lit as; one closure keeps the text', () => {
  for (const classic of [false, true]) {
    const several = vsmTraceSamplesWgsl(classic, true)
    assert.ok(several.includes('pickedNormalLayer(vec2i(screen))'))
    assert.ok(several.includes('fn closuresHeld('))
    assert.equal(several.split('var blueNoiseMask').length, 2, 'the blue noise is declared once')
    assert.ok(!/pickedClosure|closuresHeld/.test(vsmTraceSamplesWgsl(classic)))
  }
})
