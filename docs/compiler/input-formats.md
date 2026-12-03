# Input formats

The compiler accepts what marketplaces deliver (FAB, Unity Asset Store, Quixel, Sketchfab) without
third-party tools. Fidelity first: no loss added without a measured bound, no lossy format
re-encoded, sources never modified nor written beside. No proprietary format is read without an
established legal reading (this page is not legal advice): each reader is written in this
repository, its dependencies' licenses kept, no editor code or SDK reused, no protection bypassed.
An unknown or ambiguous source is refused with the list of accepted formats. A USD source is read
inside its own folder: a layer it names outside that folder, or anything that is not an ordinary
file there, is left out (a reference or payload counted as `usd-composition-invalid`). A Unity
document carrying a YAML anchor or alias, which Unity never writes, is unreadable.

| Format | Driver | Reader and condition | Dropped, counted by code |
| - | - | - | - |
| glTF / GLB | `gltf` | Khronos standard; Draco and meshopt decoded | Nodes outside the rendered scene; quantized positions refused |
| FBX | `fbx` | MIT ufbx, pinned, never the Autodesk SDK | Cameras, area lights, procedural textures, UV transforms |
| OBJ / MTL | `obj` | Published specification, through ufbx ([fixture](../../tests/fixtures/formats/README.md#obj)) | MTL `Tr`, `illum`, `-o`, `-s`, `-bm` |
| USD / USDA / USDC | `usd` | AOUSD, TOST 1.0; `openusd` crate, pure Rust | Non-punctual lights, animation (one value kept) |
| USDZ | `usdz` | Stored, aligned ZIP container | As USD |
| Alembic | `alembic` | Open, BSD-3; Ogawa reader written here | All but static geometry |
| `.blend` | `blend` | Documented SDNA, no GPL imposed; reader written here | All but Blender 2.8–5.x meshes, UVs, instances, Principled BSDF |
| Maya ASCII | `ma` | Public MEL command docs; no script executed | Commands outside the read subset |
| Unity `.unity`, `.prefab`, `.mat`, `.meta` | `unity` | Documented YAML subset; data only | Scripts |
| World `.t3dworld` | `world` | JSON written here; each actor's model read by its own driver | Loaded at best, what does not read told: models' bodies (`KHR_physics_rigid_bodies`), pointer channels, cameras |
| `.unitypackage`, ZIP | `unitypackage`, `zip` | tar.gz and ZIP; each file keeps its license | Encrypted archives refused |
| PNG, JPEG, TGA, TIFF, BMP, GIF | one each | Open specifications | Animated GIF, BMP masks above 8 bits |
| OpenEXR, Radiance HDR | `exr`, `hdr` | BSD-3 `exr` crate; HDR reader written here; held in half-float | As a metal-roughness, normal, occlusion or height map |
| PSD / PSB | `psd` | Adobe's published specification | Layers: the flattened composite only |
| DDS, KTX2 | `dds`, `ktx2` | Documented containers; `basisu` Apache-2 | Undeclared codecs, KTX 1.0 |
| WebP | `webp` | Pure Rust `image-webp`, libwebp patent license | Lossy streams, animation |

Not read: `.uasset` / `.umap`, `.max`, `.mb`, native SpeedTree, Substance `.sbsar`, CAD (`.step`,
`.3dm`), point clouds, HEIC. Export to one of the formats above.

## World files

A world (`.t3dworld`) places models as actors, and compiles as one model: its cells, its HLOD and
its partition built over all of them (`hlod`, `partitionGrids`, `objectSettings`, as for any model).
Given as the source file, or as the folder whose top holds it (the models under it are read
through it, never compiled as sources of their own).

```json
{ "format": "trillion3d-world-1",
  "actors": [
    { "id": "chair-1", "source": "Models/Chair/chair.glb",
      "translation": [5, 0, 0], "rotation": [0, 0, 0, 1], "scale": [1, 1, 1],
      "settings": { "hlod": "Far", "spatiallyLoaded": true, "hlodInclude": true } } ] }
```

- `id`: a text, unique; `source`: a model file under the world's folder, in any format above but a
  world or a Unity scene (each places models: they would place each other); `matrix` (16 numbers)
  or `translation`, `rotation` (x, y, z, w), `scale`.
- `settings`: the HLOD layer under `hlod`, then the object settings by their `objectSettings` names
  (`spatiallyLoaded`, `drawDistance`, `runtimeGrid`, `farField`, `hlodInclude`, `hlodInstance`,
  `skinnedInstance`), checked when the world is read. A job's `objectSettings`, its rules and its
  scene-wide settings, win over them. The layer is every poured node's `extras.actorLayer`, over
  their own marks and under the job's `hlod.assign` rules: the partition places it where an object
  can stand in a layer (still, shown, an instanced skinned one whose mobility and frame hold it
  still), never telling a node that moves; it names nothing in a job naming no HLOD, and a layer
  the job does not name is dropped, its nodes taking the layer the rest gives them, told once
  (`world-actor-setting-dropped`, naming the actor's `settings.hlod`).
- A model placed by several actors is read once, its meshes shared, a file reached by two spellings
  or a link under the folder among them. A null setting is none: it hides no node's own value. Its whole hierarchy is copied
  under a node named by the actor's id; every node an actor pours carries `extras.actor`, its id,
  and its settings. A rule names an actor by `{"extras": {"actor": "chair-1"}}`, a node of a placed
  model by that and its name (`{"node": "Chair", "extras": {"actor": "chair-1"}}`): two models that
  each hold a `Chair` never mix. At run time the actor is the node named by its id, a hit's node
  under it.
- A model's geometry comes in metres from its driver. Its skins, clips, morphs, instances
  (`EXT_mesh_gpu_instancing`) and strands come with it, once per actor, naming the actor's own
  nodes: up close the object moves as itself; far away a skinned one stands in its layer when it
  is instanced (`skinnedInstance`) with a static or stationary mobility and no clip moves its skin's
  frame, others moving stay drawn by their cell. The clip an instance chooses in its actor's
  settings (or its model's node) by rank among its model's is its actor's own copy; by name, the
  first of that name that moves its skin's chain, the actor's own copy, as no other actor's clip
  moves its nodes. A rank or a name its model does not have, where a node of the model draws
  through a skin, is not followed, told (`world-actor-setting-dropped`, naming the actor's setting
  or the node's own), where the compile alone refuses it; on another node a rank naming no copy of
  the actor's is taken out. A job's `objectSettings` rank the world's clips, as its rules rank
  its nodes. Every clip of the model comes, a channel moving a node its scene does not reach naming
  none, which the compile skips.
- A world loads every actor it can, at best, telling in its report what it leaves out, a note
  naming the actor. An actor is placed without what does not read: a field or a setting the engine
  does not read (`world-actor-setting-dropped`); what the world does not place yet
  (`world-actor-content-dropped`) — bodies (`KHR_physics_rigid_bodies`), channels animating through
  `KHR_animation_pointer` (their pointers name the model's tables), a declared factor animation
  over a material blending an image (which the cutouts may cut where the model alone keeps it
  blended), a skin a reached node bends by with a joint its scene does not reach (its nodes drawn
  unbent), motion above a root the world holds still; the files a model in an archive names
  (images, lights' profiles, nodes' volumes), which lie outside the world's folder
  (`world-actor-files-unserved`). A skin none bends by is left out. An actor is left out
  (`world-actor-left-out`) when its entry does not read — an id empty, a source outside the
  world's folder or naming no file, a transform that is not one — or its model does not: no driver
  reads it, its driver or its reading refuses it (`UNSUPPORTED_EXTENSION`…), it names a row it does
  not hold (a node's mesh, a skin's binds, a primitive's attribute…, as compiling it alone refuses
  it), its hierarchy does not compose, it places models itself (a world or a Unity scene, given or
  held in an archive); whatever it poured — bytes, rows, lights — is taken back, the world written
  as without it. A texture's sampler or image and a material's texture past their tables name none,
  as compiling the model alone reads them. Two actors with an empty id are each left out, never
  one id given twice. A light a model lacks names none of the world's, the
  compile counting it (`light-index-out-of-bounds`) as alone. Its models' binaries stay under the
  job's RAM budget, each model's driver converting and its binary decoding within what the
  binaries before it leave; the JSON rows the world copies for each actor (its nodes, skins and
  clips) are not counted yet.
- A node extension the compile never reads (`MSFT_lod`, `KHR_xmp_json_ld`…) is dropped, as
  compiling the model alone ignores it. A scene root under a node its scene does not reach stands
  under a frame holding the transforms above it, its own pose and motion untouched.
- A model's own compile options (its `.compile.json`) are not read: the world's job and the actors'
  settings name everything.
- A material drawn by a graph (the editor's `.mtlx`) is the job's, by its exact name in the actor's
  model (`materials.<name>.graph`): the actor's HLOD bakes the graph, its own objects keep the glTF
  material ([Graph materials](hlod/graph-materials.md#graph-materials)); a frozen node or a refused
  graph is told naming the actor.
- The job stops only for a world file that does not read or gives one id to two actors
  (`INVALID_WORLD`), the job's budget (`RAM_ADMISSION_BUDGET_EXCEEDED`, or `blend-too-large` for a
  `.blend` model, naming the actor whose model takes it over), a cancellation. A model's cameras
  are left out, counted for each actor (`camera-unsupported`, the host placing its own); its
  punctual lights come with it, defined once, every actor's light node citing them.

## glTF buffers, primitive modes and required extensions

A `.gltf` buffer is a `data:application/octet-stream;base64,…` (or `application/gltf-buffer`) URI of
exactly its `byteLength`, or a relative `%XX`-escaped path in the file's folder or below
(`buffers/scene.bin`); a path climbing out is refused. Strip and fan primitives become triangle
lists; points and lines are left out (`primitive-mode-not-imported`). `extensionsRequired` naming an
unimplemented extension: refused (`UNSUPPORTED_EXTENSION`); only in `extensionsUsed`: read, counted
under `extension-not-implemented`. `asset` version below 2.0 or `minVersion` above 2.0, or a GLB
container whose header version is not 2: refused (`UNSUPPORTED_VERSION`, T3D-E103);
`UNSUPPORTED_FORMAT` (T3D-E009) names a manifest's format alone — the source folder's, or a binary
manifest of the cache another compiler wrote.

```json
{ "asset": { "version": "2.0" },
  "buffers": [{ "uri": "buffers/scene%20part.bin", "byteLength": 4096 },
              { "uri": "data:application/octet-stream;base64,AAECAw==", "byteLength": 4 }],
  "extensionsRequired": ["KHR_materials_unlit"] }
```

## Polygon faces

USD, Blender, Alembic and Maya faces above three corners: strictly convex ring becomes a fan, any
other is ear-clipped in its plane; an unfinishable ring falls back on the fan
(`ngon-untriangulable`, `plugins/scene/ngon.rs`).

## Content Licenses — Independent of Format

Audit a local asset and license manifest offline with `pnpm audit:assets <manifest.json>`
(`scripts/release/asset-license-manifest.ts` holds its shape).

- FAB Standard License: other engines permitted, standalone asset redistribution prohibited.
- Quixel Megascans under a single-engine plan: unusable in Trillion3D.
- Unity Asset Store: other engines permitted, not raw asset distribution.
- Sketchfab: per-download license (CC-BY requires attribution and a change notice).
- Demos and public repository tests: assets owned outright or redistributable.

## A blend that is a cutout

A source says `BLEND` of a leaf as of a pane, and a converter says it of all it cannot tell apart.
The compiler reads the material's base image and cuts at a half a blended material whose alpha stands
at its two ends: at most 15 % of its texels between a tenth and nine tenths, at most 4 % of them on a
plateau short of a true end (a surface's own alpha, an atlas's glass), at least 1 % of true holes
and 1 % above nine tenths. A material of transmission, one whose `baseColorFactor` alpha lowers the
image's, one that shows a part of its image (`KHR_texture_transform`), one on vertices that carry an
alpha, every material of a scene that animates material factors (`KHR_animation_pointer`) and a JPEG
base image, which holds no alpha, stay blended. The image alone cannot tell which part of it a mesh's
coordinates reach. Only the job's document changes, never the source file; `texture/cutouts.rs` holds
the rule.
