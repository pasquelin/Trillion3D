// The programs of a scene that holds a mesh that deforms: those that cast rays, which then meet it in its pose (`SceneMaskPrograms.posed`).
import { rayTracedAoProgram } from '../../modules/ambientOcclusion/kit.fixture.ts'
import { cacheTracedProgramOf, traceGiTrianglesProgram } from '../../modules/bounce/kit.fixture.ts'
import { fogTracedProgram } from '../../modules/fog/kit.fixture.ts'
import { ptFinishProgram, ptTraceProgram } from '../../modules/pathTracing/kit.fixture.ts'
import { reflectionTraceShader } from '../../modules/reflections/kit.fixture.ts'
import { rayTracedProgram } from '../../modules/shadows/kit.fixture.ts'
import { skyTraceProgram } from '../../modules/sky/kit.fixture.ts'
import {
  NO_SCENE_MASKS,
  posedProgramsOf,
} from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { SCENE_POSED_PROBE } from '../../lighting/rays/sceneTrace/sceneTraceProbe.fixture.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'

const posed = posedProgramsOf(NO_SCENE_MASKS)
const reflection = (lit: 'none' | 'direct' | 'finish') =>
  reflectionTraceShader(false, true, 'none', WORD_LIGHT_FORMAT, undefined, posed, lit)

export const POSED_SHADERS: Record<string, string> = {
  SCENE_POSED_PROBE,
  REFLECTION_TRACE_POSED: reflection('none'),
  REFLECTION_TRACE_LIT_POSED: reflection('direct'),
  REFLECTION_FINISH_POSED: reflection('finish'),
  RAY_TRACED_SHADOW_POSED: rayTracedProgram(posed),
  RAY_TRACED_AO_POSED: rayTracedAoProgram(posed),
  SKY_TRACE_POSED: skyTraceProgram(posed),
  FOG_TRACED_POSED: fogTracedProgram(posed),
  CACHE_TRACED_POSED: cacheTracedProgramOf(WORD_LIGHT_FORMAT, posed),
  TRANSLUCENT_BOUNCE_TRIANGLES_POSED: traceGiTrianglesProgram(
    'rgba16float',
    WORD_LIGHT_FORMAT,
    posed,
  ),
  PT_TRACE_POSED: ptTraceProgram(posed),
  PT_FINISH_POSED: ptFinishProgram(posed),
}
