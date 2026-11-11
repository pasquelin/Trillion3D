/**
 * Standardized format for LLM tool definitions.
 */
export type LlmToolFormat = 'openai' | 'anthropic' | 'gemini' | 'mcp' | 'json-schema'

/**
 * Simplified JSON Schema for LLM function parameters.
 */
export interface JsonSchemaProperty {
  /** The value's kind; left out where `anyOf` names the kinds it may take. */
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object'
  /** The shapes the value may take, one of them. */
  anyOf?: readonly JsonSchemaProperty[]
  /** What it means. */
  description: string
  /** The allowed values. */
  enum?: readonly (string | number)[]
  /** The value when none is given. */
  default?: string | number | boolean | readonly number[]
  /** What the value stands for beyond its type: `'color'`, an array of three numbers — four with
   *  an opacity — that is a linear RGB colour a person picks, each channel 0 to 1, which a form
   *  draws as a colour picker; `'linear-rgb'`, three linear per-channel quantities — four with an
   *  opacity's —, a coefficient or a scale, each within its items' bounds, which a form draws as
   *  numbers and never as a picker. */
  format?: 'color' | 'linear-rgb'
  /** Smallest value. */
  minimum?: number
  /** The value must be above this one. */
  exclusiveMinimum?: number
  /** Largest value. */
  maximum?: number
  /** The value must be below this one. */
  exclusiveMaximum?: number
  /** The shape of each item. */
  items?: JsonSchemaProperty
  /** Fewest and most items of an array. */
  minItems?: number
  maxItems?: number
  /** The shape of each field. */
  properties?: Record<string, JsonSchemaProperty>
  /** Fields that must be given. */
  required?: readonly string[]
  /** Whether an object takes fields beyond its `properties`. */
  additionalProperties?: boolean
}

/** The shape of a tool's whole argument object. */
export interface JsonSchemaObject {
  /** Always `'object'`. */
  type: 'object'
  /** What it means. */
  description?: string
  /** Its fields. */
  properties: Record<string, JsonSchemaProperty>
  /** Fields that must be given. */
  required?: readonly string[]
  /** Whether other fields are allowed. */
  additionalProperties?: boolean
}

/**
 * Generic Trillion3D tool definition for LLMs.
 */
export interface Trillion3dTool {
  /** The tool's name. */
  name: string
  /** What it does. */
  description: string
  /** Its arguments. */
  parameters: JsonSchemaObject
}

/** A tool in the form OpenAI's API reads. */
export interface OpenAiToolDefinition {
  /** Always `'function'`. */
  type: 'function'
  /** The tool itself. */
  function: {
    name: string
    description: string
    parameters: JsonSchemaObject
  }
}

/** A tool in the form Anthropic's API reads. */
export interface AnthropicToolDefinition {
  /** The tool's name. */
  name: string
  /** What it does. */
  description: string
  /** Its arguments. */
  input_schema: JsonSchemaObject
}

/** A tool in the form Gemini's API reads: the generic tool's fields. */
export type GeminiFunctionDeclaration = Trillion3dTool

/** A tool in the form the Model Context Protocol reads. */
export interface McpToolDefinition {
  /** The tool's name. */
  name: string
  /** What it does. */
  description: string
  /** Its arguments. */
  inputSchema: JsonSchemaObject
}

/** A value as JSON writes it. */
export type JsonValue =
  null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue }

/** A type whose fields `OBJECT_DEFAULTS_SCHEMA` gives the defaults of. */
export type ObjectDefaultsType =
  | 'Material'
  | 'Light'
  | 'Camera'
  | 'Mesh'
  | 'SplineMesh'
  | 'PhysicsBodyOptions'
  | 'WorldPhysicsOptions'
  | 'PhysicsFields'
  | 'PartitionSourceFields'
  | 'Sound'
  | 'SoundAttenuation'
  | 'SoundConcurrency'
  | 'SoundReverb'
  | 'SoundAmbientZone'
  | 'AudioVolume'
  | 'WorldListener'
  | 'WorldClock'
  | 'SoundClassMix'
  | 'CharacterSettings'
  | 'HeadSettings'
  | 'CharacterArmSettings'
  | 'Bloom'
  | 'DepthOfField'
  | 'MotionBlur'
  | 'Outline'

/** One default of `OBJECT_DEFAULTS_SCHEMA`: what `field` of a fresh `type` of `kind` holds. */
export interface ObjectDefault {
  /** The type the field belongs to, as it is declared. */
  readonly type: ObjectDefaultsType
  /** The kind this default is that of; absent, the type's plain kind's, which is every kind's but
   *  where a row of that kind says otherwise. */
  readonly kind?: string
  /** The field, as the type names it. */
  readonly field: string
  /**
   * The value, in the field's own unit as the field takes it — radians stay radians, metres
   * metres —; a colour (`format`) as its linear `[r, g, b]`, which `Color.set` takes. `null` where
   * the fresh object leaves the field unset and the engine derives its value from elsewhere — the
   * alpha test, the matter preset, the geometry, the material —, as the field's description says.
   */
  readonly default: JsonValue
  /**
   * Only on a row whose `default` is `null`: what the engine resolves the field to on that fresh
   * object, read off the function the engine resolves it with (a mesh's `mobility`, `'static'` while
   * no skin or morph deforms it; a sound attenuation's `reverbDistanceMin`). Absent where the fresh
   * object alone does not determine it — it depends on the world or on other objects: the
   * material's matter for a body's friction, restitution and mass, the camera for the physics
   * range, the graph and the project's switches for a material's alpha test and fades.
   */
  readonly resolved?: JsonValue
  /** What a three-number default is: `'color'`, a linear RGB colour a person picks, 0 to 1 a
   *  channel; `'linear-rgb'`, a linear quantity per channel, a scale or a coefficient, never a
   *  colour picked. */
  readonly format?: 'color' | 'linear-rgb'
}

/** One field of a type of `OBJECT_DEFAULTS_SCHEMA` as a form draws it, read from its declaration
 *  as Unreal's reflection reads a property: its kind, the names a word takes, a colour's three
 *  linear channels, the bounds its rule holds it to where it has one, and its meaning. */
export interface ObjectFieldSchema extends JsonSchemaProperty {
  /** The object may hold none, `null` in its defaults: the engine then works its value out as the
   *  description says (`ObjectDefault.resolved`). */
  readonly nullable?: true
  /** Read, never written: a value the object works out itself (a material's `domain`). */
  readonly readOnly?: true
}

/** The defaults of the fields a form draws of the engine's objects, per kind, and their schema
 *  (`OBJECT_DEFAULTS_SCHEMA`). */
export interface ObjectDefaultsSchema {
  /** Each type's kinds, as a fresh object of it names its own (`material.kind`, `light.kind`, a
   *  mesh's `primitive`), and the plain one whose values the rows without a kind give: none for a
   *  type of one kind. */
  readonly types: Readonly<
    Record<ObjectDefaultsType, { readonly plain: string | null; readonly kinds: readonly string[] }>
  >
  /** Every field's default for the plain kind, then each kind's that differ from it and each
   *  kind's own fields. */
  readonly defaults: readonly ObjectDefault[]
  /** Each type's fields by name, in the order its declaration lists them: every field a row of
   *  `defaults` names, and a material's every parameter (`MaterialParameters`) — what the fields
   *  by name read and write (`fields()`). */
  readonly fields: Readonly<Record<ObjectDefaultsType, Readonly<Record<string, ObjectFieldSchema>>>>
}
