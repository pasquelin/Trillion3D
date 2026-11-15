import { EngineError } from './cache.ts'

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
  ['RESOURCE_HTTP_ERROR', 'INVALID_JSON_RESPONSE'],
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
    'INVALID_SCENE_HETEROGENEOUS_VOLUME',
    'DUPLICATE_SCENE_HETEROGENEOUS_VOLUME',
    'UNKNOWN_SCENE_HETEROGENEOUS_VOLUME',
  ],
  [
    'INVALID_SCENE_LOCAL_FOG_VOLUME',
    'DUPLICATE_SCENE_LOCAL_FOG_VOLUME',
    'UNKNOWN_SCENE_LOCAL_FOG_VOLUME',
  ],
  [
    'INVALID_SCENE_PLANAR_REFLECTION',
    'DUPLICATE_SCENE_PLANAR_REFLECTION',
    'UNKNOWN_SCENE_PLANAR_REFLECTION',
  ],
  [
    'INVALID_SCENE_REFLECTION_CAPTURE',
    'DUPLICATE_SCENE_REFLECTION_CAPTURE',
    'UNKNOWN_SCENE_REFLECTION_CAPTURE',
  ],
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
  ['SESSION_OPEN_FAILED'],
  ['FAMILY_LOAD_FAILED'],
  ['MEMORY_REFUSED'],
  ['UNSUPPORTED_SCENE_FORMAT', 'SCENE_NOT_SAVABLE'],
  ['PHYSICS_BUDGET', 'PHYSICS_NESTED', 'PHYSICS_FAILED', 'PHYSICS_DIVERGED'],
  ['PHYSICS_FORMAT', 'PHYSICS_OFF'],
  ['NO_VEHICLE', 'NO_PAWN', 'INVALID_PAWN'],
  ['GUIDE_CEILING'],
  [
    'REFERENCE_SHADOWS_REDUCED',
    'REFERENCE_NOT_HELD',
    'REFERENCE_SAMPLE_NOT_DRAWN',
    'REFERENCE_CANVAS_RESIZED',
    'REFERENCE_CAPTURE_BUSY',
    'REFERENCE_TOO_LARGE',
    'REFERENCE_PLANAR_MIRROR',
    'INVALID_REFERENCE',
    'CAPTURE_SIZE',
  ],
  ['INVALID_MODULE_OPTION', 'MODULE_MISSING'],
  ['INVALID_FIXED_TIME_STEP', 'SEQUENCES_NOT_FIXED'],
  ['INVALID_SEQUENCE'],
  ['PARTICLE_BURST'],
  // Thrown by the engine, with codes of their own.
  ['INVALID_VIEW'],
  ['COLLISION_CHANNEL', 'COLLISION_RESPONSE', 'COLLISION_PROFILE'],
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

/** The words a browser refuses an allocation with — a buffer, a typed array, a WebAssembly memory
 *  or instance: "Array buffer allocation failed", "could not allocate memory", "Cannot allocate
 *  Wasm memory", "Out of memory" —, on the errors it throws them as (`RangeError`, `InternalError`
 *  in another engine). The language gives the refusal no type of its own: its words are all a page
 *  can read of it. */
const REFUSED_MEMORY = /allocation failed|could not allocate|cannot allocate|out of memory/i

/** Whether `cause` is the browser refusing an allocation (`REFUSED_MEMORY`), read by its name and
 *  message, so an error a worker or another realm cloned reads as one too. */
export function refusedMemory(cause: unknown) {
  const { name, message } = Object(cause) as Partial<Error>
  return (
    (name === 'RangeError' || name === 'InternalError') &&
    typeof message === 'string' &&
    REFUSED_MEMORY.test(message)
  )
}

/** `cause`, the browser refusing `what` its memory, as the engine names it (`MEMORY_REFUSED`):
 *  what asked, the browser's words, and what the page can do. */
export const memoryRefusal = (what: string, cause: unknown) =>
  new EngineError(
    'MEMORY_REFUSED',
    `${what}: the browser refused its memory (${(cause as Error).message}); close the engine's ` +
      'other pages and frames, or reload this one',
    { cause },
  )

/**
 * `cause` as a named engine error. An `EngineError` of a documented code as it is — one of
 * another copy of the engine (same `name` and `code`) as this copy's. The browser refusing an
 * allocation (`refusedMemory`) is `MEMORY_REFUSED` (`memoryRefusal`). Anything else under the
 * documented code it carries in `code`, else in its whole message (the bare
 * `new Error('WEBGPU_LOST')` of the renderers; an engine error's message is prose), else under
 * `fallback`; the error thrown is kept in `details.cause`.
 */
export function engineErrorOf(
  cause: unknown,
  fallback: EngineErrorCode,
  message: string,
): EngineError {
  const { name, code, details, message: said } = Object(cause) as Partial<EngineError>
  const known = isCode(code) ? code : undefined
  const engine =
    cause instanceof EngineError || (name === 'EngineError' && typeof code === 'string')
  if (engine && known)
    return cause instanceof EngineError
      ? cause
      : new EngineError(known, String(said), { ...details, cause })
  if (refusedMemory(cause)) return memoryRefusal(message, cause)
  const words =
    cause instanceof Error
      ? cause.message
      : (known ??
        (typeof said === 'string' ? said : typeof code === 'string' ? code : textOf(cause)))
  const named = known ?? (!engine && isCode(words) ? words : fallback)
  return new EngineError(named, `${message}: ${words}`, { cause })
}
