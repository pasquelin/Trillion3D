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
