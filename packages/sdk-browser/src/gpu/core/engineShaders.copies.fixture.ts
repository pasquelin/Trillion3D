// The programs of a session that draws copies of models' instances: those whose graphs read what a
// copy carries (`perInstanceRandom`, `perInstanceFadeAmount`), and the culls that judge a copy that
// fades at its whole copy's centre. Every other entry of the inventory is a session's that draws
// none, its texts naming nothing of a copy (`PAGE_INFO_STRUCT_WGSL` a default).
import '../../materials/graph/compilerHeld.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { isProgram, programOf } from '../../materials/graph/surfaceProgram.ts'
import { cameraMasks, shadowMasks } from '../../visibility/shader/maskSets.ts'
import { rasterSource } from '../../visibility/raster/shader.ts'
import { shadeShader } from '../../visibility/shader/shadeWgsl.ts'
import { decodeSource } from '../../visibility/decode/decodeWgsl.ts'
import { sceneMaskProgramsOf } from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import {
  rayTracedProgram,
  pagedShadowRenderCandidatesWgsl,
} from '../../modules/shadows/kit.fixture.ts'
import {
  ptFinishProgram,
  ptTraceProgram,
  shadeHitProgram,
} from '../../modules/pathTracing/kit.fixture.ts'
import { blendShader } from '../../blend/shader.ts'
import { blendFrontShader } from '../../blend/frontStageWgsl.ts'
import { blendObjectShadowShader } from '../../blend/objectShadow/objectShadowWgsl.ts'
import { blendRadianceMarkShader } from '../../blend/radianceMarkWgsl.ts'
import { transmitWgsl } from '../../blend/transmission/transmitWgsl.ts'
import { waterWgsl } from '../../modules/water/stage/engine.ts'
import { dagSelectionShader } from '../../geometry/dag/shader/shader.ts'
import { treeLeavesWgsl } from '../../placement/tree/treeLeavesWgsl.ts'

/** The outputs of masked foliage: its mask its copy's fade. */
function foliageRasters() {
  const foliage = material.graph('surface')
  foliage.output('baseColor', foliage.constant(0, 1, 0))
  foliage.output('opacityMask', foliage.perInstanceFadeAmount())
  const rasters = graphRastersOf([{ graph: foliage }])
  if (!rasters.pixelPrograms.length) throw new Error('the foliage fixture does not compile')
  return rasters
}

/** A surface whose graph reads what a copy carries — its colour by its random number, its roughness
 *  and opacity by its fade —, opaque or transparent. */
function copyGraph(transparent = false) {
  const g = material.graph('surface')
  g.output('baseColor', g.multiply(g.constant(1, 1, 1), g.perInstanceRandom()))
  g.output(transparent ? 'opacity' : 'roughness', g.perInstanceFadeAmount())
  const program = programOf({ graph: g, transparent })
  if (!isProgram(program)) throw new Error('the copy graph fixture does not compile')
  return program
}

/** A thin water whose colour is its copy's random number. */
function copyWater() {
  const g = material.graph('surface')
  g.output('baseColor', g.multiply(g.constant(0.1, 0.3, 0.5), g.perInstanceRandom()))
  g.output('scatteringCoefficients', g.constant(0.01, 0.02, 0.03))
  const program = programOf({ graph: g, transparent: true })
  if (!isProgram(program)) throw new Error('the copy water fixture does not compile')
  return program
}

/** The programs of a session that draws copies, each over graphs that read what a copy carries, and
 *  its culls: the camera's cut, with and without its clip plane, the tree's leaves, the shadow
 *  maps' casters; the translucent stages whose interpolants carry a copy's lane — the module, the
 *  front, the object shadow, the radiance mark, the transmissive and the water stages. */
export function copyShaders(): Record<string, string> {
  const rasters = foliageRasters()
  const rays = sceneMaskProgramsOf(rasters, true)
  const blended = [copyGraph(true)],
    waters = [copyWater()]
  return {
    DECODE_SHADER_COPIES: decodeSource(true),
    RASTER_MASKED_COPIES: rasterSource(cameraMasks(rasters)),
    RASTER_MASKED_SHADOW_COPIES: rasterSource(shadowMasks(rasters)),
    SHADE_GRAPH_COPIES: shadeShader({ graph: copyGraph().compiled }),
    RAY_TRACED_SHADOW_COPY_MASKS: rayTracedProgram(rays),
    PT_TRACE_COPY_MASKS: ptTraceProgram(rays),
    PT_TRACE_COPIES: ptTraceProgram(rays, false, true),
    PT_FINISH_COPY_MASKS: ptFinishProgram(rays),
    PT_SHADE_HITS_COPIES: shadeHitProgram(copyGraph().compiled, false, true),
    PT_SHADE_HITS_COPY_GRAPH: shadeHitProgram(copyGraph().compiled),
    BLEND_GRAPH_COPIES: blendShader({}, { graphs: blended }),
    BLEND_TRANSMIT_COPIES: blendShader(
      {},
      { stage: transmitWgsl({}, false, blended), graphs: blended },
    ),
    FRONT_STAGE_WATER_RIPPLES: blendFrontShader(
      2,
      undefined,
      waters,
      undefined,
      false,
      false,
      true,
    ),
    BLEND_WATER_COPIES: blendShader({}, { water: waterWgsl({}, waters), graphs: waters }),
    BLEND_OBJECT_SHADOW_COPIES: blendObjectShadowShader(undefined, blended),
    BLEND_RADIANCE_MARK_COPIES: blendRadianceMarkShader(undefined, blended),
    FRONT_STAGE_GRAPH_COPIES: blendFrontShader(2, undefined, blended),
    DAG_SELECTION_COPIES: dagSelectionShader(true),
    TREE_LEAVES_COPIES: treeLeavesWgsl(true),
    PAGED_SHADOW_RENDER_CANDIDATES_COPIES: pagedShadowRenderCandidatesWgsl(true),
  }
}
