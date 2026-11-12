import { programsOf } from '../../materials/graph/surfaceProgram.ts'
import { timeReadOf } from '../../materials/graph/clocks.ts'

/**
 * THE CLOCKS THE TRANSLUCENT OBJECT SHADOW'S ATLASES MOVE WITH: those read by the outputs of a blended graph its depth stage reads
 * (`objectShadowWgsl.ts`, `fsObjectShadow`) — its `opacity`, which the stage adds as density and which the alpha test cuts the fragment by,
 * and its `worldPositionOffset`, which its vertex stage moves the vertices by. A clock that only a colour reads (`baseColor`, `emissive`,
 * a layer's tint) moves nothing in them: the stage reads none of those, its density scales are the material's. A blended graph has no
 * `opacityMask`: a graph that holds one is drawn masked, with the opaque surfaces (`surfaceProgram.ts`).
 */
const SHADOW_OUTPUTS: ReadonlySet<string> = new Set(['opacity', 'worldPositionOffset'])

/** The clocks the outputs of the transparent pass's program of id `id` that the shadow reads (`SHADOW_OUTPUTS`) read, 0 for none or no program. */
function shadowClocksOf(id: number) {
  const outputs = programsOf('blend')[id - 1]?.compiled.outputs
  let read = 0
  if (outputs)
    for (const output of outputs)
      if (SHADOW_OUTPUTS.has(output.name)) read |= timeReadOf(output.uses)
  return read
}

/** The clocks the outputs the translucent object shadow reads of the programs among `ids` (`BlendPipelines.graphs`) read, 0 for none:
 *  where one moved since the view's last image (`clockMoves`), what its atlases hold has moved. Nothing is allocated. */
export function objectShadowClocks(ids: readonly number[] | undefined) {
  let read = 0
  if (ids) for (const id of ids) read |= shadowClocksOf(id)
  return read
}
