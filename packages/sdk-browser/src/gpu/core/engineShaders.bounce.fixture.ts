// The bounced light's programs of the engine's inventory (`engineShaders.fixture.ts`): the probes'
// pool and its marks, the radiance cache's tiles, trace, splat, filter and fixup on the light
// atlas's word format, the irradiance field's maps and gather, and the screen probes' indirect
// words, plain and bent.
import { cacheFilterProgram } from '../../lighting/bounce/cache/cacheFilterWgsl.ts'
import { cacheFixupProgram } from '../../lighting/bounce/cache/cacheFixupWgsl.ts'
import { indirectWordsProgram } from '../../lighting/bounce/screen/indirectWordsWgsl.ts'
import { fieldGatherProgram } from '../../lighting/bounce/irradianceField/gatherWgsl.ts'
import {
  irradianceProgram,
  occlusionProgram,
} from '../../lighting/bounce/irradianceField/mapsWgsl.ts'
import { CACHE_TILES_PROGRAM } from '../../lighting/bounce/cache/cacheTilesWgsl.ts'
import {
  cacheSplatProgramOf,
  cacheTraceProgramOf,
} from '../../lighting/bounce/cache/cacheTraceWgsl.ts'
import { POOL_FINISH_SHADER, POOL_SHADER } from '../../lighting/bounce/pool/poolWgsl.ts'
import { MARK_IMAGE_SHADER, MARK_PROBES_SHADER } from '../../lighting/bounce/pool/poolMarkWgsl.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'

const CACHE_FILTER_PROGRAM = cacheFilterProgram(WORD_LIGHT_FORMAT)
const CACHE_FIXUP_PROGRAM = cacheFixupProgram(WORD_LIGHT_FORMAT)
const CACHE_TRACE_PROGRAM = cacheTraceProgramOf(WORD_LIGHT_FORMAT, false)
const CACHE_TRACE_FILTERED_MIP_PROGRAM = cacheTraceProgramOf(WORD_LIGHT_FORMAT, true)
const CACHE_SPLAT_PROGRAM = cacheSplatProgramOf(WORD_LIGHT_FORMAT)

export const BOUNCE_SHADERS: Record<string, string> = {
  POOL_SHADER,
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
