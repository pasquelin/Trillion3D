import { EngineError } from './cache.ts'
import type { ModuleReason } from '../modules/descriptor.ts'

/**
 * Every code an `EngineError` may carry, by family: the words a page may test.
 */
const ENGINE_ERROR_CODES = [
  [
    'CANVAS_NOT_FOUND',
    'CANVAS_DOCUMENT_UNAVAILABLE',
    'CANVAS_WINDOW_UNAVAILABLE',
    'INVALID_CANVAS',
  ],
  ['INVALID_CANVAS_LAYOUT', 'INVALID_VIEWPORT', 'INVALID_PIXEL_RATIO'],
  ['WEBGPU_UNAVAILABLE'],
  ['RESOURCE_HTTP_ERROR', 'RESOURCE_BLOCKED_BY_POLICY', 'INVALID_JSON_RESPONSE'],
  ['INVALID_POINTER', 'CACHE_NOT_READY', 'SCOPE_MISMATCH'],
  ['INVALID_CACHE', 'UNSUPPORTED_FORMAT', 'STALE_CACHE', 'UNSUPPORTED_MODEL_FORMAT'],
  ['INVALID_SCENE_TABLES', 'UNSUPPORTED_SCENE_TABLES', 'PREPARED_SCENE_MISMATCH'],
  ['PAGE_BUDGET', 'PAGE_TASK_FAILED', 'PAGE_STREAM_FAILED'],
  [
    'INVALID_SCENE_LIGHT',
    'DUPLICATE_SCENE_LIGHT',
    'UNKNOWN_SCENE_LIGHT',
    'SCENE_LIGHTS_UNAVAILABLE',
  ],
  ['INVALID_SCENE_ENVIRONMENT'],
  ['INVALID_SCENE_FOG_VOLUME', 'DUPLICATE_SCENE_FOG_VOLUME', 'UNKNOWN_SCENE_FOG_VOLUME'],
  ['INVALID_SCENE_DECAL', 'DUPLICATE_SCENE_DECAL', 'UNKNOWN_SCENE_DECAL'],
  [
    'INVALID_SCENE_DENSITY_VOLUME',
    'DUPLICATE_SCENE_DENSITY_VOLUME',
    'UNKNOWN_SCENE_DENSITY_VOLUME',
  ],
  ['INVALID_SCENE_FOG_SPHERE', 'DUPLICATE_SCENE_FOG_SPHERE', 'UNKNOWN_SCENE_FOG_SPHERE'],
  [
    'INVALID_SCENE_PLANAR_REFLECTION',
    'DUPLICATE_SCENE_PLANAR_REFLECTION',
    'UNKNOWN_SCENE_PLANAR_REFLECTION',
  ],
  ['INVALID_SCENE_CUBE_CAPTURE', 'DUPLICATE_SCENE_CUBE_CAPTURE', 'UNKNOWN_SCENE_CUBE_CAPTURE'],
  ['INVALID_MATERIAL', 'UNKNOWN_MATERIAL', 'MATERIAL_CLASS_CHANGE', 'MATERIAL_TEXTURE_SHARED'],
  ['MATERIAL_CEILING'],
  ['TEXTURE_BUDGET'],
  ['UNKNOWN_IMAGE', 'INVALID_IMAGE'],
  ['INVALID_TRANSFORM', 'NON_FINITE_TRANSFORM', 'SINGULAR_PARENT_TRANSFORM', 'TRANSFORM_CYCLE'],
  [
    'UNKNOWN_SCENE_NODE',
    'UNKNOWN_TRANSFORM_NODE',
    'STALE_SCENE_NODE',
    'INVALID_SCENE_NODE_ID',
    'DUPLICATE_SCENE_NODE_ID',
    'INVALID_SCENE_NODE_VISIBILITY',
  ],
  ['SCENE_ROOT_PARENT', 'SCENE_ROOT_DESTROY', 'SCENE_ROOT_MISMATCH', 'SCENE_COPY_OVERLAP'],
  ['UNSUPPORTED_SCENE_UPDATE', 'BATCHED_WORLD_VIEW'],
  ['RAYCAST_NO_VIEW', 'INVALID_RAYCAST_REACH', 'INVALID_RAYCAST'],
  ['INVALID_TRANSFORM_HANDLES'],
  ['INVALID_INSTANCES'],
  ['MODEL_SURFACE', 'SURFACE_FORMAT', 'INVALID_OVERLAP'],
  ['INVALID_CAPTURE'],
  ['INVALID_TERRAIN', 'TERRAIN_GRAIN', 'INVALID_GRASS'],
  ['VERTICES_NOT_LOADED'],
  ['WEBGPU_LOST'],
  ['HEADLESS_WORLD'],
  ['WORLD_DISPOSED'],
  ['SESSION_OPEN_FAILED'],
  ['FAMILY_LOAD_FAILED'],
  ['MEMORY_REFUSED'],
  ['UNSUPPORTED_SCENE_FORMAT', 'SCENE_NOT_SAVABLE'],
  ['PHYSICS_BUDGET', 'PHYSICS_NESTED', 'PHYSICS_FAILED', 'PHYSICS_DIVERGED'],
  ['PHYSICS_FORMAT', 'PHYSICS_OFF'],
  ['NO_VEHICLE', 'NO_AVATAR', 'INVALID_AVATAR'],
  ['GUIDE_CEILING'],
  [
    'REFERENCE_SHADOWS_REDUCED',
    'REFERENCE_NOT_HELD',
    'REFERENCE_SAMPLE_NOT_DRAWN',
    'REFERENCE_CANVAS_RESIZED',
    'REFERENCE_CAPTURE_BUSY',
    'REFERENCE_TOO_LARGE',
    'REFERENCE_PLANAR_MIRROR',
    'REFERENCE_SETTINGS_CHANGED',
    'INVALID_REFERENCE',
    'CAPTURE_SIZE',
  ],
  ['INVALID_MODULE_OPTION', 'MODULE_MISSING', 'MODULE_OFF'],
  ['INVALID_FIXED_TIME_STEP', 'SEQUENCES_NOT_FIXED'],
  ['INVALID_SEQUENCE'],
  ['PARTICLE_BURST'],
  // Thrown by the engine, with codes of their own.
  ['INVALID_VIEW'],
  [
    'COLLISION_CHANNEL',
    'COLLISION_RESPONSE',
    'COLLISION_PROFILE',
    'COLLISION_ENABLED',
    'OVERLAP_MODE',
  ],
  ['PHYSICS_FILTERS'],
  ['INTERNAL'],
  [
    'CANCELLED',
    'COMPILER_EXECUTABLE_MISSING',
    'COMPILER_EXECUTABLE_NOT_EXECUTABLE',
    'COMPILER_PLATFORM_UNSUPPORTED',
    'COMPILER_EXIT',
    'COMPILER_NO_POINTER',
    'COMPILER_LINE_LIMIT',
    'COMPILER_NOT_READY',
    'COMPILER_MEMORY',
    'INVALID_OPTIONS',
  ],
] as const

