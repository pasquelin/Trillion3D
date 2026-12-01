# glTF export

`scene.exportGlb(root?, options?)` and `scene.exportGltf(root?, options?)` write a scene, or the
subtree `root`, as a glTF 2.0 file another tool reads back: the editor's `Models/<stem>.glb`, which
the compiler compiles, or any viewer. The writer is `modules/gltfExport/`, loaded on first call
(the `gltfExport` family, `session/host/families.ts`: none of it is in the core bundle; a plain
dynamic import would be folded into it, `scripts/build/bundle-fold.ts`). The API is in
[Picking, moving and saving](../sdk/canvas-camera-and-teardown/picking-moving-and-saving.md#exporting-gltf).
It is the glTF export module's ([Engine modules](modules.md)): while the module of the world whose
scene is written is off, the export is refused (`MODULE_OFF`) before the writer is fetched.

## The file

One document, one buffer (`document.ts`). Every run of numbers is a buffer view of its own,
starting on a 4-byte boundary, so every accessor is aligned to its component; vertex lists carry
the `ARRAY_BUFFER` target, index lists `ELEMENT_ARRAY_BUFFER`, instance poses, inverse bind
matrices and images none. The GLB (`glb.ts`) is the 12-byte header, the JSON chunk padded with
spaces, then the buffer as the BIN chunk padded with zeros, none when there is no buffer. Empty
lists are left out of the document, as glTF requires.

## What is written

- **Nodes** (`nodes.ts`): `translation`, `rotation`, `scale`, or `matrix` where `matrixAutoUpdate`
  is off; a top node under a moved parent at its world matrix, so the export stands where the
  scene shows it; `name`, `userData` as `extras`, a hidden node as `KHR_node_visibility`.
- **Geometry** (`attributes.ts`, `meshes.ts`): `position` as `POSITION` with its `min` and `max`,
  `normal`, `tangent`, the UV sets `uv` to `uv7` as `TEXCOORD_n` numbered from 0 without a gap
  (`uv` and `uv2` are `TEXCOORD_0` and `TEXCOORD_1`), `color` as `COLOR_0` (only for a material
  with `vertexColors`), any other list as `_NAME`, all 32-bit floats, a normalised list scaled
  back; a normal's and a tangent's direction unit length, a tangent's sign ±1 (1 where it holds
  none), as glTF requires; a geometry is written once however many meshes wear it. One primitive per group with the
  material of its rank, or one per mesh wearing one material, within the draw range; 16-bit
  indices below 65 535; `mode` from `primitive` (points, line segments, loop, strip, triangles).
- **Skins**: `skinIndex*` and `skinWeight*` as `JOINTS_n` and `WEIGHTS_n`, four influences a set,
  and the skin: the bones' nodes in joint order and `boneInverses` as the inverse bind matrices.
