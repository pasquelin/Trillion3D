# Terrain

The public side is [SDK.md](../sdk/terrain.md#terrain). The family's files are under
`packages/sdk-browser/src/modules/terrain/`; `terrainCode.ts` is its chunk's entry (`terrain` in
`session/host/families.ts`, `scripts/build/bundle-fold.ts`). The rest of the engine reads it through
its doors ([modules.md](modules.md)): `engine.ts`, `index.ts` and `kit.fixture.ts` there, the grass
part's own under `grass/`, the saved scene reader's under `saved/`, and `llm.ts` beside its options
in `packages/sdk-core/src/modules/terrain/`. The core holds of it only what its light door reaches
— the world's terrains, `lod.ts` and the descriptor —, which `scripts/build/not-in-core-modules.ts`
holds it to: the checks of a terrain's shape (`shape.ts`) ride in the reader's chunk and the terrain's own.

**The module.** The terrain is the module `terrain`, on by default, its grass the part `grass`
(`packages/sdk-core/src/modules/terrain/descriptor.ts`, [modules.md](modules.md)). Each terrain
(`createTerrain`) and grass (`createGrass`) holds itself among its world's terrains
(`worldTerrains.ts`), which the module's hooks build and release: a terrain released lets every
component go and stops its frame step and budget (`releaseTerrain`), keeping its samples and what
was written into them, and is bound again at the start, its components chosen again at the next
frame (`bind`, `pending`); a grass released lets its copies go and stops its step, and grows anew,
its density read again. A saved terrain read while the module is off is a `DeclaredTerrain`
(`saved/declared.ts`, read through its own door, `saved/engine.ts`, which the saved scene's
reader alone imports), built in its place at the start.

**What a component draws.** Each held component keeps a list of its levels (`component.ts`,
`KeptLevel`): one sample in `2^L` (`levelMesh.ts`), vertices ring first then row by row, every quad
cut along the same diagonal, a level quad left out when every level-0 quad under it is a hole. Each
kept level is a dynamic geometry (`usage: 'dynamic'`, `maxBounds` the component's box grown by a
quarter and a metre: `session/world/dynamic/dynamic.ts`) worn by a hidden keeper mesh, so its
resource stays cut while kept; the component's drawn mesh wears the level chosen. Kept: from the
level finer than the one drawn — cut before a nearer eye asks it — to the coarsest, and the one the
mesh may still draw.

**Choosing a level.** `lod.ts`: the coarsest level whose error (`levelErrors.ts`, kept per level
quad, measured again over a write's quads alone) times the view's scale (half the drawn height over
the field's slope, over the world's `pixelError`) is under the distance from the eye to the
component's box; a coarser level only past 10 % more (`COARSER_MARGIN`). `frame.ts` runs before
each frame the world draws, from the main view: a still eye and nothing written is one comparison.

**Switching.** The drawn mesh takes the new level's geometry; the world draws the level it wore
until every page of the new one is resident (`session/world/seats.ts`, `handOver`). Until the world
draws the mesh from the resource the new level's keeper is drawn from (`session/world/drawnFrom.ts`,
reached by `session.ts`, `drawnFromIn`), the component may draw either level (`previous`), and no
other switch starts.

**Stitching.** `switching.ts`, `drawEdges`: each side shared by two held components is drawn at the
coarsest level either may draw now, both levels of each during a switch. Each of those levels
collapses its side's inner points onto that level's grid (`collapseSide`), with that grid's normals; a component's corners take the
level-0 normal in every level. Two sides meet bit for bit; the triangles a collapse empties draw
nothing. Sides are written in place, ring first: a few hundred vertices uploaded.

**Writes.** `edits.ts`: a write of heights or offsets rewrites, in each kept level that reads them —
a normal reads up to its level's step away —, the vertices over them, then its collapsed sides; the
world uploads what moved (`dynamicRanges.ts`, `changedRanges`), nothing cut. Holes rebuild the
kept levels' triangles: a new list the world cuts anew, drawing the old one meanwhile.

