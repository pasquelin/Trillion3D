import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Color } from '../../../../sdk-core/src/world/math/color.ts'
import { listen, unlisten } from '../../../../sdk-core/src/world/observed.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { saveScene } from '../saved/write.ts'
import type { SavedScene } from '../saved/format.ts'
import type { GlbExport, GltfExport, GltfExportOptions } from '../../modules/gltfExport/engine.ts'
import type { JobProgress } from '../../../../sdk-core/src/runtime/jobs/jobs.ts'
import { families } from '../host/families.ts'
import { refuseGltfExportOff } from '../../modules/gltfExport/world/engine.ts'
import { loadModuleFamily } from './liveModuleState.ts'
import { checkSkyOption } from '../../../../sdk-core/src/modules/sky/engine.ts'
import type { ModuleOption } from '../../../../sdk-core/src/modules/descriptor.ts'
import { ASSET_SCOPES, type AssetScope } from '../../../../sdk-core/src/contracts/base.ts'
import type { LoadPriority } from '../../../../sdk-core/src/contracts/loadPriority.ts'
import { prioritySetting, resolveSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'

/** What `scene.load` may be told about the model it loads; every field is optional. */
export interface LoadOptions {
  /** Stops the load when the signal is aborted. */
  signal?: AbortSignal
  /** `'full'` requires the whole cache, `'progressive'` its streamed slice; a model of another
   *  scope is refused by name. Unset, the model is read at the scope its pointer declares. */
  scope?: 'full' | 'progressive'
  /** A streamer the page configured; the world's session streams with its own. */
  stream?: unknown
  /** Where the model's origin goes in the scene. */
  position?: readonly [number, number, number] | { x: number; y: number; z: number }
  /** `false` loads it as decoration (`LoadedModel.collision`): its cooked physics is never read.
   *  Its ragdoll is not its cook: it runs by its own mode all the same. @defaultValue true */
  collision?: boolean
  /** Its load priority (`Object3D.loadPriority`, `LOAD_PRIORITY`), read by its meshes: `critical`
   *  holds the session's first image wherever it stands, `deferred` holds nothing. Takes one of
   *  'critical', 'high', 'normal', 'low', 'deferred', or a whole number from 0 (the highest) to 255
   *  (the lowest); refused by name before anything is read. Absent or `null`, none is written: the
   *  model follows its parent, read 128 at the root. */
  priority?: LoadPriority | null
  /** Hears how far the load has got: `bytes` at each chunk of every file read, up to
   *  `completed === total`; `manifest` once the manifest is read, `tables` once the scene tables
   *  are, then `resources` as each file the scene reads lands (`completed` of `total` known so
   *  far). The event is a `JobProgress`: a `createJob` wrapping the load passes its `progress`
   *  here, and `world.awaitPages` hears the first pages on the same shape. */
  onProgress?: (event: JobProgress) => void
}

/** A model compiled in the page, as `prepareInBrowser` answers it: its compiled folder, file by
 *  file by its path from the folder's root, and the scope it was compiled at. */
export interface CompiledInPage {
  /** The compiled folder, file by file, by its path from its root. */
  files: ReadonlyMap<string, Uint8Array>
  /** The scope it was compiled at: its pointer is `native/<scope>/manifest.json`. */
  scope: AssetScope
}

/** Refuses `model` unless it is a model compiled in the page as `Scene.load` takes one: its files
 *  a `Map`, its scope one of `ASSET_SCOPES`. */
function checkCompiledInPage(model: unknown): asserts model is CompiledInPage {
  const { files, scope } = (model ?? {}) as Partial<CompiledInPage>
  if (files instanceof Map && ASSET_SCOPES.includes(scope as AssetScope)) return
  throw new EngineError(
    'INVALID_OPTIONS',
    'scene.load takes a manifest address (a string or a URL) or a model compiled in the page, ' +
      "{ files, scope } as prepareInBrowser answers it: its files a Map, its scope 'full' or " +
      `'slice'; it was handed ${model === null ? 'null' : typeof model}`,
  )
}

/** What reads the models `Scene.load` adds; `added` hears each once the scene holds it, `compiled`
 *  reads a model compiled in the page — a loader without it loads none. */
export type SceneLoader = ((url: string, options: LoadOptions) => Promise<LoadedModel>) & {
  added?: (model: LoadedModel) => void
  compiled?: (compiled: CompiledInPage, options: LoadOptions) => Promise<LoadedModel>
}

/** What a world hears from its scene: a node's changes, its background and its sky module word. */
export type WorldSceneLink = SceneLink & {
  background(): void
  sky(option: ModuleOption): void
  /** A compiled model's image was shown live or given back (`LoadedModel.setImage`): a frame is
   *  asked, whose follow of the texture records draws it; `notice` is said by name. */
  image(notice?: WorldNotice): void
}

/** A notice of the world's channel, as its `say` takes it (`WorldNotices`). */
export type WorldNotice = { kind: string; message: string; context: Record<string, unknown> }

/** The rule of a model's load priority as `load` takes it (`LoadOptions.priority`). */
const MODEL_PRIORITY = /* @__PURE__ */ prioritySetting('priority')

/**
 * The root of a world's scene: objects are added to it, a compiled model is loaded into it, and
 * what fills the image behind them is `background`.
 */
export class Scene extends Object3D {
  /** Always `true`: tells the scene root apart from any other object. */
  get isScene() {
    return true as const
  }
  private _background: Color | null = null
  /** Tells the world the background changed, chained on the colour to hear writes in place; a
   *  link that is no world's hears neither the background nor the fog. */
  private readonly recoloured = () => (this._link as Partial<WorldSceneLink> | null)?.background?.()
  /** A picture of the surroundings, kept as a page wrote it and drawn by nothing: the light a cube
   *  gives every surface is `world.ambientCubemap`, swapped while the world runs, and the sky's is
   *  the sky light's (`sky`). `null` for none. @defaultValue null */
  environment: Texture | null = null
  private _sky: ModuleOption = undefined

  // Written only when used, as `reading` is: a scene the engine builds holds neither.
  declare private readonly loader?: SceneLoader
  /** A scene; `loader` reads the models `load` adds, and a scene built without one loads none. */
  constructor(loader?: SceneLoader) {
    super()
    if (loader) this.loader = loader
    this.type = 'Scene'
  }
  /** Refused: a world has one scene root, never cloned. */
  protected override blank(): this {
    throw new EngineError('UNSUPPORTED_SCENE_UPDATE', 'A Scene cannot be cloned: a world has one')
  }
  /** What fills the image behind every object: a colour, or `null` for the default. A change
   *  shows at the next frame, the session kept: a new colour set here, or the one held written
   *  through its methods (`set`, `setRGB`, `setHex`, `setHSL`...). A direct write of `.r`, `.g`
   *  or `.b` is not heard: set `background` again after one. A picture, or any value without
   *  `getHex`, is refused (`UNSUPPORTED_SCENE_UPDATE`): no path draws one. */
  get background() {
    return this._background
  }
  set background(value: Color | null) {
    if (value != null && typeof (value as { getHex?: unknown }).getHex !== 'function')
      throw new EngineError(
        'UNSUPPORTED_SCENE_UPDATE',
        'scene.background takes a colour or null: a picture background is not drawn',
      )
    if (this._background) unlisten(this._background, this.recoloured)
    this._background = value ?? null
    if (value) listen(value, this.recoloured)
    this.recoloured()
  }
  /** The sky module: the air, the sun, the sky light, the height fog and the clouds of a new
   *  world's level, off by default and then at no cost. `true` switches it on with every part at
   *  its default, `false` off; an object switches or sets parts: `{ clouds: false, sun: { intensity:
   *  8 }, heightFog: true }`, each part `true`, `false` or its settings. `undefined` or `null` says
   *  nothing and gives the module back to the page's word (`world.modules`) or its default. A part
   *  or a setting out of range is refused (`INVALID_MODULE_OPTION`, `INVALID_SCENE_ENVIRONMENT`)
   *  and nothing changes. Where the atmosphere is on, `background` is not shown. */
  get sky() {
    return this._sky
  }
  set sky(value: ModuleOption) {
    // Held, and saved (`toJSON`), under the names its part fields have now, read in the one check:
    // a field named as before the rename, a page's or a saved scene's, never comes back under its
    // old name.
    const word = checkSkyOption(value)
    this._sky = word
    ;(this._link as Partial<WorldSceneLink> | null)?.sky?.(word)
  }
  /** Loads a compiled model — its manifest URL, as a string or a `URL`, or a model compiled in the
   *  page as `prepareInBrowser` answers it — and adds it to this scene. A manifest this world
   *  loaded already is not read again: the model returned is another placement of it, its own
   *  position, rotation and visibility over the same pages, images and buffers, each placement
   *  drawn at the detail its own distance asks. A model compiled in the page is read from its
   *  files, which the world holds — no server, no request — at an address of the engine's own
   *  (`held://`), never loaded by that address; a second load of the same answer is another
   *  placement of it, at its own scope (another asked: `SCOPE_MISMATCH`); the world lets the files
   *  go once the last model of it is destroyed (removed, a model may be added back: they stay), its
   *  load failed, or the world is disposed. Neither an address nor `{ files, scope }` — a `Map`
   *  and a scope the engine knows — is refused (`INVALID_OPTIONS`). A model the scene could not
   *  take once read is destroyed: the caller never had it. */
  async load(model: string | URL | CompiledInPage, options: LoadOptions = {}) {
    const loader = this.loader
    if (!loader)
      throw new EngineError(
        'UNSUPPORTED_SCENE_UPDATE',
        'This scene loads no model: it has no world',
      )
    const priority =
      // None given, `null` too: none written, the model follows its parent (read 128 at the root).
      options.priority == null
        ? undefined
        : resolveSetting(MODEL_PRIORITY, options.priority, 'scene.load')
    const address = model instanceof URL ? model.href : model
    let loaded: LoadedModel
    if (typeof address === 'string') loaded = await loader(address, options)
    else {
      checkCompiledInPage(address)
      if (!loader.compiled)
        throw new EngineError(
          'UNSUPPORTED_SCENE_UPDATE',
          'This scene loads no model compiled in the page: its loader reads models by address alone',
        )
      loaded = await loader.compiled(address, options)
    }
    try {
      const at = options.position
      if (at) {
        if (Array.isArray(at)) loaded.position.set(at[0], at[1], at[2])
        else loaded.position.copy(at as { x: number; y: number; z: number })
      }
      // Before it joins the scene: the physics never opens its cook.
      if (options.collision === false) loaded.collision = false
      if (priority !== undefined) loaded.loadPriority = priority
      this.add(loaded)
    } catch (error) {
      // Never handed to the caller, so never destroyed by it: what it holds goes now.
      loaded.destroy()
      throw error
    } finally {
      // Held by the scene, or not at all: the loader stops waiting for it (`loader.ts`).
      loader.added?.(loaded)
    }
    return loaded
  }
  /** The scene as plain JSON, versioned: its objects, shapes by the call that built them,
   *  materials, lights, each mesh's body as declared and loaded models by address; `camera`'s
   *  pose too when one is given.
   *  @param camera - A camera to save with the scene, `world.camera` most often. */
  toJSON(camera?: Camera): SavedScene {
    return saveScene(this, camera)
  }
  /** The scene, or the subtree `root`, as a binary glTF 2.0 file (`.glb`) another tool reads back:
   *  the nodes and their poses, each mesh's geometry from its vertex lists (an instanced mesh's
   *  placements as `EXT_mesh_gpu_instancing`), the materials as metal-rough ones with their
   *  `KHR_materials_*` and their pictures as PNG, the lamps as `KHR_lights_punctual`, the cameras,
   *  the clips given (`options.animations`) with their events. `helper` marks are left out. A
   *  loaded model, whose vertices live in GPU pages, is not inlined: its node is written empty with
   *  its manifest address, and it is listed in `skipped` with whatever else glTF cannot hold.
   *  Refused (`MODULE_OFF`) while the glTF export module of the world whose scene this is, or of
   *  the world whose scene holds `root`, is off, before its code is fetched and as it arrives; a
   *  scene of no world exports whatever any world says.
   *  @param root - The subtree to write, placed where the scene shows it; the whole scene unset.
   *  @param options - A camera to write beside it (`world.camera`), the clips to write. */
  async exportGlb(root: Object3D = this, options?: GltfExportOptions): Promise<GlbExport> {
    const refuse = () => refuseGltfExportOff('scene.exportGlb', this, root)
    return (await loadModuleFamily(families.gltfExport, refuse)).exportGlb(root, options)
  }
  /** `exportGlb`'s content as a glTF 2.0 document (`.gltf`) and the bytes of its one buffer, named
   *  `options.bufferUri` (`'scene.bin'` unset): the pictures live in that buffer too. Refused
   *  (`MODULE_OFF`) as `exportGlb` is.
   *  @param root - The subtree to write; the whole scene unset.
   *  @param options - A camera to write beside it, the clips to write, the buffer's address. */
  async exportGltf(root: Object3D = this, options?: GltfExportOptions): Promise<GltfExport> {
    const refuse = () => refuseGltfExportOff('scene.exportGltf', this, root)
    return (await loadModuleFamily(families.gltfExport, refuse)).exportGltf(root, options)
  }
  /** Replaces what the scene holds with a scene `toJSON` saved, its `helper` marks kept;
   *  resolves once its models are loaded. A terrain of what it held is disposed, where a model, a
   *  body or a sound is only taken out: one kept and added again is a disposed terrain — make a
   *  new one (`terrain.create`). Another format or version is refused
   *  (`UNSUPPORTED_SCENE_FORMAT`). Calls made while one is reading run one after the other, in
   *  order, each on what the one before left: two saved scenes never merge. The reader is a family
   *  fetched by the first call (`../saved/read.ts`).
   *  @param json - The saved scene. @param camera - A camera to put where the scene was saved from. */
  fromJSON(json: unknown, camera?: Camera) {
    const read = async () => (await families.sceneRead.load()).readScene(this, json, camera)
    const next = (this.reading ?? Promise.resolve()).then(read, read)
    this.reading = next.catch(() => undefined)
    return next
  }
  /** The last `fromJSON` under way, settled or not: the next one waits for it. */
  declare private reading?: Promise<void>
}
