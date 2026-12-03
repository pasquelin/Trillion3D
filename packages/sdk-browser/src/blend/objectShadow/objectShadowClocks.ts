import { timeReadOf } from '../../materials/graph/clocks.ts'
import type { SurfaceProgram } from '../../materials/graph/surfaceProgram.ts'

/**
 * THE CLOCKS THE TRANSLUCENT OBJECT SHADOW'S ATLASES MOVE WITH: those read by the outputs of a blended graph its depth stage reads
 * (`objectShadowWgsl.ts`, `fsObjectShadow`) — its `opacity`, which the stage adds as density and which the alpha test cuts the fragment by,
 * and its `worldPositionOffset`, which its vertex stage moves the vertices by. A clock that only a colour reads (`baseColor`, `emissive`,
 * a layer's tint) moves nothing in them: the stage reads none of those, its density scales are the material's. A blended graph has no
 * `opacityMask`: a graph that holds one is drawn masked, with the opaque surfaces (`surfaceProgram.ts`).
 */
const SHADOW_OUTPUTS: ReadonlySet<string> = new Set(['opacity', 'worldPositionOffset'])

/** The clocks the outputs the translucent object shadow reads (`SHADOW_OUTPUTS`) of `programs` read, 0 for none: worked out as a set of
 *  blend programs is built, over the graphs it is built with (`graphProgramsOf`), and kept with it (`BlendModePipelines.shadowClocks`),
 *  so that an image reads one word — where one moved since the view's last image (`clockMoves`), what its atlases hold has moved. */
export function objectShadowClocks(programs: readonly Pick<SurfaceProgram, 'compiled'>[]) {
  let read = 0
  for (const { compiled } of programs)
    for (const output of compiled.outputs)
      if (SHADOW_OUTPUTS.has(output.name)) read |= timeReadOf(output.uses)
  return read
}
