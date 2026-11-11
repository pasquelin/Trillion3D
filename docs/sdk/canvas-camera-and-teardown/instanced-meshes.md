# Instanced meshes

Meshes sharing one shape and one material are drawn as one batch on their own, each a row of it. A
forest or a field of rocks needs no node per placement: `object.instanced(geometry, material,
capacity)` is one mesh drawn at up to `capacity` placements, each a matrix in the mesh's own frame —
it stands at the mesh's world times its matrix —, culled and its detail chosen on its own as any
row; one material, one `visible`, one `castShadow` for all. Its placements start at the mesh's pose
(identity), every one drawn until `count` says fewer (the first ones).

- `setMatrixAt(index, matrix)` writes one placement, `setMatrices(matrices, start)` a run of them
  from a `Float32Array` (sixteen numbers each, column after column), `getMatrixAt(index, target)`
  reads one; a hand write of `instanceMatrix.array` ends with `instanceMatrix.needsUpdate = true`,
  the runs written named first by `addUpdateRange` (every placement when none is). Only the
  placements written are written again before the next frame. Moving the mesh sends its world
  alone, its placements composed on the GPU whatever their number; hiding it or changing how it
  casts writes them all.
- A ray that meets one answers the mesh as `object` and the placement's rank as `instanceId`.
- A write past the capacity, a count that is no whole number up to it, or matrices that are not
  sixteen numbers each are refused (`INVALID_INSTANCES`).
- Its placements are no body of the physics and merge into no cell of the static placements
  (`assemblies/`); as a loaded model's, its parent's children are written by the CPU rather than
  composed on the GPU.

```js
const trees = object.instanced(trunk, bark, 10_000)
const placed = new Float32Array(10_000 * 16)
for (let i = 0; i < 10_000; i++)
  placed.set(math.matrix4().makeTranslation(x(i), 0, z(i)).elements, i * 16)
trees.setMatrices(placed)
world.scene.add(trees)
const hit = await world.raycast(ray) // hit.object === trees, hit.instanceId: the tree hit
```

## Copies of a mesh or of a compiled model

`object.instances(source, { capacity })` takes either source and holds the same placements API
(`setMatrixAt`, `getMatrixAt`, `setMatrices`, `count`, `instanceMatrix`):

- a mesh gives an instanced mesh over its shape and material, as `object.instanced` does;
- a compiled model (`scene.load`) gives a `ModelInstances`: every mesh of the model drawn at each
  copy, as the reference's instanced static mesh component. It is one more placement of the model,
  holding `capacity` ranks rather than one: each mesh of the model draws one more row per copy in
  the batch its other placements are drawn from — the same pages, images and buffers. Nothing is
  made per copy but its rows: no node, no placement object, no light of the file, no body.

Each copy is culled and its detail chosen on its own. `maxDrawDistance` (0, none) is tested per copy
at its centre, as the reference's `InstanceEndCullDistance` under Nanite, and stands in for the
distance each mesh of the file names; `visible`, `castShadow` (`true`: the meshes cast as the file
says) and a material set in a slot (`setMaterial`) are one for all. A ray that meets a copy answers
the object and the copy's rank as `instanceId`; an outline or a ray filter naming the object names
every copy.

What each copy carries to its surfaces' graphs, as the reference's instanced static mesh:

- `instancingRandomSeed` (a whole 32-bit number but 0; `InstancingRandomSeed`): copy `i` draws the
  `i`-th number in `[0, 1)` of the sequence it starts (`FRandomStream.GetFraction`), which a graph
  reads as `perInstanceRandom()`. By default the model's address and the object's rank among its
  placements mixed: the same in every world built alike. Written, every copy is written again.
- `enableDensityScaling` (`false`; `bEnableDensityScaling`): copy `i` is drawn only where its random
  number is not above the world's foliage density (`world.foliage.foliageDensityScale`, the
  `foliage` quality group's: 0, 0.4, 0.8, then 1), as the reference keeps an instance under
  `foliage.DensityScale`; a new density writes those copies again.
- `instanceStartCullDistance` (0, none) and `setCullDistances(start, end)` (`SetCullDistances`, `end`
  written to `maxDrawDistance`): a graph reads `perInstanceFadeAmount()`, 1 nearer than the start, 0
  at the end, both at the view distance's scale — an offset shrinking a copy by it, or its colour,
  fades it out before it is culled. Any other value than a distance of 0 m or more is refused
  (`INVALID_INSTANCES`).

Cost: each copy's number and fade, three floats a row (`PlacementRows.instanceData`) and three words
of its placement's record, made again with its rows' writes; a world with no copies makes no column.
The drawn cluster's record holds them in words it already padded. A pixel reads them only where its
graph does.

| What                                 | Cost, `S` the meshes of the model, its one cell's nodes among them                |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| a frame where nothing is written     | none on the CPU: the rows are read in place, each copy `S` roots of the cut       |
| `setMatrices` of `k` copies          | `k` matrices copied, then `k · (S + 1)` matrix products and `k · S` rows sent     |
| a new `count`                        | the flags of the copies it draws or stops drawing                                 |
| a move, show, shadow, distance, slot | every copy's rows written again on the CPU: `capacity · (S + 1)` products         |
| memory per copy                      | one row in each of the `S` batches (sixteen numbers and its flags), and its roots |

A full-scope compile partitions a model by default: a small one is a single cell of the main grid,
its whole content, which every copy draws whatever the view, beside the meshes the model keeps out
of its cells — the nodes of that cell hidden with the node they hang under, a hit naming the copy;
a slot's material does not reach them, as for any placement's cells (`setMaterial` says so). That
cell is read by the first copies of the model, with the code that copies it: a model never copied
reads nothing more, and the cell's rows join a copies' world once read. A model whose objects lie in
several cells, or for which HLOD actors stand far away, streams by cells: it is refused by name
(`INVALID_INSTANCES`, "source streams by cells") — at once where its partition's root says so, else
by its world once the first copies read its page —; compile it with `partitionGrid: false`
([the partition's grids](../../compiler/the-partitions-grids.md)) to copy it, or place it again with
`scene.load`.

The copies are decoration: `collision` is `false` and a `true` is refused. A saved scene (`toJSON`)
keeps no copy's matrix, as for an instanced mesh: it reads the object back as one placement of the
model. Destroyed, the object's rows are parked and its ranks are the next placement's.

```js
const fern = await world.scene.load('assets/fern/manifest.json')
fern.visible = false // the source itself need not be drawn
const ferns = object.instances(fern, { capacity: 50_000 })
ferns.setMatrices(placed) // sixteen numbers per copy, in the object's frame
ferns.count = placed.length / 16
ferns.maxDrawDistance = 120 // each copy past 120 m is not drawn
world.scene.add(ferns)
ferns.setCullDistances(90, 120) // its graph's perInstanceFadeAmount falls from 1 at 90 m to 0 at 120
const g = material.graph('surface')
g.output('baseColor', g.lerp(green, yellow, g.perInstanceRandom())) // each copy its own tint
```