**Layers.** `layers.ts`: a byte a layer a sample, the layers of a sample side by side. Each held
component wears an instance of the terrain's material (`layerTextures.ts`, `material.instance`)
holding one RGBA texture of `grain + 1` texels a side for each four layers whose
`terrainWeights<k>` its graph names, filled from the weights and written again over a write's
texels. A four the graph never names has no texture — `blendLayers` never names a four of masks
alone —, and a material whose graph names no `terrainWeights<k>` is worn as it is. The vertices carry their texel's coordinate in their component, at the texel's centre
(`levelMesh.ts`). `layerBlend.ts` writes the layer blend into a graph: one texture read
a four layers, then each layer weighed. The layer dominating a quad — most weight over its four
samples, at least its `minimumWeight` — names what it is made of (`dominantLayer`).

**Collision.** `collision.ts`: each held component's `collider`, a hidden static mesh under the
terrain at its corner, wearing the terrain's material; its body a `PhysicsHeightField` over copies of
its samples and quad ranks (`HEIGHT_FIELD_HOLE` a hole, else one past the dominant layer, 0 for
none) and one material a rank (the component's, then each layer's). `sdk-core/src/physics/heightField.ts`
packs the ADD's data words; a write copies the region into the field's arrays and calls
`writeHeightField`, which the session sends as `HEIGHT_FIELD_WRITE` (`CommandWriter.heightFieldWrite`),
the frame's writes of a body and a kind that overlap or touch as one region, the least over them,
those apart apart, each checked as it is read then (`sessionFields.ts`). A
new terrain material changes the colliders' matter alone: sent in place, no body made again.
In the module, `terrain.cpp` builds Jolt's `HeightFieldShape` with the materials and a last hole
material (`TerrainMaterial`, told apart by its name's address: no RTTI), a rank past the materials
the last of them; a write widens the region to whole blocks (`GetHeights`, `SetHeights`) or sets the
quads' materials (`SetMaterials`) and tells the body its shape changed. Jolt quantizes the heights
over the range a field is made over, here its heights' with room about them (`FIELD_ROOM`, 64 m or
its own range; a field of no ground gets one too, its samples kept), at 16 bits a sample (Jolt's most): a height write within that range goes in place, as fine as a field
made again; one past it has the field made again over its heights, untouched (`remadeField`, about
0.5 ms at grain 64, 3.7 ms at 256) — decided before anything is written. A component, `grain + 1` samples a side,
is written in place too: Jolt's `SetHeights` keeps its range hierarchy over any count of blocks
since its fix #2119 (before, over a count no power of two, it wrote the levels above the finest at
half their stride, and bodies over the written ground were culled and fell through). The page's
heights are taken by the body's y scale. Before a write, the dynamic bodies and the character over
the ground it changes (the written samples and a quad about them) are gathered, each with what it
raises the ground under it — the most it raises a sample of the quads under the body, written
against held at the same sample —; after it, each is lifted by that (`terrainLift.cpp`; Jolt's
field meets a body from above alone) or woken, and
no other body. A hole is rejected in `OnContactValidate` (`contacts.cpp`), skipped by the ray
collector (`castRayPastHoles`, `restore.cpp`; both faces of triangles, as Jolt's closest-hit ray),
by the wheels' testers (`terrainWheels.cpp`, Jolt's ray and cylinder cast but for holes) and by the
character's listener (`character.cpp`); friction and restitution combine per sub-shape
(`frictionAt`, `restitutionAt`, `world.cpp`).

**Streaming.** `streaming.ts`: a present component is held while its box, seen from above, lies
within `loadingRange` of the eye or a source, and let go 10 % past it (`UNLOAD_MARGIN`), as the world
grid's `hashSet` grids load by a range on the ground. An absent component is let go at once.
