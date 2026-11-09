import { Material } from './material.ts'
import type { MaterialParameters } from './materialParameters.ts'
import { DEFAULT_IOR, DEFAULT_SHININESS } from './defaults.ts'
import { MaterialGraph } from './graph/api.ts'
import type { MaterialDomain } from '../../contracts/volumeMaterial.ts'
import { POST_PROCESS_DEFAULTS, POST_PROCESS_MATERIAL_KIND } from './postProcessMaterial.ts'
import { MaterialFunction } from './graph/functions.ts'
import { ParameterCollection, type CollectionValue } from './graph/collections.ts'
import { GraphInstance } from './graph/instance.ts'
import type { ParameterValue } from './graph/graph.ts'
import { materialInstance, type MaterialInstance } from './materialInstance.ts'
import { DECAL_MATERIAL_KIND } from './decalMaterial.ts'

/** A member building one kind, with the values that kind starts from. */
const kind =
  (name: string, defaults: Partial<MaterialParameters> = {}) =>
  (parameters?: MaterialParameters) =>
    new Material(name, parameters, defaults)

/**
 * The `material` family: the matter alone. Every kind is lit by the engine's one surface model;
 * a kind is the values it starts from, and the family its name gives it in that model — unlit,
 * diffuse, a view of normals, matcap or depth (`surfaceModel.ts`); the toon kind is a standard surface of the toon shading model.
 */