/** Every code an `EngineError` may carry: tsc refuses a code the table does not list. */
export type EngineErrorCode = (typeof ENGINE_ERROR_CODES)[number][number]

const documented: ReadonlySet<string> = new Set<string>(ENGINE_ERROR_CODES.flat())

/** Whether `code` is a code of the table. */
const isCode = (code: unknown): code is EngineErrorCode => documented.has(code as string)

/** An object as text, never `[object Object]`: its JSON, or its kind when JSON refuses it. */
function textOf(cause: unknown) {
  if (typeof cause !== 'object' || cause === null) return String(cause)
  try {
    return JSON.stringify(cause) ?? typeof cause
  } catch {
    return `${cause.constructor?.name ?? 'Object'} (cannot be written out)`
  }
}

/**
 * `cause` as a named engine error. An `EngineError` of a documented code as it is — one of
 * another copy of the engine (an `EngineError` by its `name`, and `code`) as this copy's; the
 * browser refusing memory is `MEMORY_REFUSED` where the engine allocates (`allocation.ts`, `madeAt`), never read here from
 * an error's words. Anything else under the documented code it carries in `code`, else in its
 * whole message (the bare `new Error('WEBGPU_LOST')` of the renderers; an engine error's message
 * is prose), else under `fallback`; the error thrown is kept in `details.cause`.
 */
export function engineErrorOf(
  cause: unknown,
  fallback: EngineErrorCode,
  message: string,
): EngineError {
  const { name, code, details, message: said } = Object(cause) as Partial<EngineError>
  const known = isCode(code) ? code : undefined
  const engine =
    cause instanceof EngineError ||
    (/^EngineError\b/.test(String(name)) && typeof code === 'string')
  if (engine && known)
    return cause instanceof EngineError
      ? cause
      : new EngineError(known, String(said), { ...details, cause })
  const words =
    cause instanceof Error
      ? cause.message
      : (known ??
        (typeof said === 'string' ? said : typeof code === 'string' ? code : textOf(cause)))
  const named = known ?? (!engine && isCode(words) ? words : fallback)
  return new EngineError(named, `${message}: ${words}`, { cause })
}

/** How a module that is off is switched on, by `by`, the source whose word holds it off: the
 *  page's word where none stronger decides (`set`, the page's own call), over the quality's and
 *  the scene's; the editor's word holds over the page's, so it is switched on in the editor. */
function switchedOn(by: ModuleReason, set: string) {
  if (by === 'editor')
    return 'the editor hosting the world switched it off for its project: it is switched on in the editor, which no word of the page holds over'
  if (by === 'quality')
    return `the quality preset switches it off: the page's word holds over it (${set})`
  if (by === 'scene') return `the scene switches it off: the page's word holds over it (${set})`
  return `turn it on first (${set})`
}

/**
 * The refusal of `call`, which needs module `module` — its part `part` when one is named — while it
 * is off (`MODULE_OFF`): refused before any of its code is asked, naming the module and how it is
 * switched on by the source that holds it off (`by`, the module's `state(name).by`: a part's
 * refusal names the module's), as the physics' own refusal names its switch (`PHYSICS_OFF`).
 */
export function moduleOff(call: string, module: string, by: ModuleReason, part?: string) {
  const what = part ? `the ${module} module's part ${part}` : `the ${module} module`
  const on = part ? `{ ${part}: true }` : 'true'
  return new EngineError(
    'MODULE_OFF',
    `${call} asks ${what}: ${switchedOn(by, `world.modules.set('${module}', ${on})`)}.`,
    part ? { module, part } : { module },
  )
}

/**
 * The refusal of `call`, which needs module `module` of a world disposed (`MODULE_OFF`): its
 * modules are off for good, so the refusal names no switch, none can turn them on again.
 */
export const moduleOfWorldGone = (call: string, module: string) =>
  new EngineError(
    'MODULE_OFF',
    `${call} asks the ${module} module of a world disposed: its modules are off for good, no word switches them on again.`,
    { module },
  )
