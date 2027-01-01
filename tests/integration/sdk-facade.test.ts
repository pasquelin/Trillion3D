import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import * as common from '../../packages/sdk/index.ts'
import * as core from '../../packages/sdk-core/src/index.ts'
import * as browser from '../../packages/sdk/browser.ts'
import * as browserLegacy from '../../packages/sdk-browser/src/index.ts'
import { apiInventory } from '../../scripts/sdkApi/sdk-api-inventory.ts'

test('the facade keeps canonical binding identity across environments', () => {
  assert.equal(common.LOD_QUALITY, core.LOD_QUALITY)
  assert.equal(browser.LOD_QUALITY, core.LOD_QUALITY)
  assert.equal(browser.createWorld, browserLegacy.createWorld)
})

test('importing each facade starts no browser resource or native process', () => {
  for (const entry of ['index.ts', 'browser.ts', 'node.mts']) {
    const url = new URL(`../../packages/sdk/${entry}`, import.meta.url).href
    const probe = `
      import childProcess from 'node:child_process';
      import { syncBuiltinESMExports } from 'node:module';
      const forbidden = (name) => () => { throw new Error('Import initialized ' + name); };
      for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'])
        childProcess[name] = forbidden(name);
      syncBuiltinESMExports();
      for (const name of ['Worker', 'SharedWorker', 'OffscreenCanvas', 'AudioContext'])
        globalThis[name] = function () { throw new Error('Import constructed ' + name); };
      globalThis.window = undefined;
      for (const name of ['document', 'navigator'])
        Object.defineProperty(globalThis, name, { configurable: true, get: forbidden(name) });
      globalThis.requestAnimationFrame = forbidden('requestAnimationFrame');
      globalThis.fetch = forbidden('fetch');
      await import(${JSON.stringify(url)});
    `
    execFileSync(
      process.execPath,
      ['--experimental-strip-types', '--input-type=module', '-e', probe],
      {
        timeout: 30_000,
        stdio: 'pipe',
      },
    )
  }
})

interface InventoryEntry {
  name: string
  kind: string
  disposition?: string
  bindingIdentity: string
  currentEntryPoints: string[]
}
interface Inventory {
  exports: InventoryEntry[]
  collisions: unknown[]
  shadowed: { name: string }[]
}

