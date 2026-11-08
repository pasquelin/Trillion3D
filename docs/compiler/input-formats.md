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
| World `.t3dworld` | `world` | JSON written here; each actor's model read by its own driver | Skinned or animated models, node extensions but visibility, refused; models' cameras and lights |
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
Given as the source file, or as the folder whose top holds it (the models under it are its inputs).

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
- `settings`: the HLOD layer under `hlod` (the node mark), then the object settings by their
  `objectSettings` names (`spatiallyLoaded`, `drawDistance`, `runtimeGrid`, `farField`,
  `hlodInclude`, `hlodInstance`, `skinnedInstance`), checked when the world is read. A job's
  `objectSettings`, its rules and its scene-wide settings, win over them. The layer marks the nodes
  that draw still (not a hidden or morphed one); a refusal of the mark names the actor.
- A model placed by several actors is read once, its meshes shared. Its whole hierarchy is copied
  under a node named by the actor's id; every node an actor pours carries `extras.actor`, its id,
  and its settings. A rule names an actor by `{"extras": {"actor": "chair-1"}}`, a node of a placed
  model by that and its name (`{"node": "Chair", "extras": {"actor": "chair-1"}}`): two models that
  each hold a `Chair` never mix. At run time the actor is the node named by its id, a hit's node
  under it.
- A model's geometry comes in metres from its driver; a node extension other than
  `KHR_node_visibility` or a light refuses it (`WORLD_ACTOR_UNSUPPORTED`); a model in an archive,
  whose images lie outside the world's folder, is refused.
- A model's own compile options (its `.compile.json`) are not read: the world's job and the actors'
  settings name everything.
- Refused, naming the actor (`world actor "<id>": …`): `INVALID_WORLD` (a file or an actor that
  does not read), `IMPORT_ERROR` (a model no driver reads; what its reading refuses keeps its code:
  `UNSUPPORTED_EXTENSION`, `RAM_ADMISSION_BUDGET_EXCEEDED`…), `WORLD_ACTOR_UNSUPPORTED` (a model
  that skins, animates, or whose nodes carry an extension other than `KHR_node_visibility` and
  lights: instances, strands, bodies; it stays an object of its own). A model's cameras and lights
  are left out, counted (`world-model-camera`, `world-model-light`).

## glTF buffers, primitive modes and required extensions

A `.gltf` buffer is a `data:application/octet-stream;base64,…` (or `application/gltf-buffer`) URI of
exactly its `byteLength`, or a relative `%XX`-escaped path in the file's folder or below
(`buffers/scene.bin`); a path climbing out is refused. Strip and fan primitives become triangle
lists; points and lines are left out (`primitive-mode-not-imported`). `extensionsRequired` naming an
unimplemented extension: refused (`UNSUPPORTED_EXTENSION`); only in `extensionsUsed`: read, counted
under `extension-not-implemented`. `asset` version below 2.0 or `minVersion` above 2.0: refused
(`UNSUPPORTED_VERSION`).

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
