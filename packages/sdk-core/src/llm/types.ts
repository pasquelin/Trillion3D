import type { SettingUnit } from './fieldUnits.ts'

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
  /** What the number — or each number of a list — is counted in, as Unreal's `meta=(Units=…)`
   *  names a property's (`SettingUnit`): `'metres'`, `'centimetres'`, an angle's `'radians'` or
   *  `'degrees'`, `'seconds'`, `'kilograms'`, `'kelvin'`, `'percent'`…, which a form shows beside
   *  it and converts for its reader, the value kept in this unit; absent, a count, a factor or a
   *  ratio. Every schema a form reads carries it (`OBJECT_DEFAULTS_SCHEMA`, `WORLD_SETTINGS_SCHEMA`,
   *  `SKY_SCHEMA`, `CAMERA_POST_PROCESS_SCHEMA`, `PARTICLE_EMITTER_SCHEMA`, `RAGDOLL_SCHEMA`,
   *  `SPRING_ARM_SCHEMA`, `SEQUENCE_SCHEMA`, `CINE_CAMERA_SCHEMA`, `STRUCTURED_FIELDS_SCHEMA`); a
   *  tool's parameters, plain JSON Schema, never do. */
  unit?: SettingUnit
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
  /** The most items an array may hold. */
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
  | 'SpringArmSettings'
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

/** The fields by name and the maps of a material: what changes the image or the matter of what
 *  wears it (`MaterialKindReads`). */
export interface MaterialInputs {
  /** Its fields by name (`fields()`, `ObjectDefaultsSchema.fields.Material`), in the order the
   *  fields are declared. */
  readonly parameters: readonly string[]
  /** Its texture fields. */
  readonly maps: readonly string[]
}

/**
 * What a material of one kind reads, its row, as Unreal's material editor greys out the inputs its
 * domain, blend and shading model leave unused (`IsPropertyActive`, `UMaterial::CanEditChange`):
 * each field (`parameters`) and map (`maps`) a value of which changes what the engine draws or
 * simulates of what wears it — a word its passes read of its material record or its lobes, or of
 * the surface itself, the triangles it draws, its body's matter, or for a kind of another domain
 * what that domain's resolve reads — in some state of the kind: fresh, or holding one switch (a
 * non-default value of a switch or a word, a glow, a sheen, a declared specular, a transmission, a
 * height map that fades), a shading model, a blend or both, or wearing a graph, with one such
 * switch. Every field is written in every state, and read there where a pass of that state reads
 * what it changes. What a material of the kind reads is its row less what its shading model and its
 * blend leave unread together (`joint`) or, where they are not listed together, less what each
 * leaves unread (`shadingModels`, `blends`); less, where it wears a graph, what a worn graph leaves
 * unread (`graph`), and where it wears none, the settings only a graph reads
 * (`MaterialReads.graph`). A field it does not read is taken all the same, by its member and by
 * `fields().set`, kept, and drawn as if it were not written, as an inactive pin's value is kept and
 * ignored — but a map its family never reads (a tone ramp, a matcap's colour map, an unlit family's
 * normal map), which a material refuses at the write.
 */
export interface MaterialKindReads extends MaterialInputs {
  /** The fields and maps of its row each shading model (`shadingModel`) leaves unread, by the
   *  model's name: a model absent leaves none. Absent where every model reads the same of it. A
   *  model whose pixel carries none of its own — any but `'subsurface'`, `'preintegratedSkin'`,
   *  `'subsurfaceProfile'`, `'hair'`, `'eye'`, `'toon'` and `'unlit'` — reads `subsurfaceColor`,
   *  `subsurfaceMap` and `subsurfaceOpacity` as a two-sided sheet's thin transmission alone: on a
   *  surface whose `side` is `'double'`, where it lists them read. */
  readonly shadingModels?: Readonly<Record<string, readonly string[]>>
  /** The fields and maps of its row each blend leaves unread, by the blend its surface is drawn
   *  with (`materialBlend`): `'opaque'`; `'mask'`, cut where its `alphaTest` is above 0 or its graph
   *  wires `opacityMask`; where it is `transparent` or its `blending` composes with what lies behind
   *  (`'additive'`, `'subtractive'`, `'multiply'`, `'alphaHoldout'`), `'blend'` in the `'normal'`
   *  mode and its `blending` in another; `'transmissive'` where it transmits (a `transmission` above
   *  0) and does not blend, its alpha test included. A sky is drawn opaque, transparent or not. A
   *  blend absent leaves none. Absent for a kind of another domain. */
  readonly blends?: Readonly<Record<string, readonly string[]>>
  /** The fields and maps of its row a shading model and a blend leave unread together, by the
   *  model's name then the blend's, where it is not what each leaves apart: in their place — the
   *  thin transmission's colour, which the opaque passes of an eye, a profile, a toon or a hair
   *  surface leave and the transparent pass of every lit surface reads. Absent where a model and a
   *  blend never leave more or less together. */
  readonly joint?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>
  /** The fields and maps of its row a graph it wears leaves unread, wired or not: its records hold
   *  in their place the values that change nothing, and an output the graph leaves unwired takes its
   *  default (`GRAPH_OUTPUTS`). Absent for a kind that draws no graph. */
  readonly graph?: readonly string[]
}

/** What a graph changes of what a material reads (`material.graph`). */
export interface MaterialGraphReads {
  /** For each output of a surface's graph, the fields and maps that stand for it, as an input of the
   *  reference feeds its pin. A graph worn replaces those its kind lists (`MaterialKindReads.graph`),
   *  whether or not it wires the output: an unwired output takes its default (`GRAPH_OUTPUTS`). */
  readonly outputs: Readonly<Record<string, readonly string[]>>
  /** The settings only a graph reads, each by the output whose wire it acts on: unread where the
   *  material wears no graph or its graph does not wire that output. */
  readonly settings: Readonly<Record<string, string>>
}

/** What each kind of material reads (`MATERIAL_READS`), what a graph changes of it, and what the API
 *  takes that no kind draws. */
export interface MaterialReads {
  /** Each kind, as `material.kind` names it, with what it reads. */
  readonly kinds: Readonly<Record<string, MaterialKindReads>>
  /** What a graph changes of what a material reads. */
  readonly graph: MaterialGraphReads
  /** The parameters and maps a material takes that no kind draws, each with why: read by none
   *  until the engine draws it. */
  readonly notDrawn: Readonly<Record<string, string>>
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
  /** What each kind of a type reads of its fields and maps: a material's (`MATERIAL_READS`). */
  readonly reads: { readonly Material: MaterialReads }
}
