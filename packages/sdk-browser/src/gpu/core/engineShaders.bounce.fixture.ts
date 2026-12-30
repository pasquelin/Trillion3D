// The bounced light's programs of the engine's inventory (`engineShaders.fixture.ts`): the probes'
// pool and its marks, the probe cache's tiles, trace, splat, filter and fixup on the light
// atlas's word format, the diffuse grid's maps and gather, and the view probes' indirect
// words, plain and bent.
import {
  CACHE_TILES_PROGRAM,
  cacheFilterProgram,
  cacheFixupProgram,
  cacheSplatProgramOf,
  cacheTraceProgramOf,
  irradianceProgram,
  occlusionProgram,
  POOL_FINISH_SHADER,
  POOL_ORDERED_SHADER,
  POOL_SHADER,
} from '../../modules/bounce/kit.fixture.ts'
import { indirectWordsProgram } from '../../lighting/bounce/screen/indirectWordsWgsl.ts'
import { fieldGatherProgram } from '../../lighting/bounce/diffuseGrid/gatherWgsl.ts'
import { MARK_IMAGE_SHADER, MARK_PROBES_SHADER } from '../../lighting/bounce/pool/poolMarkWgsl.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'

const CACHE_FILTER_PROGRAM = cacheFilterProgram(WORD_LIGHT_FORMAT)
const CACHE_FIXUP_PROGRAM = cacheFixupProgram(WORD_LIGHT_FORMAT)
const CACHE_TRACE_PROGRAM = cacheTraceProgramOf(WORD_LIGHT_FORMAT, false)
const CACHE_TRACE_FILTERED_MIP_PROGRAM = cacheTraceProgramOf(WORD_LIGHT_FORMAT, true)
const CACHE_SPLAT_PROGRAM = cacheSplatProgramOf(WORD_LIGHT_FORMAT)

export const BOUNCE_SHADERS: Record<string, string> = {
  POOL_SHADER,
  POOL_ORDERED_SHADER,
  POOL_FINISH_SHADER,
  MARK_IMAGE_SHADER,
  MARK_PROBES_SHADER,
  CACHE_TILES_PROGRAM,
  CACHE_TRACE_PROGRAM,
  CACHE_TRACE_FILTERED_MIP_PROGRAM,
  CACHE_SPLAT_PROGRAM,
  CACHE_FILTER_PROGRAM,
  CACHE_FIXUP_PROGRAM,
  FIELD_IRRADIANCE_MAPS: irradianceProgram(8),
  FIELD_OCCLUSION_MAPS: occlusionProgram(16, undefined, false),
  FIELD_OCCLUSION_MAPS_FILTERED_MIP: occlusionProgram(16, undefined, true),
  FIELD_GATHER: fieldGatherProgram(),
  INDIRECT_WORDS: indirectWordsProgram(false),
  INDIRECT_WORDS_BENT: indirectWordsProgram(true),
}
