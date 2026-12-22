/** The kinds of light whose shadow a water receiver traces, in the `w` of its texel beside its shading normal (`fsWaterReceiver`): a kind it
 *  does not trace is read by one sample at its raw point. */
export const WATER_RECEIVER = { tracesSuns: 1, tracesLocals: 2 } as const
