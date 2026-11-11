import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { sceneMaskProgramsOf } from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { isProgram, programOf } from '../../materials/graph/surfaceProgram.ts'
import { cameraMasks, shadowMasks } from '../../visibility/shader/maskSets.ts'
import { diceMasks } from '../../visibility/tessellation/diceMasks.ts'

/** The graph outputs of a session whose surface cuts by a panned, tiled texture's alpha times a wave
 *  of the time, and another by the fade of a copy of a model's instances (masked foliage): what the
 *  rasters' modules hold the functions of (`GraphRasters`). */
function maskGraphRasters() {
  const g = material.graph('surface')
  const uv = g.panner({ speed: [0.05, 0], coordinate: g.texCoord(0, 4, 4) })
  const read = g.textureSample(new Texture(), { uv })
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('opacityMask', g.multiply(g.channel(read, 'a'), g.sine(g.time(), 2)))
  const foliage = material.graph('surface')
  foliage.output('baseColor', foliage.constant(0, 1, 0))
  foliage.output('opacityMask', foliage.perInstanceFadeAmount())
  const rasters = graphRastersOf([{ graph: g }, { graph: foliage }])
  if (rasters.pixelPrograms.length < 2) throw new Error('the mask graph fixture does not compile')
  return rasters
}

/** The programs the rays cut by over those outputs (`sceneMaskProgramsOf`): a copy's fade among
 *  them, which the scene trace's any-hit test reads from the placements' copy words. */
export const maskGraphPrograms = () => sceneMaskProgramsOf(maskGraphRasters())

/** A surface whose graph reads what a copy carries — its colour by its random number, its roughness
 *  by its fade —, as the path tracer's shade of its hits compiles it. */
export function copyGraph() {
  const g = material.graph('surface')
  g.output('baseColor', g.multiply(g.constant(1, 1, 1), g.perInstanceRandom()))
  g.output('roughness', g.perInstanceFadeAmount())
  const program = programOf({ graph: g })
  if (!isProgram(program)) throw new Error('the copy graph fixture does not compile')
  return program.compiled
}

/** The mask sets of each kind of pass over those outputs (`maskSets.ts`, `diceMasks.ts`). */
export function maskGraphSets() {
  const rasters = maskGraphRasters()
  return {
    camera: cameraMasks(rasters),
    shadow: shadowMasks(rasters),
    shadowVertex: shadowMasks(rasters, false),
    dice: diceMasks(rasters),
  }
}