test('generated inventory and explicit facade files are current', async () => {
  const inventory: Inventory = apiInventory()
  // 892 exports: the public API holds neither WGSL text (the shaders' maths library declares
  // it), a shadow atlas, a CPU transport, Hi-Z oracles, a CPU Hi-Z pyramid, a hierarchy batch, example-only helpers, the world
  // roots' object record no reader takes, nor the removed graphics path's renderer, CPU page
  // decoding and comparison layout; it holds the names the public signatures carry: EvictionOrder,
  // PageHome, PageHomes, QualityResolution, TextureLevelAddress, TextureLevelStore,
  // WorldQualityOptions, ModelScene, HairGroupOption (a group of `hairGroups`) and the documented settings of `world.controls`
  // (ControlSettings, CharacterSettings); the sources a session draws and their association
  // (DrawSource, DrawRanks, DrawAssociations) and the row a parent composes (PlacementLink); and the
  // page cache a streamer reads through,
  // `createPageCache` with its contract (PageCache, CacheSession, ReadRange, RangeAsk, ByteMeter);
  // it holds no CPU character capsule (Capsule, CapsuleContact, CapsulePush, TriangleTree,
  // CharacterCollision, TriangleCollision): Jolt is the one character body; and the frustum's
  // `FAR_PLANE_SLOT`, the slot a culling reader tests the far plane at. It holds no compute-path
  // governor either: the batches run their WebAssembly kernels alone, and no JavaScript twin of the
  // two (boxTransformBatch, multiplyMatrix4Batch, boxTransformUnionBatch) stands beside them; nor a
  // second page source beside the streaming (httpPageSource): `page.httpSource` reads through a
  // streamer. The bounce publishes its
  // frame metrics (BounceFrameMetrics), its most probes queued an image (BOUNCE_PROBE_QUEUE) and the queue a budget
  // asks with the update speed's range it is scaled within (probeQueueFor, BOUNCE_BUDGET_SPEED_RANGE); the reflections publish theirs (ReflectionFrameMetrics, ReflectionSceneEnded); no time servo (createProxyBudget) nor world-sized cascades
  // (createBounceCascades) stand beside it. A mesh wears the one surface record its material declared
  // (PageSurface, its SurfaceFamily, its three parts VisMaterial, SurfaceFacts and Releasable, and declareSurface with its SurfaceDeclaration to make one), which holds the core's texture record: the host surface and
  // texture copies (GraphSurface, GraphTexture, HostMaterial, HostTexture), the host's side word
  // (materialSide) and the texture's own colour-space word (TextureColorSpace, now the world's
  // ColorSpace, public in the common entry too) are gone; the compiler's filter words (TableFilter)
  // the table texture carries are named, beside the one table of their engine filters
  // (TABLE_FILTERS). The material kinds' default
  // exponent and index of refraction are engine values, never public. No standalone CPU `raycast`
  // stands beside `world.raycast`, which the GPU ray query answers; its `Intersection` stays public.
  // No CPU batch loop the engine never runs (invertMatrix4Batch, normalMatrix3Batch,
  // decomposeMatrix4Batch, srgbToLinearBatch, linearToSrgbBatch), no normal-cone test where the
  // cut tests none (boxConeRejects, coneRejects, CONE_LENGTH_RATIO, CONE_ORTHO_EPS), no full
  // impostor walk beside the watch (planImpostors, ImpostorCard,
  // ImpostorPlan); the compile job's scopes are one public table (ASSET_SCOPES). The baked mesh a
  // section's lookup returns (BakedEntry) and the frame, prime and budget a partition's cells take
  // (CellFrameIo, CellPrimeIo, CellBudget) are named where the public signatures carry them. The
  // stream's addresses are public (geometryPageAddress, streamBundleAddress) with the geometry file
  // the manifest names (GeometryFile); the world roots' page record (WorldRootsPage) is gone. A
  // world's views are public (ViewOptions, ViewRect, ViewFrameInfo, WorldView, ViewFrameMetrics).
  // A frame's inspection is public (FrameInspection, InspectedCamera, InspectedClusters,
  // InspectedShadowMap, InspectedReflections, InspectedLight, CLUSTER_STATE). The ray through a
  // canvas point, as `world.raycast` and the move handles aim it, is public (canvasRay).
  // The temporal anti-aliasing option `world.temporalAntialiasing` and `WorldOptions` take
  // (TemporalAntialiasingOption), and the texture cache and world cells the engine's signatures
  // carry (TextureCache, WorldCells), are named. The compile job's settings each have their
  // resolver and the types it takes and gives: the mesh build (resolveMeshBuild, MeshBuildOption,
  // MeshBuildRule, MeshBuildSettings), the object settings (resolveObjectSettings, ObjectRule,
  // DrawDistanceSettings, ObjectSettings, ObjectSettingsOption, SkinnedInstanceOption,
  // SkinnedInstanceSettings) and the partition's grid, grids and scheme (resolvePartitionGrid,
  // resolvePartitionGrids, resolvePartitionScheme, PartitionGridEntry, PartitionGridOption,
  // PartitionGridSettings, PartitionGridsOption, PartitionSchemeOption); the scene's animation banks name their
  // descriptor (AnimationBanksDescriptor) and a cell's actor its warm-up (ActorWarmth). The types
  // the signatures of those carry are named too: a mesh's bank track and what it holds
  // (AnimationBanks, BankBake, BankClock, BankItem, BankTrack, DecodedBanks), the setting rules the
  // run-time options are resolved by (RulesByField, SettingOptions, SettingRange, SettingValues), the
  // pool's page units, roots and growth (PageUnit, PageUnitsOf, RootSlots, GrownPages) in the
  // browser condition, and the wire forms the compile job's options are written in (HlodWire,
  // HlodExpertOf, HlodSimpleOf, HlodMatchOf, HlodWireMatch, HlodWirePattern, HlodApproximation,
  // HlodSimplifySettings, HlodMeshBuildWire, MaterialSettingsWire, MeshBuildSettingsWire,
  // MeshBuildWire, MeshInputSettingsWire, MeshVoxelSettingsWire, ObjectSettingsJobWire,
  // ObjectSettingsWire, DrawDistanceWire, SkinnedInstanceWire, PartitionGridSettingsWire,
  // PartitionGridsWire, PartitionGridWire, PartitionHlodGrid, NameMatch, NamePattern) in the node
  // condition. Seven names
  // left the code with their mechanisms, and so the API: the HLOD's simple form has no quality any
  // more (HLOD_QUALITIES, HlodQuality), and the partition audit, the occlusion and world frame
  // metrics, the primitives' quantization and the adaptive pixel error are gone (PartitionAudit,
  // OcclusionFrameMetrics, WorldFrameMetrics, PrimitiveQuantization, adaptivePixelError). The
  // scene's sky, height fog and exposure carry their own names (SceneAtmosphere, ResolvedAtmosphere,
  // SceneOzoneLayer, SceneHeightFog, SceneFogDirectional, SceneExposure), and the bloom its
  // levels (BloomLevelOptions, BloomTint, ResolvedBloomLevel). The module manager and descriptor
  // are public (createModuleManager, ModuleHooks, ModuleManager, defineModule, mergeModuleParts,
  // resolveModuleOption, ModuleDecision, ModuleDescriptor, ModuleOption, ModulePartFields,
  // ModuleParts, ModuleReason, ModuleState). The atmosphere's second light is
  // named by its two indices (ATMOSPHERE_SUN_INDICES, AtmosphereSunIndex), the sun's shadows by
  // their rules, their options and the distance a light names (SHADOW_RULES, ShadowOptions,
  // ShadowDistanceOption, SHADOW_DISTANCE_DEFAULT). The motion blur
  // (MotionBlur, MotionBlurOptions, ResolvedMotionBlur) and the view probes' frame metrics
  // (ViewProbeFrameMetrics) leave with the barrels of their families. The pool of probes is on
  // the GPU, and the four names of its CPU twin with it (createProbePool, ProbePool, ProbeEmit, TableEmit).
  // The cutout review and its sheet (CutoutModel, CutoutReviewOptions, CutoutReviewSummary,
  // reviewCutouts, CUTOUT_SHEET_FILE, CUTOUT_SHEET_VERSION), the HLOD groups (HlodGroup, HlodMatch) and
  // the report of the tables' growth (TableGrowthReport) left with their mechanisms; the translucent
  // lighting names (litFrom, LitFrom), the lights' shadow options
  // (LIGHT_SHADOW_RULES, LightShadowOptions) and the lights' contact shadow rules, options and parameters
  // (LIGHT_CONTACT_SHADOW_RULES, LightContactShadowOptions, LightContactShadowParameters; ContactShadowView, the view's settings the store folds them with), the metrics of the ambient occlusion, the tone table and
  // the surface atlas (AmbientOcclusionFrameMetrics, ToneTableFrameMetrics, SurfaceAtlasFrameMetrics)
  // are public. The names a public signature hands a caller are public too: the fog's cube map,
  // second layer, sky light scattering and volume (SceneFogCubemap, SceneSecondLayer,
  // SceneSkyLightScattering, SceneVolumetricFog), a displacement (DisplacementWire,
  // SurfaceDisplacement), the clip planes, the collision options, the exposure curve's parts, the
  // material graph's nodes, pins and options, the view set, the light's cloud shadow and shaft
  // parameters, the world's image and scene settings, and the compiler job's mesh, lightmap and
  // displacement wire forms. The particle emitters (ParticleHandle, ParticleEmitterSpec,
  // ParticleSpawn, ParticleRange, ParticleBlend) the character modes (CharacterMode) and body facing (BodyFacing) are public too.
  // So are the names the material and texture signatures hand a caller: the shading model
  // (MaterialShadingModel), the subsurface profile and its implementation (SubsurfaceProfile,
  // SubsurfaceImplementation) and a texel's kind (TexelKind). The second description of the
  // engine's own objects as a host library's shapes left with that layer (HostAttribute,
  // HostAttributes, HostBox, HostColour, HostDisposable, HostMaterials, HostMesh, HostNodeMatrix,
  // HostRotation, HostScene, HostVector, ControlVector); the camera a view is drawn from is the core's
  // (ViewCamera, for HostCamera), and the meshes a page draws and the colour a surface declares are
  // named in the engine's words (PageMesh, PageMaterials, SurfaceColour). The shadows' viewpoint
  // (ShadowViewpoint) left with the CPU streaming invalidations. The names the object and light signatures hand a caller are public
  // too: an object's body shadow body (ShadowCapsuleBody), the cubemap a sky light is lit by (SkyLightCubemap) and the options of a
  // sparse volume sample (SparseVolumeSampleOptions), with the pin and the wire that signature names (Pin, Wire).
  // The material blend list (Blendables, ChainedBlendable, WeightedBlendable), the packed page
  // address, the shadow and volume grid views, the simple lights' entry and the toon profile's
  // types are public too, as are the ones the facades' signatures still named without exporting:
  // Filter, Wrap, XYLike, XYZLike and Vector2 (already counted from the browser entry, now core's
  // too), RayTracingTree and its RayTracingDeformation, RectAtlasSlot, SceneFogScreenSpaceScattering, the material closures'
  // ClosureNode and Operand, and the water body's WaterBodyOptions, SavedWaterBody,
  // WaterExclusionMode and WaterExclusionVolume (browser only, as Object3D is).
  // Why each image was drawn or held is public: its verdicts (FRAME_VERDICTS, FrameVerdict, in the
  // common entry) and its reader's records (WhyHandle, WhyWindow, WhyImage, WhyCountsByName,
  // WhyProgress, WhyViewRole, browser only). So is the frame's time its reader reads, in the common
  // entry (TimeHandle, TimeOptions, TimeWindow, TimeStat, TimeImage, FrameWindow, FrameExplained,
  // FrameBound, GpuTimeWindow, GpuStageTime), and the verdicts that drew no image
  // (HELD_FRAME_VERDICTS). Each view mode names its group in the view list (DiagnosticGroup, in the
  // common entry). The model compiler in the page is public in the browser entry:
  // `prepareInBrowser`, its default memory (BROWSER_RAM_BUDGET_MB) and its shapes (BrowserSource,
  // BrowserPrepareOptions, BrowserCompilation). So is a source's node list, on a machine and in the
  // page (listNodes, ListNodesOptions, listNodesInBrowser, BrowserListOptions, CompiledNode,
  // CompiledNodeList), with the settings each node compiles with (CompiledNodeSettings).
  // A grid of HLOD layers' own is named by its shape on a machine (PartitionHlodLayerGrid), and
  // the instanced mesh `object.instanced` makes is public in the browser entry (InstancedMesh), as
  // are the copies of a compiled model `object.instances` makes (ModelInstances) and their shared
  // placements and options (InstancePlacements, InstancedModel, InstancesOptions); so are the
  // shapes a loaded model's `skeleton` and `materials` hand (ModelBone, ModelSkeleton, ModelSkin,
  // ModelMaterialSlot), exported by the world's index since the facade stopped naming them by hand.
  // A scene written as glTF (`scene.exportGlb`, `scene.exportGltf`) names its results, options and
  // skips (GlbExport, GltfExport, GltfExportOptions, GltfSkipped, GltfSkipReason) and the document
  // it hands (GltfDocument, GltfNode, GltfMesh, GltfPrimitive, GltfAccessor, GltfImage), browser
  // only. The character's settings name its arm camera and the input a game hands it in place of
  // the keys (CharacterArmSettings, CharacterControlInput), browser only.
  // The page's `material` checks and costs a graph by the calls it adds to the matter's
  // (GraphCalls, GraphBudget, GraphCost, GraphStageCost, GraphProblem, GraphReadingOptions), and
  // the blend a graph is read under, the two composited modes beside the alpha modes
  // (GraphBlend), browser only. A material's instance, a graph's material parts and parameter
  // collections are public (GraphInstance, MaterialInstance, MaterialPart, FunctionData,
  // FunctionInputOptions, FunctionInputType, FunctionOutput, ParameterCollection, CollectionValue),
  // and a node's preview names its options and its pixels (GraphNodePreviewOptions,
  // GraphNodePreview). The guides an object adds and the transform handles' colours name their
  // options (GuideAddOptions, TransformColours), and the HLOD cell a hit lies in, the one a world's
  // diagnostic describes and the one a partition's frame shows are named (HlodHit, HlodCellInfo,
  // HlodCellView), browser only. The browser condition names every type `prepare`'s options, events
  // and result carry, `prepareInBrowser` taking `prepare`'s options: one list both conditions
  // export (`contracts/prepareTypes.ts`), which adds no row, the node condition's own already
  // counted. The LLM kit is counted under its own entry (`trillion3d/llm`); it describes the
  // structured fields of a body and of an object for the forms that draw them
  // (STRUCTURED_FIELDS_SCHEMA), and the world's options, its settings, the sky and the material
  // graph (WORLD_OPTIONS_SCHEMA, WORLD_SETTINGS_SCHEMA, WorldSettingSchema, SKY_SCHEMA,
  // MATERIAL_GRAPH_SCHEMA, MaterialGraphSchema, MaterialNodeSchema, MaterialOutputSchema), a
  // ragdoll's asset and controls (RAGDOLL_SCHEMA), and the default of every field a form draws of a
  // material, a light, a camera, a mesh, a spline mesh, a body, the physics world, a sound and its
  // settings, an audio volume, the listener and a character, per kind, with each field's schema
  // (OBJECT_DEFAULTS_SCHEMA, ObjectDefaultsSchema, ObjectDefault, ObjectDefaultsType,
  // ObjectFieldSchema, JsonValue), a world option's place (WORLD_OPTION_PLACES, WorldOptionPlace).
  // A model's ragdoll names its asset, parts, joints, roles and modes, in both conditions
  // (RagdollAsset, RagdollPart, RagdollJoint, RagdollRole, RagdollVector, RagdollMode), and the
  // ragdoll, its parts' controls, options, events, reflexes, get-up clips, guides' colours and the
  // page's `ragdoll`, browser only (Ragdoll, RagdollPartControl, RagdollOptions, RagdollEvent,
  // RagdollReflexes, RagdollGetUpClips, RagdollHelperColours, RagdollGuides, RagdollPick,
  // RagdollPickKind, ragdoll, RagdollCalls, RagdollProblem, RagdollFitOptions,
  // RagdollPartFitOptions; LLM kit: checkRagdollAsset). So is a spline mesh: `object` adds
  // `splineMesh` (SplineCalls, SplineMesh, SplinePoint, SplineAxis, SplineGround, SplineMeshOptions).
  // So are the sequence player and the film camera, browser only: the page's `animation` adds `sequence`
  // and `curve` (SequenceCalls), its `camera` adds `cine` (CineCalls), and they name a sequence,
  // its settings, tracks, sections, events, sound voice, mixer, action and view (Sequence,
  // SequenceSpec, SequenceTrack, PropertyBinding, Completion, NumberTrack, BoolTrack, EnumTrack,
  // ColorTrack, AxisCurves, TransformTrack, EventTrack, SequenceEventKey, SequenceEventRepeater,
  // SequenceEventListener, AudioTrack, AudioSection, SequenceSoundVoice, AnimationTrack,
  // AnimationSection, SequenceMixer, SequenceAction, CameraCutTrack, CameraCutSection,
  // SequenceView, and a particle effect's track: ParticlesTrack, SequenceParticleEffect), a curve's
  // keys and steps (CurveKey, CurveSpec, Extrapolation, KeyInterpolation, KeyTangentMode,
  // KeyWeightMode, StepKey, StepSpec, SequenceCurve) and the lens (FilmCamera, FilmCameraOptions,
  // CineLensField, FocusMethod); the LLM kit their schemas (SEQUENCE_SCHEMA, FILM_CAMERA_SCHEMA).
  // A particle emitter names its pool's spec and its modules (ParticlePoolSpec, ParticleShape and
  // its six, ParticleBirth, ParticleFlipbook, ParticleRibbon, ParticleMeshDraw, ParticleOverLife,
  // ParticleKey, ParticleColorKey, ParticleForces, ParticleWind, ParticleCurlNoise, ParticleVortex,
  // ParticleAttractor, ParticleKillVolume, ParticleCulling, ParticleQualityShare, ParticleVector,
  // ParticleCollision, ParticleColor), and the LLM kit its schema (PARTICLE_EMITTER_SCHEMA).
  // A world's sound names its nodes (Sound*, AudioVolume), their settings (NaturalFalloff,
  // ConcurrencyRule among them) and its listener (WorldListener, TracePoint); the world its clock (WorldClock); browser only.
  // The pivot gestures (PivotGestures, GestureChord); a model's cell (ModelCell, browser only); a
  // job's `ragdoll` (RagdollOption, RagdollWire); a guide's shape (GuideShapeHandle); MeshEdges*.
  // The terrain is its `create`, `grass` and eleven types, browser only (terrain, Terrain, TerrainOptions,
  // TerrainGrid, TerrainRegion, TerrainStreamingEvent, TerrainLayer, TerrainPhysicalMaterial, TerrainSurface,
  // TerrainGrass, TerrainGrassOptions, GrassVariety), a variety's live changes and defaults (GrassBladesChanges,
  // GrassBladeDefaults, GrassModelDefaults), what a pusher takes (PusherOptions): its code and its grass's families of their own. A body's height field names its shape and the
  // region a write sends again (PhysicsHeightField, HeightFieldRegion, HeightFieldWritten). A saved
  // scene's terrain (SavedTerrain), browser only. A joined object's brand (JoinedObject). An IES
  // profile read (LightProfile); the placed nodes the session draws objects of its own for
  // (PlacedObject, PlanarReflection, CubeCapture, FogSphere, DensityVolume) and their four *Settings
  // (DensityVolumeSettings the last).
  // By name: the fields' loader, browser only (fields, Fields), and their types (KnownName,
  // FieldTarget, WorldSettingsByName, SettingField, SettingFieldOption, SettingFieldValue,
  // PhysicsByName, PhysicsFieldInput, PhysicsFieldValue, FieldOwner, FieldOwnerOf, FieldName,
  // FieldInput, FieldValue). The reference mode (ExactMode, ReferenceOptions). headless, Headless.
  assert.equal(inventory.exports.length, 1476) // + the cache whose meshes' light a session follows (MeshFile, browser only), + what a page cache's range store answers (RangeAnswer, RangeStore, browser only), + the one load priority scale (LOAD_PRIORITY, LoadPriority, LoadPriorityWord), + where a character's body faces (BodyFacing), + where a guide is drawn (GuideLayer, `GuideLines`, browser only), + what an object asks of the grass under it (GrassUnder, `Object3D.grassUnder`), + what a grass's pusher takes (PusherOptions, `TerrainGrass.addPusher`, browser only), + a grass variety's live changes and defaults (3: GrassBladesChanges, GrassBladeDefaults, GrassModelDefaults, browser only), + why an image asked was not drawn (NOT_DRAWN_REASONS, NotDrawnReason), + the run-time assembly an object is placed in (AssemblyOf, `world.diagnostic.assemblyOf`, browser only), + the mesh standing in for a placement (StandIn, StandInSeat, `PlacementRows.standIns`, browser only), + the two cache formats read from before the rename (PREVIOUS_FORMAT_VERSION, PREVIOUS_CLUSTERED_BLEND_FORMAT_VERSION), + the ragdoll catalogue type (RagdollCatalogue), what of the settings a module is a switch over (ModuleSwitches), + the reference mode (2), Avatar*, ArmCameraSettings, ARM_CAMERA_SCHEMA, the headless worlds' loader (2), what each vehicle kind never reads (2), a field's unit (SettingUnit), the budget's bounds (PHYSICS_BUDGET_RULES), a saved node set aside (SavedAside), what of a model collides (ModelCollides), ModelImage, a world's partition (21: WorldGrid, PartitionSource*, StreamingGrid, StreamingSource*, PartitionGrid*, StreamingCell*, PartitionFeed, SourceRecord, SourceView, CellTold), the world's clock, MATERIAL_READS, materialBlend and their types (8), VectorNoiseOptions, NoiseFunction, VectorNoiseFunction, a job's graph materials (GraphMaterial, GraphTextureFile), the named types signatures read (namedTypes.ts, 54) and TexelFormat, HELD_EMPTY_VERDICTS, DEVICE_ANSWERS, DeviceAnswer, a ragdoll's catalogue, acts and tuning with the closed lists and types their rows name (66: RAGDOLL_BEHAVIOURS, RAGDOLL_ACTS, RAGDOLL_TUNING, RagdollBehaviour, RagdollActOptions, RagdollTuningPatch among them), a joint's end on a part (JointEnd, JointPart), a clip's events and the glTF animations and warnings beside them (5: ClipEvent, GltfAnimation, GltfBoundClip, CompilerWarning, TablesWarning), the terrain's grass (3), a model's capture options and its surface's queries (6), a guide's hit (GuideIntersection), the world's raycast (WorldRaycast), the named types signatures read since (GraphWrap, PartitionGridField, PartitionSourceField), a ragdoll's staging (10: RAGDOLL_STAGING, stagingValues, RagdollStaged, RagdollStageOptions, RagdollStageWorld, RagdollBodyMeasures, RagdollJointPose, RagdollStagingGroup, RagdollStagingPatch, RagdollStagingValues), withModuleData, the LLM kit's BLOOM_SCHEMA and RAGDOLL_TUNING_DOCS, and the Node entry's partition scheme and graph wires (5: PartitionScheme, FrozenNodeWire, GraphBakeWire, GraphTextureWire, GraphVariantWire), a vehicle's spec by its parts and a wheel's state (12: VehicleAntiRollBar, VehicleChassisSpec, VehicleDifferential, VehicleDrivelineSpec, VehicleDrivingSpec, VehicleLeanSpec, VehicleTrackSpec, VehicleCurve, VehicleVector, VehicleWheelsSpec, WheelSpec, VehicleWheelState), a module as an editor lists it (ModuleInfo, `world.modules.list()`, browser only), and three types public signatures named while no facade exported them (AudioLife, `WorldListener._life`; HomeHole, `PageHomes.holes`; ImageSequences, `world.diagnostic.sequences()`; browser only), and the geometry pool's sizes and counters its `stats()` writes into one record (PageCacheStats, browser only), and what a vehicle's tyres mark the ground with (VehicleMarksOptions, `VehicleSpec.marks`, browser only), and the LLM kit's bound of each list of a vehicle's spec (VEHICLE_LIST_LIMITS), and a contact listener's least impulse (ContactListenOptions, `physics.on('contact', …, { leastImpulse })`) and a vehicle's sound (VehicleSoundOptions, `VehicleSpec.sound`), and a world's loading (WorldLoading, WorldLoadingStep, WorldLoadingFault, LOADING_WORDS, LoadingIndicatorOptions, `world.loading`, browser only), and the loading indicator's words a page gives all its worlds (setLoadingWords, LoadingWords, browser only), and a model compiled in the page as `scene.load` takes it (CompiledInPage, browser only), and the verdicts of a frame that put a new image on the canvas (SHOWN_FRAME_VERDICTS), and what a loader's read takes (LoaderReadOptions, its `signal`, browser only), and the engine prepared before any world (prepareEngine, EnginePreparation, browser only), and a session the world replaced under a camera path (PathReopen, `PathRun.reopens`, browser only), + why the world opened a session again, which a camera path reports (ReopenCause, browser only), + the verdicts of a frame that drew the canvas (CANVAS_FRAME_VERDICTS), + the guides' ground grid, its look, its handle and its options (GUIDE_GRID_LOOK, GuideGridLook, GuideGridLookInput, GuideGridHandle, GuideGridOptions)
  assert.deepEqual(inventory.collisions, [])
  // The page words of the world families shadow the engine contracts of the same name in the
  // browser condition; the inventory names every such pair (the lighting scene's `Scene` left with
  // the CPU transport experiment).
  assert.deepEqual(
    inventory.shadowed.map((entry) => entry.name),
    ['CameraPose', 'Material', 'Primitive', 'Side', 'Texture'],
  )
  assert.ok(inventory.exports.every((entry) => !entry.bindingIdentity.includes(process.cwd())))
  assert.ok(inventory.exports.every((entry) => !entry.bindingIdentity.includes('file://')))
  assert.ok(
    inventory.exports.some(
      (entry) => entry.name === 'sideOf' && entry.disposition === 'newly exposed',
    ),
  )
  for (const name of ['openMeasuredWorld', 'MeasuredWorld', 'MeasuredWorldOptions'])
    assert.ok(
      !inventory.exports.some((row) => row.name === name),
      `${name} belongs to the measurement entry, not the package`,
    )
  // The world's side of a joint, typed on its member: no page names it.
  assert.ok(!inventory.exports.some((row) => row.name === 'JointHost'), 'JointHost is internal')
  for (const [name, entryPoint] of [
    ['CameraPose', 'trillion3d (common)'],
    ['CameraPose', 'trillion3d (browser condition)'],
    ['JobSnapshot', 'trillion3d (common)'],
    ['World', 'trillion3d (browser condition)'],
    ['WorldOptions', 'trillion3d (browser condition)'],
    ['CompilationJob', 'trillion3d (node condition)'],
    ['CompilationResult', 'trillion3d (node condition)'],
    ['PrepareOptions', 'trillion3d (node condition)'],
  ]) {
    const entry = inventory.exports.find(
      (row) => row.name === name && row.currentEntryPoints.includes(entryPoint),
    )
    assert.ok(entry, `${name} must remain reachable from ${entryPoint}`)
    assert.equal(entry.kind, 'type', `${name} must remain a named public type`)
  }
})
