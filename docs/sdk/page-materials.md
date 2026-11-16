# Page materials

Once `await world.awaitPages()` has opened the drawing session, a page reads and edits a loaded
model's materials through its `world`: the table lists every model the session draws, one loaded
after it opened included, as soon as that wait settles, and a model let go leaves it.

| Call | Result |
| - | - |
| `world.materials()` | `SceneMaterial[]`, cache table order then the page's, as detached copies (`id`, `name`, `baseColor`, `opacity`, `metalness`, `roughness`, `emissive`, `side`, `alphaMode`, `alphaCutoff`, `tiling`, `null` without a map) |
| `world.material(id)` | one by listed ID; an unknown ID raises `UNKNOWN_MATERIAL` |
| `world.importedMaterials()` | the source file's values, whatever the page changed; created materials excluded |
| `world.setMaterial(id, patch)` | every surface built from it, next frame |
| `world.createMaterial(props?)` | a page-owned material, at most 256 per session (`MATERIAL_CEILING` past it, nothing created) |
| `world.dropMaterial(id)` | releases an unused created material, its variants, map and accounted bytes |
| `world.materialMapBytes()` | runtime map bytes held and pending, under the fixed 64 MiB ceiling |
| `world.assignMaterial('mesh/primitive', id)` | a created material on a compiled primitive, numbers from `metadata.primitives`; unknown: `UNKNOWN_SCENE_NODE` |

A patch sets `baseColor` (linear, 0 to 1), `opacity`, `metalness`, `roughness`, `alphaCutoff` (0 to
1),
linear `emissive` (nonnegative), `alphaMode` (`'opaque'`, `'mask'`, `'blend'`) or nonzero `tiling`,
which
needs a map only that material uses (`MATERIAL_TEXTURE_SHARED`); an invalid one raises
`INVALID_MATERIAL` before any write.

`alphaMode` moves a material's drawables between opaque, masked and blended in the running session,
as `assignMaterial` does with a created material of another mode. Between opaque and masked they are
redrawn in place. Into or out of `'blend'` they join the blended pass, or leave it, as a model loaded
after the session opened joins it: they keep drawing in their old pass until the new one has
joined, no frame is held for it and none shows them missing or twice; the pass's programs compile
meanwhile. Moved back to a class they were drawn in, they draw so from the next frame, nothing
joined again: toggling a material holds one copy of its drawables per class, never one per write.
The last write wins: `'blend'` then `'opaque'` before the first move landed leaves them
opaque. `MATERIAL_CLASS_CHANGE` is raised first, nothing written, where a drawable cannot move: one
no rows place (a node of a scene file opened without a world), one whose primitive was compiled
into the blended pass moved out of it, or a session whose blend pass was refused. A move the device refuses while the drawables join keeps their old pass and is said on the
engine's diagnostic channel (`onDiagnostic`, phase `material-class-move`).

A copy left behind is kept until the session reopens, neither drawn nor deformed. It holds
no page bytes — it reads the drawable's pages —, but per page a page record and a 52-byte cluster
record, and per placement a 48-byte placement record; a blended copy adds per placement a 184-byte
item (its 112-byte record and 72-byte key) and per page a transparent entry, 24 bytes on the CPU
and about 100 on the GPU, each placement's entries rounded up to 64. Each image, the cut skips its
placements, one read each; while another blended drawable is drawn, the transparent pass's
compaction counts its entries, one GPU thread each, and its order skips its items. With no blended
drawable left drawn, the transparent pass encodes nothing, as in a session that never held one. A
blended copy is kept per material: a drawable given N blended created materials (`assignMaterial`)
keeps up to N, and one given back draws its copy again. To try many looks on a blended drawable,
write one created material (`world.setMaterial`): a write of values never adds a copy.

```ts
const [glass] = world.materials().filter((m) => m.name === 'Window')
world.setMaterial(glass.id, { alphaMode: 'blend', opacity: 0.4 }) // drawn blended once joined
world.setMaterial(glass.id, { alphaMode: 'opaque', opacity: 1 }) // and back, in the same session
```

