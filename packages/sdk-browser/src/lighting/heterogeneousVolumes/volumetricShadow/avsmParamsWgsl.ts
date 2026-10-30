// The host's parameters every adaptive volumetric shadow map pass reads (`AvsmParams`).
/** The bytes of the parameters of the conversion passes and of compress and combine (`AvsmParams`). */
export const AVSM_PARAMS_BYTES = 32

/** The words of `AvsmParams`, the host's parameters of every pass that reads or writes a shadow map's lists. */
export const AVSM_PARAMS_STRUCT = `struct AvsmParams{
 resolution:vec2i,
 maxSampleCount:i32,
 compress:i32,
 absoluteError:f32,
 relativeError:f32,
 pad0:f32,
 pad1:f32,
}`
