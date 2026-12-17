# Doors and the hair strands' border

Part of [Modules](../modules.md).

**Doors.** A module is a work border too: code outside reaches it through its doors alone, each
a file of a fixed name at the root of one of the module's folders or of one of their direct
sub-folders. A sub-folder is a part of the module (the physics' `soft/`, `ragdoll/`, `cooked/`,
`session/`…): a part has its own doors, so reading one part moves no other. A door's name deeper
than that is no door. The engine's source reads a module through its `engine.ts` doors alone,
types as values, each name through the narrowest door that holds it (a part's before the root's):
the public face holds every public file of the module, and a program that starts at a scene node
would hold them all through it.

| Door             | What it holds                                                                                                                                     | Who may import it                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`       | The public face: what a page gets (the public indexes re-export it).                                                                              | The packages' public indexes (`sdk-core/src/index.ts`, `sdk-core/src/namedTypes.ts`, `sdk-browser/src/index.ts`), a test or a fixture, and files under `bench/`, `scripts/`, `tests/`; no engine source. |
| `engine.ts`      | What the rest of the engine reads of the module or the part, types included, and nothing more.                                                    | Any file.                                                                                                                                                                                                |
| `kit.fixture.ts` | What tests and tools read beyond those: fixtures, the heavy internals (a session's host, the WebAssembly host), the layouts' words a test writes. | A test or a fixture, and files under `bench/`, `scripts/`, `tests/`; a build generator (`scripts/build/`) for the fixtures it re-exports alone.                                                          |
| `generators.ts`  | What the build's generators read of the module: product values no engine source reads through a door.                                             | Files under `scripts/build/`, their tests included.                                                                                                                                                      |
| `llm.ts`         | The module's face to the LLM kit.                                                                                                                 | Files under `sdk-core/src/llm/`.                                                                                                                                                                         |

`index.ts` and `engine.ts` are light: neither reaches by a static value import, through the
module's files, its code — a file the code families or a worker load on demand, a worker's entry,
a `*Code.ts` file; a type-only import or re-export reaches nothing. Each holds what is read through
it, no more (`check:unused`), and only files the importer's bundle already reaches, so a door moves
no weight: the physics' root `sdk-core/src/physics/engine.ts` holds only the gravity, the water's
density, the world's budget and the layouts' words the physics worker already reads, and the
body's declarations, which stand at the core root until the tree move, have their part's door
(`sdk-core/src/physics/body/engine.ts`). The kit is named as a fixture because it is test code: the
build's `tsconfig*.json`, `knip.production.config.ts`, `check:cycles` and `isTestModule` already
leave `*.fixture.ts` out, so no bundle and no production gate reads it. A build generator writes
product files, which the production gates read: it takes a product value through the module's
`generators.ts` (one at each package's root of the module, re-exporting from its parts), and of a
kit the fixtures alone (`check:module-borders`). `generators.ts` is never bundled, so it need not
be light; an `engine.ts` stands in the core's graph, where a value a generator alone reads would
move a file into the core chunk, so no generator reads one there. The module's code goes
through its code doors: a file `session/host/families.ts` or a worker's entry loads with an
`import()` (or a file beside it), and a `*Code.ts` file — code another family composes, which only a
file the code families load (`api/fieldsCode.ts`) may import statically. Inside, files import each
other directly, never through a door of their own module, which would close a ring through it; a
test inside may test a door. The generated public facade (`packages/sdk/`, written by
`scripts/sdkApi/generate-sdk-facade.ts`) is exempt: it re-exports each public name from the file
that declares it, and no hand writes it. `check:module-borders` holds every module of its table to
these doors (the stats, the physics, the terrain, the particles, the audio, the effects, the
benchmark, the guides, the ambient occlusion — `modules/ambientOcclusion/`, behind the renderer's
pass slots —,
the path tracing — `modules/pathTracing/`, behind them too —, the volumes — `modules/volumes/`,
behind them too —, the decals — `modules/decals/`, behind them too —, the subsurface scattering —
`modules/subsurface/`, behind them too —, the sampled lighting — `modules/sampledLights/`, behind
them too —, the thin water — `modules/water/`, behind them too, its code under `passes/`,
ahead of its descriptor —, the compiler — `compiler/` in the
browser, named in place, where the native build writes its WebAssembly —, the deformation —
`modules/deformation/`, its doors the renderer's `engine.ts`, the core's pass labels
`labels/engine.ts`, the soft bodies' source `soft/engine.ts` and the world's word on its sessions
`world/engine.ts` ([GPU deformation](../gpu-deformation.md)) —, the hair strands — `modules/hair/`,
behind them too, and their file's format and parser `hair/` in the core, named in place (below) —,
the fog —
`modules/fog/` in the browser and in the core, behind them too (below) —, the translucent
light volume — `modules/translucentLightVolume/` in the browser and in the core, behind them too
(below) —, the cube captures — `modules/cubeCaptures/` in the browser and in the core,
behind them too (below) —, the planar reflections — `modules/planarReflections/` in the browser and
in the core, behind them too (below) —, the sorted translucency — `modules/sortedTranslucency/` in the browser and
in the core, behind them too (below) —, the traced reflections — `modules/reflections/` in the
browser and in the core, behind them too (below) —, the light that bounces — `modules/bounce/` in
the browser and in the core, behind them too (below) —, the light profiles —
`modules/lightProfiles/` in the browser and in the core, no row of theirs, their code riding with
the renderer (above) —, the light patterns — `modules/lightPatterns/` in the browser and in
the core, no row of theirs either (above) —, the automatic exposure — `modules/autoExposure/` in
the browser and in the core, behind the pass slots too (above) —, the rect light pictures —
`modules/rectLightPictures/` in the browser and in the core, no row of theirs (above) —, the
displacement — `modules/displacement/` in the browser and in the core, behind the pass slots too,
its shadow maps' part `shadows/` with a door of its own (above) —, the virtual textures —
`modules/virtualTextures/` in the browser and in the core, no row of theirs, their code riding with
the renderer, their barrier, hearing and word parts with doors of their own (above) —, the baked
light — `modules/bakedLight/` in the browser and in the core, no row of its own, its code riding with
the renderer, its file and word parts with doors of their own (above) —, the instruments —
`modules/instruments/` in the browser and in the core, behind the pass slots too, their word part
with a door of its own (above) —, the shadows — `modules/shadows/`, behind the pass slots too, the
displaced relief's chain's part `pagedShadow/` with a door of its own (below) —, the sky — `modules/sky/` in
the browser and in the core, behind the pass slots too, its read side `read/`, its word `world/` and
the clouds' and sky light's parts other families compose, `clouds/` and `skyLight/`, with doors of
their own (below) — the foliage — `modules/foliage/` in the browser and in the core, with `world/` and `life/` doors of its own —, the glTF export — `modules/gltfExport/` in the browser and in the core, with a `world/` door —, the avatar — `modules/avatar/` in the browser and in the core, with `life/` —, the world grid — `modules/worldGrid/` in the browser and in the core, with `world/` and `life/` — and the animation, whose
trees are named in place: `world/animation/`, `world/sequence/` and `world/camera/film/` in the core,
`animation/` and `cinematics/` in the browser); a crossing fails it.

**The hair strands' border.** The grooms drawn strand by strand are the hair module's folders:
their passes, `sdk-browser/src/modules/hair/`, their descriptor, `sdk-core/src/modules/hair/`, and
their file's format and parser, `sdk-core/src/hair/` (`hairStrandsFile.ts`, which the session's
reader, `modules/hair/strandsLoad.ts`, parses the file with inside the module), named in place. Their doors
follow the bundles that read them, so that no door moves a file into a bundle that did not hold it
and none closes a ring: the renderer's, `engine.ts` — their row of the pass slots (`HAIR_SLOT`,
its rule `hairWanted`) and their shadow over the surfaces as the shadow maps' projection calls it
(`hairSurfaceShadow`, lent by their code as it loads) —; the passes' that read a drawn view of them — the shadow maps' marking and projection, the
light that bounces, the sky light's trace, the sampled lighting —, `view/engine.ts`: their tiles,
samples, view block, nodes' bindings, voxels' resources and texts, and the types of a view; the
words of their visibility, `visibility/engine.ts`, which the temporal pass's velocity reads too; a
session's reader of their file, `file/engine.ts`; the ambient occlusion's pass over them,
`skyAo/engine.ts`, which the ambient occlusion's family alone holds; and the debug lines pass every
instrument draws its text with, `debugLines/engine.ts`, which stays the strands' while it draws in
its buffer the boxes their GPU writes (the deep shadows' frusta, the macro groups' and the voxel
nodes' boxes, laid by the strands' own limits); and the core's, `world/engine.ts`: the module's
word on a world's images. A part's files stand at the module's root until the tree move joins them
to its folder. The tests, the engine's shader texts and the strands' GPU
proofs read the rest through the kits (`modules/hair/kit.fixture.ts`, and the file's in the core).
What other features read beside the strands lives with them: the debug views' list of lines and mini
font (`diagnostic/see/debugLines.ts`, `debugFont.ts`), the hair shading model's text every lit
program carries (`lighting/direct/hairBsdfWgsl.ts`), the bind groups kept while their pipeline and
resources stay the same (`gpu/bind/boundGroups.ts`) and the Morton code the volumes' voxel grid
orders its bricks by (`gpu/shader/mortonWgsl.ts`). The read sides of other owners stay theirs: the
shadow maps' passes over the strands (`modules/shadows/pagedShadow/markingPass.ts`,
`projection/hairProjectionPass.ts`), the bounce's marker (`modules/bounce/pool/hairMarker.ts`), the
sky light's trace (`lighting/skyLightTraced/`), the sampled lighting's (`modules/sampledLights/hair*.ts`),
the temporal pass's velocity of the strands (`post/taa/velocity.ts`, `surfaceVelocityWgsl.ts`) and
the settings' contracts (`sdk-core/src/contracts/hairStrands*.ts`).

Their passes are drawn behind a row of the renderer's pass slots: their code is the `hair` family
(`modules/hair/hairCode.ts`) — their scene, views, visibility, lighting, composition, shadow over
the surfaces and debug views, and their programs —, fetched by the first image of a session whose
cache carries strands (`EngineContext.hairStrandsFile`) while their module runs and they are on
(`hairStrands`; `hairWanted`, the one rule of the row and the code), so the renderer's chunk holds
none of it (`scripts/build/not-in-renderer.ts`) but the row, its rule, the lent call and the read
side above. Their visibility is encoded once the tone table is baked (`afterToneTable`), their light
once the sky lit by rays is added (`afterSkyTraced`), their composition before the translucent
layers or after them as `hairStrandsComposition` says (`beforeLayers`, `afterLayers`) and their debug
views over the composed image (`overImage`, under the sampled lighting's), where the renderer called
them before they moved; a quiet view is drawn again while a debug view shows them (the row's
`hairDebug` term, the code's `drawsAgain`). While the code is absent no strand is drawn, shadowed
nor laid, and nothing of them is read: the image is the one drawn while their file is still read.
What the code holds is given back through the pass slots: a view parked or let go gives back its
share (`releaseHairView`), and the stop (`Engine.releasePassSlot`) and a session's close give back
every view's and the scene's (`stopHairStrands`, the file let go with them), retired with the
image that may still name
them. The temporal pass's patch of the strands' velocity — its three programs, the layout of the
strands' group and its rule (`post/taa/velocity.ts`) — is made only where the code asks it, at the
frame's entry of an image that may draw strands (`PassSlotCode.ask`, `askStrandsVelocity`), or
where an image patches them: a page that draws none compiles none of it, and one that draws them
has it made for their first image, as before.