`world.createMaterial({ name?, baseColor?, opacity?, metalness?, roughness?, emissive?, alphaMode?,
alphaCutoff?, map? })` returns its record; with an `ImageBitmap` `map`, a promise to await before
assignment, a failed upload publishing nothing. The bitmap is borrowed: decode it with
`premultiplyAlpha: 'none'` and `colorSpaceConversion: 'none'`, and close it once the material is
dropped
or the session disposed. Each material owns its texture. Runtime maps have a fixed 64 MiB decoded
RGBA
ceiling, checked before allocation (`TEXTURE_BUDGET`). `tiling` is set-only. Dropping an assigned
material raises `UNSUPPORTED_SCENE_UPDATE`: assign a replacement first. Dropped IDs are never
reused.

## One placement's materials

Each placement of a compiled model dresses its own slots, as an Unreal component overrides its
mesh's materials. `model.materials` lists the slots — `index` (the rank `world.materials()` uses),
`name`, and `material`, what this placement wears there, `null` for the file's.
`model.setMaterial(slot, material)` takes a rank or a name and any page `Material`, maps included
as on a mesh; `null` gives the file's back; an unknown slot raises `UNKNOWN_MATERIAL`. Other
placements are left alone, and so is the placement's own material when the page writes the file's
(`world.setMaterial`) or assigns the primitive another (`world.assignMaterial`).

The placement's meshes in that slot draw from a variant of their source, which shares its pages:
one variant per mesh and material, whatever the placements wearing it. A running session takes it
without reopening and keeps the old material on screen until the new one draws. A write to the
material is drawn at the next frame. A parameter no surface draws is reported on
`material-not-drawn`. On `material-override-not-drawn` the world names the slot where the file's
material stays: meshes a partition's cells place, and the compile's far HLOD actors.

```ts
const crate = await world.scene.load('/crate/cache/native/full/manifest.json')
const other = await world.scene.load('/crate/cache/native/full/manifest.json')
crate.setMaterial('Paint', material.meshStandard({ color: 0xaa2222, map: rust }))
other.materials // [{ index: 0, name: 'Paint', material: null }, …]: still the file's
```

## A model's images, live

`model.setImage(index, image)` shows `image` in place of the model's image `index` — the `image`
of an entry of `model.metadata.texturePreviews` — in every copy of the model in its world, from the
next frame: every placement, its instances, the meshes its cells place, and a placement loaded
later, as an Unreal texture asset updated in place reaches every material that samples it. The
image is an `ImageBitmap`, `ImageData`, canvas, `OffscreenCanvas`, decoded `HTMLImageElement` or
`VideoFrame` (`ModelImage`); a page texture is given by its picture (`tex.image`). It is read as
it is, its first row the top, neither turned nor premultiplied: decode it with
`premultiplyAlpha: 'none'` and `colorSpaceConversion: 'none'`, and keep it until `resetImage`.
`model.resetImage(index)` gives every copy its cooked chain back. Both return a promise: their
code is a family fetched on the first call. Neither throws at the call: the promise rejects with
`UNKNOWN_IMAGE` for an index the model has not, and `setImage`'s with `INVALID_IMAGE` for a picture
of no pixels.

The picture takes a texture slot of its own in the lossless eight-bit lane — a half-float chain's
range is not kept while it is live —, under the texture budget; the
cooked chain stays drawn until it does, never a frame without the model, and one the budget
refuses is said on `content-refused`, the chain kept. Given again at the same size — a canvas drawn
on anew — it is copied in place; at another size it takes a new slot. A model with no live image
pays nothing: no binding, branch or frame work is added to its path. A path traced image starts
over at each picture, and the surface atlas follows it once it holds still, as it follows tiles
landing. The compile's far HLOD actors draw their own flattened images: where none of them wears
the image, the world says so on `image-override-not-drawn`. The live slot, its working texture
and the picture are let go by `resetImage`, and when the last model of the manifest standing in
its world is destroyed; the slots when the world is disposed. A model of the same manifest loaded
in another world is another load of it, its images cooked. The promise settles once the picture is
given to the model: its world's sessions take it at their next frame, so a refusal is a notice,
never a rejection. A page hears its world's notices on a diagnostic channel:
`diagnostic.createChannel().observe(({ kind, message, context }) => …)`, closed by `close()`.

```ts
const crate = await world.scene.load('/crate/cache/native/full/manifest.json')
const painted = new OffscreenCanvas(1024, 1024)
await crate.setImage(0, painted) // every crate of the world
painted.getContext('2d')!.fillRect(0, 0, 64, 64)
await crate.setImage(0, painted) // copied in place: same size
await crate.resetImage(0) // the cooked chain again
```
