import test from 'node:test'
import assert from 'node:assert/strict'
import { engineErrorOf, moduleOff, type EngineErrorCode } from './errorCodes.ts'
import { EngineError } from './cache.ts'
import { memoryRefusal } from './allocation.ts'

const FALLBACK = 'INTERNAL'
/** A code the table does not list, as a page or a worker of another copy could carry it. */
const unlisted = (code: string) => code as EngineErrorCode

test('an unlisted code is refused by the type, not found by a scan', () => {
  // @ts-expect-error the code is not in ENGINE_ERROR_CODES
  assert.equal(new EngineError('NOT_A_LISTED_CODE', 'x').code, 'NOT_A_LISTED_CODE')
})

test('an error becomes a named engine error, its cause kept', () => {
  const named = new EngineError('PAGE_BUDGET', 'too many pages')
  assert.equal(engineErrorOf(named, FALLBACK, 'x'), named)
  const lost = new Error('WEBGPU_UNAVAILABLE')
  const converted = engineErrorOf(lost, FALLBACK, 'Opening failed')
  assert.equal(converted.code, 'WEBGPU_UNAVAILABLE')
  assert.equal(converted.message, 'Opening failed: WEBGPU_UNAVAILABLE')
  assert.equal(converted.details.cause, lost)
  // A code not documented, or any other text, is the fallback's.
  assert.equal(engineErrorOf(new Error('PAGE_HTTP_404'), FALLBACK, 'x').code, FALLBACK)
  assert.equal(engineErrorOf('boom', FALLBACK, 'x').code, FALLBACK)
})

test("a refusal is the engine's where it allocates; a foreign error's words are never read", () => {
  const refused = memoryRefusal('A table', 32)
  assert.equal(engineErrorOf(refused, FALLBACK, 'x'), refused, "the door's refusal as it is")
  // Cloned from a worker: its name, code and facts.
  const { name, code, message, details } = refused
  const cloned = engineErrorOf({ name, code, message, details }, FALLBACK, 'x')
  assert.deepEqual([cloned.code, cloned.details.bytes], ['MEMORY_REFUSED', 32])
  // A browser's words on an error the engine did not throw where it allocates: the fallback.
  for (const words of ['Array buffer allocation failed', 'Cannot allocate Wasm memory'])
    for (const foreign of [new RangeError(words), { name: 'RangeError', message: words }])
      assert.equal(engineErrorOf(foreign, FALLBACK, 'x').code, FALLBACK, words)
})

test('an engine error of a code no page can test is the fallback, the original its cause', () => {
  const undocumented = new EngineError(unlisted('PAGE_HTTP_404'), 'not found')
  const converted = engineErrorOf(undocumented, FALLBACK, 'Opening failed')
  assert.equal(converted.code, FALLBACK)
  assert.equal(converted.message, 'Opening failed: not found')
  assert.equal(converted.details.cause, undocumented)
  // Its message is not taken for a code either.
  const worded = new EngineError(unlisted('PAGE_HTTP_404'), 'WEBGPU_LOST')
  assert.equal(engineErrorOf(worded, FALLBACK, 'x').code, FALLBACK)
})

test('an object that is no error says its message, its code or its JSON, never [object Object]', () => {
  const said = (cause: unknown) => engineErrorOf(cause, FALLBACK, 'Opening failed').message
  assert.equal(said({ message: 'adapter refused' }), 'Opening failed: adapter refused')
  assert.equal(engineErrorOf({ code: 'WEBGPU_LOST' }, FALLBACK, 'x').code, 'WEBGPU_LOST')
  assert.equal(said({ reason: 'gone', at: 3 }), 'Opening failed: {"reason":"gone","at":3}')
  const cycle: Record<string, unknown> = {}
  cycle.self = cycle
  assert.equal(said(cycle), 'Opening failed: Object (cannot be written out)')
  assert.doesNotMatch(said(Object.create(null)), /\[object Object\]/)
})

test('an object carrying a documented code is under that code first, its message after', () => {
  const lost = { code: 'WEBGPU_LOST', message: 'device gone' }
  const converted = engineErrorOf(lost, FALLBACK, 'Opening failed')
  assert.equal(converted.code, 'WEBGPU_LOST')
  assert.equal(converted.message, 'Opening failed: WEBGPU_LOST')
  // A code no page tests is not: the message is what it says.
  assert.equal(engineErrorOf({ code: 'E42', message: 'no' }, FALLBACK, 'x').code, FALLBACK)
})

test('an engine error of another copy of the engine is taken for one, by its name and code', () => {
  // Under a copy's name with its code, or without it as an earlier one wrote it.
  for (const name of ['EngineError WEBGPU_LOST', 'EngineError']) {
    const foreign = Object.assign(new Error('the device is gone'), {
      name,
      code: 'WEBGPU_LOST',
      details: { at: 'render' },
    })
    const converted = engineErrorOf(foreign, FALLBACK, 'x')
    assert.ok(converted instanceof EngineError)
    assert.equal(converted.code, 'WEBGPU_LOST')
    assert.equal(converted.message, 'the device is gone')
    assert.deepEqual(converted.details, { at: 'render', cause: foreign })
  }
  // Of a code no page tests, it is the fallback; its message is prose, never taken for a code.
  const worded = Object.assign(new Error('WEBGPU_LOST'), { name: 'EngineError', code: 'E42' })
  assert.equal(engineErrorOf(worded, FALLBACK, 'x').code, FALLBACK)
})

