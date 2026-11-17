// The projection passes' shader texts, built once for the tests of the suns' and the local lights'
// passes: the layout they are made for, and the lone fragment trace.
import { wgslSource } from '../../../../../../math/src/wgsl/source.fixture.ts'
import { pagedShadowLocalsProjectionWgsl, pagedShadowSunsProjectionWgsl } from './projectionWgsl.ts'
import { pagedShadowFragmentTraceWgsl } from '../../../../lighting/direct/shadowTraceWgsl.ts'
import { PAGED_SHADOW_TRACE_KINDS_BOTH } from '../../../../lighting/shadows/pagedShadow/trace/traceWgsl.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'

export const LAYOUT = pagedShadowLayout({
  coverMode: 'suns',
  fullMapCapacity: 127,
  sunMapCapacity: 35,
})
export const SUNS = pagedShadowSunsProjectionWgsl(LAYOUT)
export const LOCALS = pagedShadowLocalsProjectionWgsl(LAYOUT, 'rg32uint')
export const LONE = wgslSource(
  pagedShadowFragmentTraceWgsl(0, { view: 0, noise: 1 }, PAGED_SHADOW_TRACE_KINDS_BOTH),
)
