# glTF export

`scene.exportGlb(root?, options?)` and `scene.exportGltf(root?, options?)` write a scene, or the
subtree `root`, as a glTF 2.0 file another tool reads back: the editor's `Models/<stem>.glb`, which
the compiler compiles, or any viewer. The writer is `session/saved/gltf/`, loaded on first call
(the `gltfExport` family, `session/host/families.ts`: none of it is in the core bundle; a plain
dynamic import would be folded into it, `scripts/build/bundle-fold.ts`). The API is in
[Picking, moving and saving](../sdk/canvas-camera-and-teardown/picking-moving-and-saving.md#exporting-gltf).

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
  `normal`, `tangent`, `uv` to `uv7` as `TEXCOORD_n`, `color` as `COLOR_0` (only for a material
  with `vertexColors`), any other list as `_NAME`, all 32-bit floats, a normalised list scaled
  back; a geometry is written once however many meshes wear it. One primitive per group with the
  material of its rank, or one per mesh wearing one material, within the draw range; 16-bit
  indices below 65 535; `mode` from `primitive` (points, line segments, loop, strip, triangles).
- **Skins**: `skinIndex*` and `skinWeight*` as `JOINTS_n` and `WEIGHTS_n`, four influences a set,
  and the skin: the bones' nodes in joint order and `boneInverses` as the inverse bind matrices.
- **Morph targets** (`morphs.ts`): each primitive's `targets`, a geometry's written once; per
  target, how far it moves `position` (`POSITION`, with its `min` and `max`), `normal`, `tangent`
  (`TANGENT`, its sign apart), a UV set and the colours (`COLOR_0`, only where the primitive reads
  them), as 32-bit float displacements: an absolute target (`morphTargetsRelative` off) less its
  rest list, read as the engine reads a delta (`morphDelta`). A target that moves no position
  moves `POSITION` by zero, as the readers read one without it. `mesh.weights` are the
  `morphTargetInfluences` of the mesh it was first written for, a node's own `weights` where they
  differ; the names the engine gives the targets (`updateMorphTargets`: its first morphed list's)
  are `mesh.extras.targetNames` when one is named. The export writes no animation, so a clip on
  the weights is not written: the pose is the one the page holds.
- **Instances**: an `InstancedMesh`'s drawn placements as `EXT_mesh_gpu_instancing`'s
  `TRANSLATION`, `ROTATION` and `SCALE`.
- **Materials** (`materials.ts`, `materialExtensions.ts`): metal-rough, a kind written as the
  engine lights it (`KIND_FAMILIES`): basic, line, point, sprite and the `unlit` model as
  `KHR_materials_unlit`, Lambert as a rough dielectric, Phong at its exponent's roughness
  (`shininessRoughness`). `color` and `opacity` are `baseColorFactor`; `emissive` times
  `emissiveIntensity` is `emissiveFactor`, divided past 1 by `KHR_materials_emissive_strength`;
  `transparent` is `BLEND`, `alphaTest` `MASK` and its cutoff, `side` `doubleSided`. The maps are
  `map`, `metalnessMap` with `roughnessMap` (one picture), `normalMap` with `normalScale`, `aoMap`
  with `aoMapIntensity`, `emissiveMap`. `transmission`, `ior`, `thickness` and `attenuation*`,
  `clearcoat*`, `sheen*`, `specularIntensity` and `specularColor`, `iridescence*`, `anisotropy*`,
  `dispersion` and `bumpMap` are their `KHR_materials_*` and `EXT_materials_bump`, each written
  only where a parameter switches it on.
- **Textures** (`textures.ts`): `repeat`, `offset`, `rotation` as `KHR_texture_transform`'s
  `scale`, `offset`, `rotation`; `channel` as `texCoord`; wrap and filters as the sampler's GL
  numbers.
- **Lights** (`lights.ts`): point, spot and directional as `KHR_lights_punctual`, `distance` as
  `range`, a spot's cones as it is lit (`spotAnglesOf`).
- **Cameras** (`cameras.ts`): perspective with `yfov` narrowed by `zoom` and no `zfar` (the engine
  draws to infinity), or orthographic; `options.camera`, `world.camera` most often, as a node of
  its own at its world pose.

Each mapping is the inverse of the reading the compiler gives glTF
(`asset-compiler-rust/src/compiler/tables/materials.rs`, `physical.rs`, `compiler/lights.rs`,
`compiler/pages/record/deform.rs` for the targets; `scene/host/prepared/textures.ts` for the
transform, `geometry.ts` for the targets): an exported scene compiled again is the scene the page
made.

**Light units.** The intensity is what the light store makes of the page's number and unit
(`brightnessOf` over `lampRecord`): candelas for a point or spot lit as the inverse square, lux for
a directional light, the units glTF names and the compiler reads unchanged. glTF aims a light down
its node's `-z`, the engine at `target`: a light with nothing exported below it and one scale on
every axis has its node turned; otherwise a child node holds the light, turned.

**Pictures.** The engine keeps no picture's file bytes, so each is encoded again (`png.ts`): PNG,
8 bits a channel, rows filtered "up", deflated by `CompressionStream`. Pixels in memory
(`texture.data`, `ImageData`) are written as they are; a picture the browser draws is read through
an `OffscreenCanvas`, whose 2D context premultiplies colour: an opaque pixel is exact, a
see-through one's colour holds the precision its alpha leaves. A texture sampled flipped (`flipY`)
is written with its rows turned, so glTF's top-left origin samples the same texel. A picture shown
by two textures is one image.

## What is skipped

Nothing is refused: `skipped` lists, once per item and reason, what was left out or written
otherwise than the engine draws it (`GltfSkipReason`): a loaded model's content (`loaded-model`;
its node is written empty with `extras.manifestUrl`, what the page put under it is written), a
sprite, an empty geometry, a morphed list glTF cannot hold (`morph-targets`, by `field`: a skin or
a list of the page's own, one whose rest list is not written, one whose targets differ from it in
vertex count or width), a skin whose bones are not all exported
(`skin-outside`), an ambient, sky, probe or rectangle light (`light-kind`), a kind or shading model
glTF has not, a shader material, a material of another domain than the surface, a graph, a map
with no glTF slot (`alphaMap`, `matcap`…, by `field`), a back side, a blending other than `normal`,
two different metal and rough maps (the roughness map's kept), and a picture that cannot be read
here (a video, a cube, floating point texels, no `OffscreenCanvas`).

Proof: `session/saved/gltf/*.test.ts` read each file back by the container's rules alone
(`glb.fixture.ts`) and decode its pictures with `sdk-node`'s PNG reader; `gltfMorphs.test.ts`
reads the targets back through the loader (`preparedGeometries`), each delta the one the engine
draws.