// The codes the engine publishes, the words a page tests, written here as a page reads them
// and not taken from `ENGINE_ERROR_CODES`: a code renamed or dropped breaks the pages testing it, so
// it breaks this list too, where reading the catalogue would follow it silently.
const published = `
  CANVAS_NOT_FOUND CANVAS_DOCUMENT_UNAVAILABLE CANVAS_WINDOW_UNAVAILABLE INVALID_CANVAS
  INVALID_CANVAS_LAYOUT INVALID_VIEWPORT INVALID_PIXEL_RATIO WEBGPU_UNAVAILABLE
  RESOURCE_HTTP_ERROR RESOURCE_BLOCKED_BY_POLICY INVALID_JSON_RESPONSE
  INVALID_POINTER CACHE_NOT_READY SCOPE_MISMATCH INVALID_CACHE UNSUPPORTED_FORMAT STALE_CACHE
  UNSUPPORTED_MODEL_FORMAT INVALID_SCENE_TABLES UNSUPPORTED_SCENE_TABLES PREPARED_SCENE_MISMATCH
  PAGE_BUDGET INVALID_SCENE_LIGHT
  DUPLICATE_SCENE_LIGHT UNKNOWN_SCENE_LIGHT SCENE_LIGHTS_UNAVAILABLE INVALID_SCENE_ENVIRONMENT
  INVALID_MATERIAL UNKNOWN_MATERIAL MATERIAL_CLASS_CHANGE MATERIAL_TEXTURE_SHARED
  MATERIAL_CEILING TEXTURE_BUDGET UNKNOWN_IMAGE INVALID_IMAGE INVALID_TRANSFORM NON_FINITE_TRANSFORM
  SINGULAR_PARENT_TRANSFORM TRANSFORM_CYCLE UNKNOWN_SCENE_NODE UNKNOWN_TRANSFORM_NODE
  STALE_SCENE_NODE INVALID_SCENE_NODE_ID DUPLICATE_SCENE_NODE_ID INVALID_SCENE_NODE_VISIBILITY
  SCENE_ROOT_PARENT SCENE_ROOT_DESTROY SCENE_ROOT_MISMATCH SCENE_COPY_OVERLAP
  UNSUPPORTED_SCENE_UPDATE BATCHED_WORLD_VIEW RAYCAST_NO_VIEW INVALID_RAYCAST_REACH INVALID_RAYCAST
  INVALID_TRANSFORM_HANDLES INVALID_INSTANCES INVALID_TERRAIN TERRAIN_GRAIN
  VERTICES_NOT_LOADED WEBGPU_LOST SESSION_OPEN_FAILED FAMILY_LOAD_FAILED MEMORY_REFUSED
  UNSUPPORTED_SCENE_FORMAT
  SCENE_NOT_SAVABLE PHYSICS_BUDGET PHYSICS_NESTED PHYSICS_FAILED PHYSICS_DIVERGED PHYSICS_FORMAT
  PHYSICS_OFF NO_VEHICLE GUIDE_CEILING REFERENCE_SHADOWS_REDUCED REFERENCE_NOT_HELD REFERENCE_SAMPLE_NOT_DRAWN
  REFERENCE_CANVAS_RESIZED REFERENCE_CAPTURE_BUSY REFERENCE_TOO_LARGE REFERENCE_PLANAR_MIRROR
  REFERENCE_SETTINGS_CHANGED INVALID_REFERENCE CAPTURE_SIZE
  INVALID_MODULE_OPTION MODULE_MISSING MODULE_OFF INVALID_FIXED_TIME_STEP INVALID_SEQUENCE
  PARTICLE_BURST
  INVALID_VIEW COLLISION_CHANNEL COLLISION_RESPONSE COLLISION_PROFILE COLLISION_ENABLED
  OVERLAP_MODE PHYSICS_FILTERS INTERNAL
  INVALID_SCENE_PLANAR_REFLECTION DUPLICATE_SCENE_PLANAR_REFLECTION
  UNKNOWN_SCENE_PLANAR_REFLECTION INVALID_SCENE_CUBE_CAPTURE
  DUPLICATE_SCENE_CUBE_CAPTURE UNKNOWN_SCENE_CUBE_CAPTURE PAGE_TASK_FAILED
  COMPILER_LINE_LIMIT COMPILER_NOT_READY COMPILER_MEMORY
  CANCELLED COMPILER_EXECUTABLE_MISSING COMPILER_EXECUTABLE_NOT_EXECUTABLE
  COMPILER_PLATFORM_UNSUPPORTED COMPILER_EXIT COMPILER_NO_POINTER INVALID_OPTIONS
`
  .trim()
  .split(/\s+/)