export const material = {
  /** The usual material: a colour, how metallic it is and how rough it is. */
  meshStandard: kind('meshStandard'),
  /** The standard material plus glass, varnish and sheen. */
  meshPhysical: kind('meshPhysical', { ior: DEFAULT_IOR, thickness: 0, transmission: 0 }),
  /** A flat colour that ignores every light. */
  meshBasic: kind('meshBasic'),
  /** A shiny plastic look, with a bright spot where light bounces. */
  meshPhong: kind('meshPhong', { shininess: DEFAULT_SHININESS }),
  /** A matte look, like chalk or paper. */
  meshLambert: kind('meshLambert'),
  /** A cartoon look, lit in a few flat bands: the toon shading model, whose bands are the ramps of its `toonProfile`. */
  meshToon: kind('meshToon', { shadingModel: 'toon' }),
  /** Colours each point by the way its surface faces. */
  meshNormal: kind('meshNormal'),
  /** Lit by a picture of a lit ball instead of the scene's lights. */
  meshMatcap: kind('meshMatcap'),
  /** Shades each point by how far it is from the camera: white at `camera.near`, black at
   *  `camera.far`, a straight ramp between. */
  meshDepth: kind('meshDepth'),
  /** Draws each vertex as a dot. */
  points: kind('points', { size: 1, sizeAttenuation: true }),
  /** Draws lines in one colour. */
  line: kind('line', { linewidth: 1 }),
  /** Draws dashed lines: `dashSize` drawn, then `gapSize` left empty, along the line. */
  lineDashed: kind('lineDashed', { linewidth: 1, dashSize: 3, gapSize: 1, scale: 1 }),
  /** A flat picture that always faces the camera (`object.sprite`), see-through where its
   *  picture is, turned in the image by `rotation` and smaller with distance unless
   *  `sizeAttenuation` is false. */
  sprite: kind('sprite', { rotation: 0, sizeAttenuation: true, transparent: true }),
  /**
   * A material of the volume domain: its mesh is drawn as no surface; the box it fills (its
   * geometry's bounds, placed by its pose) is voxelised into the fog's volume, where it adds
   * `albedo` times `extinction` of scattering, `extinction`, and `emissive` times
   * `emissiveIntensity` of light, per metre. It needs the scene's fog to have a volume
   * (the sky module's `heightFog.volumetric`).
   */
  volume: kind('volume', { albedo: 0xffffff, extinction: 0, emissiveOnly: false }),
  /**
   * A material of the light function domain: what a light that wears it (`light.lightFunction`)
   * multiplies its colour by, at each point its projection maps to a coordinate of the material.
   * The colour it gives is its emission: `emissive` times `emissiveIntensity`, times `emissiveMap`
   * read at that coordinate (the map's own wrap, filters, repeat, offset and rotation apply), white
   * by default; a `graph` wired to its `emissive` output gives it instead. It has no world position
   * and no depth, so it is drawn once into an atlas slot. A mesh that wears it is drawn with the
   * default material, as the material a domain cannot draw falls back to.
   */
  lightFunction: kind('lightFunction', { emissive: 0xffffff }),
  /**
   * A material of the post-process domain: a graph evaluated at every pixel of the image by a full-screen pass, its
   * `emissive` output the colour the pixel takes (its `opacity` output the alpha, where `blendableOutputAlpha` is on).
   * Its texture coordinates are the pixel's place in the image and its `sceneTexture` nodes read the image so far, the
   * depth, the custom depth and the custom stencil. It joins the image through `world.effects.blendables`, at its
   * `blendableLocation` (after the tone mapping by default), after the materials of a lower `blendablePriority`; with
   * `enableStencilTest` it draws only the pixels whose custom stencil passes `stencilCompare` against `stencilRefValue`.
   * A mesh that wears it is drawn with the default material.
   */
  postProcess: kind(POST_PROCESS_MATERIAL_KIND, { ...POST_PROCESS_DEFAULTS }),
  /**
   * A material of the decal domain (Unreal's deferred decal): its mesh draws no surface; the box of
   * its geometry, placed by its pose, is projected along its `-z` onto the opaque surfaces inside
   * it, before they are lit. Its graph (`material.graph('deferredDecal')`) gives the base colour,
   * metalness, roughness and normal it lays over theirs and the emission it adds, each by its
   * `opacity`; without one, it lays its `color` by its `opacity` and adds `emissive` times
   * `emissiveIntensity`. `blending: 'alphaComposite'` lays outputs
   * already multiplied by the opacity and no normal. It costs only the pixels its box covers on
   * the screen, and nothing in a scene without one.
   */
  deferredDecal: kind(DECAL_MATERIAL_KIND, { transparent: true }),
  /**
   * A new, empty material graph for `domain` — `'surface'`, `'lightFunction'`, `'volume'`,
   * `'postProcess'` or `'deferredDecal'` —: nodes wired into the outputs the domain reads, compiled
   * to the shader that computes them. A material of that domain wears it with `{ graph }`
   * (`material.lightFunction({ graph })`); its outputs then replace the parameters they stand for.
   * See `MaterialGraph`.
   * @param domain - The domain whose outputs the graph is wired into.
   */
  graph: (domain: MaterialDomain) => new MaterialGraph(domain),
  /**
   * An instance of `parent` (Unreal's Material Instance): every field of the parent, read where the
   * parent holds it, and the parent's graph with the parameter values `values` written over its own
   * (`instance.graph.set(name, value)`, `instance.graph.unset(name)`). It shares the parent's
   * program: no compile, no pipeline. See `materialInstance`.
   * @param parent - The material, or the instance, it is an instance of.
   * @param values - Parameter values by name, over the parent's.
   */
  instance: (parent: Material, values?: Readonly<Record<string, ParameterValue>>) =>
    materialInstance(parent, values),
  /**
   * A new, empty material function named `name` (Unreal's Material Function): a sub-graph with
   * named inputs (`fn.functionInput`) and outputs (`fn.output`), run by the call nodes of any graph
   * (`graph.call(fn, inputs)`). See `MaterialFunction`.
   * @param name - The name its calls name it by.
   */
  function: (name: string) => new MaterialFunction(name),
  /**
   * A parameter collection named `name` holding `values` (Unreal's Material Parameter Collection):
   * every graph that reads one of them (`graph.collectionParameter(collection, name)`) takes a
   * write of it (`collection.set`) at the next image. See `ParameterCollection`.
   * @param name - The name graphs read it by: one collection a name at once.
   * @param values - Its parameters, each a number or a vector of two to four numbers.
   */
  parameterCollection: (name: string, values?: Readonly<Record<string, CollectionValue>>) =>
    new ParameterCollection(name, values),
  /** Invisible, except where shadows fall on it. */
  shadow: kind('shadow', { color: 0x000000, transparent: true, opacity: 0.5 }),
  /**
   * A material that holds shader code for the page's own use. The engine runs no shader code a
   * page writes: a mesh wearing it is drawn with the default standard surface, and `scene.toJSON`
   * refuses it (`SCENE_NOT_SAVABLE`).
   * @param p - The shader's vertex code, fragment code and uniforms, kept as given.
   */
  createShader: (p: {
    vertex?: string
    fragment?: string
    uniforms?: Record<string, { value: unknown }>
  }) => new Material('shader', { ...p }),
}

export { Material, MaterialGraph, type MaterialParameters }
export { GraphInstance, MaterialFunction, ParameterCollection, type MaterialInstance }