- **Morph targets** (`morphs.ts`): each primitive's `targets`, a geometry's written once: what the
  engine draws of them (`drawnDeformation`), as many targets as `morphAttributes.position` holds,
  each how far it moves `position` (`POSITION`, with its `min` and `max`) and `normal` (`NORMAL`,
  where the normals' list has that target), as 32-bit float displacements: an absolute target
  (`morphTargetsRelative` off) less its rest list, read as the engine reads a delta
  (`morphDelta`). The lists the engine does not morph (a UV set, the colours, the tangents) are
  told and left out. `mesh.weights` are the
  `morphTargetInfluences` of the mesh it was first written for, a node's own `weights` where they
  differ; the names the engine gives the targets (`updateMorphTargets`: its first morphed list's)
  are `mesh.extras.targetNames` when one is named; a clip on the weights is written only when it is
  given (`animations`).
- **Instances**: an `InstancedMesh`'s drawn placements as `EXT_mesh_gpu_instancing`'s
  `TRANSLATION`, `ROTATION` and `SCALE`.
- **Materials** (`materials.ts`, `materialExtensions.ts`): metal-rough, a kind written as the
  engine lights it (`KIND_FAMILIES`): basic, line, point, sprite and the `unlit` model as
  `KHR_materials_unlit`, Lambert as a rough dielectric, Phong at its exponent's roughness
  (`shininessRoughness`). `color` and `opacity` are `baseColorFactor`; `emissive` times
  `emissiveIntensity` is `emissiveFactor`, divided past 1 by `KHR_materials_emissive_strength`;
  `transparent` is `BLEND`, `alphaTest` `MASK` and its cutoff, `side` `doubleSided`. The maps are
  `map`, `metalnessMap` with `roughnessMap`, `normalMap` with `normalScale`, `aoMap` with
  `aoMapIntensity`, `emissiveMap`. glTF reads the roughness in the green of one picture and the
  metalness in its blue, as the engine reads its two maps: one picture read alike in both slots
  is written as it is, otherwise the two are packed in one (`pictures.ts`), a slot left empty
  white there, its factor alone holding it. A material is written for the primitive that wears
  it (`Wearer`): its maps name the primitive's UV sets, and its normal maps the frame it is bent
  in (`normalMaps.ts`) — a reader bends a map by `scale` in the frame of `TANGENT`, by `-scale` on
  the second axis in the one it rebuilds without (the compiler's `normalScaleY`), the engine a
  page's map by `normalScale.y` in either, so the map is written with its green turned where the
  two differ in sign. One material worn both ways is two glTF materials. `transmission`, `ior`, `thickness` and `attenuation*`,
  `clearcoat*`, `sheen*`, `specularIntensity` and `specularColor`, `iridescence*`, `anisotropy*`,
  `dispersion` and `bumpMap` are their `KHR_materials_*` and `EXT_materials_bump`, each written
  only where a parameter switches it on.
- **Textures** (`textures.ts`): `repeat`, `offset`, `rotation` as `KHR_texture_transform`'s
  `scale`, `offset`, `rotation`: glTF places by `T · R · S`, as a texture with `repeatFirst` does
  (every texture the importer places), any other by `T · S · R(−rotation)` (`composeAffine2`),
  the same matrix where nothing turns or the stretch is one number on both axes; `channel` as
  `texCoord`, the set's number in the primitive; wrap and filters as the sampler's GL numbers.
- **Lights** (`lights.ts`): point, spot and directional as `KHR_lights_punctual`, `distance` as
  `range`, a spot's cones as it is lit (`spotAnglesOf`).
- **Cameras** (`cameras.ts`): perspective with `yfov` narrowed by `zoom` and no `zfar` (the engine
  draws to infinity), or orthographic; `options.camera`, `world.camera` most often, as a node of
  its own at its world pose.
- **Animations** (`animationTargets.ts`, `animations.ts`): each clip of `options.animations` one
  animation, each track a sampler and a channel on the node the mixer that plays it binds it to —
  `{ clip, root }` under its mixer's root, a clip alone under the exported root — by the mixer's
  own resolver (`resolve`: `getObjectByName`; no node name, the root itself): `position`,
  `quaternion`, `scale` and `morphTargetInfluences` as `translation`, `rotation`, `scale` and
  `weights` (`CHANNEL_PATHS`, the loader's table), the key times as a bounded float input (one
  accessor for every track of the export holding the same ones), the values as float outputs,
  `linear`, `step` and `cubic` as `LINEAR`, `STEP` and `CUBICSPLINE` (a cubic key holds the same
  in-tangent, value, out-tangent). The nodes a channel moves are known before the walk and written
  by their parts, as glTF animates no matrix: one posed by its matrix by the parts it holds, a top
  node under a moved parent under a node of that parent's world matrix, a light aimed by a turned
  child. The clip keeps its `duration`, glTF's length being its last key: a track ending earlier is
  held to it (a cubic spline's last out-tangent flattened, as the engine holds it), keys past it
  are cut there (a cubic spline's key there taking the curve's value and slope, a turn's before
  the engine makes it unit, so its last segment bends as it did), and a clip none of whose tracks
  is written — one of events alone — keeps its length on a translation channel of no node from 0 to
  its end (glTF's `target.node` undefined), which moves nothing: the compiler keeps its last key as
  the clip's length and makes no track of it, other glTF readers skip it. A node a clip moves posed
  by a matrix that shears, which no parts hold, is written by the parts read from it and told
  (`matrix-shear`); a mirror is a negative scale, kept. The clip's events are the animation's
  `extras.events`, `{ name, time }` and a window's `duration` ([Clip
  events](../compiler/clip-events.md#clip-events)), which the compiler reads back into
  `Clip.events`.

Each mapping is the inverse of the reading the compiler gives glTF
(`asset-compiler-rust/src/compiler/tables/materials.rs`, `physical.rs`, `compiler/lights.rs`,
`compiler/pages/record/deform.rs` for the targets; `scene/host/prepared/textures.ts` for the
transform, `geometry.ts` for the targets): an exported scene compiled again is the scene the page
made. A texture turned and stretched unevenly is the one exception the other way: written as that
reading takes it back, which a reader of the extension places otherwise (told).

**Light units.** The intensity is what the light store makes of the page's number and unit
(`brightnessOf` over `lampRecord`): candelas for a point or spot lit as the inverse square, lux for
a directional light, the units glTF names and the compiler reads unchanged. glTF aims a light down
its node's `-z`, the engine at `target`: a light with nothing exported below it and one scale on
every axis has its node turned; otherwise a child node holds the light, turned.

**Pictures.** The engine keeps no picture's file bytes, so each is encoded again (`png.ts`): PNG,
8 bits a channel, rows filtered "up", deflated by `CompressionStream`. Pixels in memory
(`texture.data`, `ImageData`) are written as they are — a grey one (`'r'`) a grey PNG, which a
reader decodes (g, g, g, 1) as the engine samples it; a picture the browser draws is read through
an `OffscreenCanvas`, whose 2D context premultiplies colour: an opaque pixel is exact, a
see-through one's colour holds the precision its alpha leaves. A texture sampled flipped (`flipY`)
is written with its rows turned, so glTF's top-left origin samples the same texel. A picture shown
by two textures is one image; a picture made of one (a normal map's green turned, a metal-rough
packing) is one image per what it is made of.

## What is skipped

Nothing is refused: `skipped` lists, once per item and reason, what was left out or written
otherwise than the engine draws it (`GltfSkipReason`): a loaded model's content (`loaded-model`;
its node is written empty with `extras.manifestUrl` — none for a model compiled in the page, whose
address dies with the page —, what the page put under it is written), a
sprite, an empty geometry, a morphed list not written whole (`morph-targets`, by `field`: a list the
engine does not morph — a UV set, the colours, the tangents, a skin, a list of the page's own —,
one whose rest list is not written, one whose targets differ from it in vertex count or width,
normals without the positions' targets or past them), a skin whose bones are not all exported
(`skin-outside`), an ambient, sky, probe or rectangle light (`light-kind`), a kind or shading model
glTF has not, a shader material, a material of another domain than the surface, a graph, a map
with no glTF slot (`alphaMap`, `matcap`…, by `field`), a back side, a blending other than `normal`,
a metalness map and a roughness map of other sizes or read otherwise (`metal-rough-split`, the
roughness map packed alone), a normal map's two strengths of different sizes (`normal-scale`, by
`field`: the first written), a texture turned and stretched unevenly (`texture-transform`), a map
reading a UV set its geometry does not hold (`uv-set`, by `field`: the slot left empty), a
picture that cannot be read here (a video, a cube, floating point texels, no `OffscreenCanvas`), a
track glTF has no channel for (`animation-track`, by `field`: another field, a node not written, a
key of another width than the path's or the mesh's written targets, no key, a cubic spline of one
key, key times not strictly increasing from 0, a second track on a node's path), a track with keys
past its clip's end (`animation-keys`: cut there), an event the compiler would leave out
(`animation-event`, by `field`: `events[i]`, or `events` for every event of a clip written with no
length), and a node a clip moves posed by a shearing
matrix (`matrix-shear`: the shear lost).

Proof: `modules/gltfExport/*.test.ts` read each file back by the container's rules and hold its
document to the glTF rules a test reads without the validator (`glb.fixture.ts`: indexed semantics
without a gap, one count a primitive, unit normals and tangents, a tangent sign of ±1, every map's
set held, bounded positions, one target count a mesh), and decode its pictures with `sdk-node`'s
PNG reader; `gltfMorphs.test.ts` reads the targets back through the loader
(`preparedGeometries`), each delta the one the engine draws; `gltfNormals.test.ts` reads each
normal map back through the material table and the prepared scene, the frame the engine draws;
`gltfAnimations.test.ts` and `gltfAnimationBinding.test.ts` hold each animation to glTF's rules (a
channel at least, on a node with no matrix, one a node and path, bounded inputs strictly
increasing from 0, an output for each key) and `tests/integration/clip-events-round-trip.test.ts`
compiles an exported clip and plays its events back.
