// The proofs' switch of the edge test (`traceFilteredWgsl.ts`, `pagedShadowPcfEdge`): the shipped text of a program with the test
// replaced, never the engine's code. `'taps'` answers every window with the taps (`PAGED_SHADOW_PCF_TAPS`); `'flip'` gives a window
// the test answers the other answer, lit for umbra and umbra for lit, so that the pixels it answered are told.
export type EdgeProof = 'test' | 'taps' | 'flip'

const SIGNATURE =
  'ray:ptr<function,PagedShadowRay>,h:PagedShadowHandle,point:vec3f,slope:vec2f,position:vec2f,size:f32,halfClimb:f32,umbra:bool'
const CALL = 'ray,h,point,slope,position,size,halfClimb,umbra'
const ANSWER = {
  taps: 'PAGED_SHADOW_PCF_TAPS',
  flip: 'select(shipped,PAGED_SHADOW_PCF_LIT+PAGED_SHADOW_PCF_UMBRA-shipped,shipped!=PAGED_SHADOW_PCF_TAPS)',
}

/** The WGSL `source` of a program with the edge test as `mode` says; a program without the test is left as it is. */
export function edgeProofText(source: string, mode: EdgeProof) {
  if (mode === 'test' || !source.includes('fn pagedShadowPcfEdge(')) return source
  const body =
    mode === 'taps'
      ? `return ${ANSWER.taps};`
      : `let shipped=pagedShadowPcfEdgeShipped(${CALL});return ${ANSWER.flip};`
  return `${source.replace('fn pagedShadowPcfEdge(', 'fn pagedShadowPcfEdgeShipped(')}\nfn pagedShadowPcfEdge(${SIGNATURE})->u32{${body}}\n`
}