test('host refusals survive a local relay and a JSON transport between engine copies', () => {
  for (const code of published as EngineErrorCode[]) {
    const original = new EngineError(code, 'The requested operation failed', {
      node: 7,
      limit: 10,
    })
    assert.equal(engineErrorOf(original, 'SESSION_OPEN_FAILED', 'Opening'), original)
    const transported = JSON.parse(
      JSON.stringify({
        name: original.name,
        code: original.code,
        message: original.message,
        details: original.details,
      }),
    )
    const received = engineErrorOf(transported, 'SESSION_OPEN_FAILED', 'Opening')
    assert.ok(received instanceof EngineError)
    assert.equal(received.name, `EngineError ${code}`)
    assert.equal(received.code, code)
    assert.equal(received.message, original.message)
    assert.deepEqual(received.details, { node: 7, limit: 10, cause: transported })
    const bare = new Error(code)
    assert.equal(engineErrorOf(bare, 'SESSION_OPEN_FAILED', 'Opening').code, code)
  }
})

test('opaque host failures retain a readable message and the exact original cause', () => {
  const misleading = { name: 'EngineError', code: 42, message: 'WEBGPU_LOST' }
  assert.equal(engineErrorOf(misleading, 'SESSION_OPEN_FAILED', 'Opening').code, 'WEBGPU_LOST')
  for (const cause of ['unrecognized', 17, null])
    assert.equal(
      engineErrorOf(cause, 'SESSION_OPEN_FAILED', 'Opening').message,
      `Opening: ${String(cause)}`,
    )
  const ordinary = { code: 'WEBGPU_LOST', message: 'adapter failure', details: { retry: 1 } }
  const ordinaryResult = engineErrorOf(ordinary, 'SESSION_OPEN_FAILED', 'Opening')
  assert.equal(ordinaryResult.message, 'Opening: WEBGPU_LOST')
  assert.deepEqual(ordinaryResult.details, { cause: ordinary })
  const unknown = { name: 'EngineError', code: 'PRIVATE_VENDOR', message: 'opaque' }
  assert.equal(engineErrorOf(unknown, 'SESSION_OPEN_FAILED', 'Opening').message, 'Opening: opaque')
  assert.equal(
    engineErrorOf({ code: 'PRIVATE_VENDOR' }, 'SESSION_OPEN_FAILED', 'Opening').message,
    'Opening: PRIVATE_VENDOR',
  )
  for (const cause of [
    undefined,
    null,
    0,
    false,
    Symbol('host failure'),
    { code: 42 },
    { message: 7 },
    {
      toJSON() {
        return undefined
      },
    },
  ]) {
    const result = engineErrorOf(cause, 'SESSION_OPEN_FAILED', 'Opening')
    assert.equal(result.code, 'SESSION_OPEN_FAILED')
    assert.equal(result.details.cause, cause)
    assert.ok(result.message.startsWith('Opening: '))
    assert.ok(result.message.length > 'Opening: '.length)
    assert.equal(result.message.includes('[object Object]'), false)
  }
  const cycle = Object.create(null) as Record<string, unknown>
  cycle.self = cycle
  assert.equal(
    engineErrorOf(cycle, 'SESSION_OPEN_FAILED', 'Opening').message,
    'Opening: Object (cannot be written out)',
  )
})

// Behaviour: a call that needs a module that is off is refused by one code for every module,
// naming the module, or its part, and how the source that holds it off switches it on.
test('a call that needs a module that is off names it and the word that switches it on', () => {
  const off = moduleOff('A terrain', 'terrain', 'page')
  assert.ok(off instanceof EngineError)
  assert.equal(off.code, 'MODULE_OFF')
  assert.equal(
    off.message,
    "A terrain asks the terrain module: turn it on first (world.modules.set('terrain', true)).",
  )
  assert.deepEqual(off.details, { module: 'terrain' })
  const part = moduleOff('Terrain grass', 'terrain', 'default', 'grass')
  assert.equal(
    part.message,
    "Terrain grass asks the terrain module's part grass: turn it on first " +
      "(world.modules.set('terrain', { grass: true })).",
  )
  assert.deepEqual(part.details, { module: 'terrain', part: 'grass' })
  // The editor's word holds over the page's: the page's call would change nothing.
  assert.equal(
    moduleOff('A terrain', 'terrain', 'editor').message,
    'A terrain asks the terrain module: the editor hosting the world switched it off for its ' +
      'project: it is switched on in the editor, which no word of the page holds over.',
  )
  assert.equal(
    moduleOff('A terrain', 'terrain', 'quality').message,
    "A terrain asks the terrain module: the quality preset switches it off: the page's word holds " +
      "over it (world.modules.set('terrain', true)).",
  )
  assert.equal(
    moduleOff('A terrain', 'terrain', 'scene').message,
    "A terrain asks the terrain module: the scene switches it off: the page's word holds over it " +
      "(world.modules.set('terrain', true)).",
  )
})
