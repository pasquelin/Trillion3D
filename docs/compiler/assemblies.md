# Assemblies

An assembly is one mesh made of other meshes (parts) placed by nodes; far levels merge the copies into
one surface. Built only if allowed (`allowAssemblies`, `false` by default; cache key unchanged
without it). The import report counts meshes left unbuilt (`assembly-not-built`) and node groups
left out of the upper levels (`assembly-group-not-merged`).

A mesh names its assembly in its glTF `extras`:

```json
{
  "meshes": [
    {
      "name": "Window",
      "primitives": [{ "attributes": { "POSITION": 0, "NORMAL": 1 }, "indices": 2, "material": 0 }]
    },
    {
      "name": "Facade",
      "primitives": [{ "attributes": { "POSITION": 3, "NORMAL": 4 }, "indices": 5, "material": 1 }],
      "extras": {
        "assembly": {
          "parts": [{ "mesh": 0, "materialRemap": [2] }],
          "nodes": [
            { "part": 0, "translation": [1.5, 3.0, 0.0] },
            { "part": 0, "translation": [4.5, 3.0, 0.0] },
            { "part": 0, "translation": [7.5, 3.0, 0.0], "scale": [-1, 1, 1] }
          ]
        }
      }
    }
  ],
  "nodes": [{ "name": "Facade", "mesh": 1 }]
}
```

- `parts`: meshes by rank in `meshes`, each with optional `materialRemap`: per primitive of the part,
  in order, the glTF material to draw with (`null` for none; a primitive past the list takes the
  assembly mesh's first slot; no list takes the assembly's slot of the same rank). A part is built
  with the ten settings the assembly mesh resolves (shape, stored tangents, texture hold, edge bound,
  six voxel settings), whatever a rule or the part's `extras` say. A part is static: no bones, no
  morph targets, no assembly of its own (refused for a part some node names; the reference
  refuses assemblies of assemblies too).
- `nodes`: one instance each: `part` rank and a transform (`matrix`, or `translation`, `rotation`,
  `scale`) in the assembly mesh's space. A part no node names is not built. At most 65 535 nodes. An
  assembly naming no part or no node is none.
- The mesh keeps its own primitives; its triangles join the assembly.

Allow it per scene, mesh or object, like any mesh build setting:

```json
{
  "meshBuild": {
    "objects": [{ "match": { "node": { "regex": "^Facade" } }, "allowAssemblies": true }]
  }
}
```

or on the command line `trillion3d-compile '--mesh-build={"allowAssemblies":true}' …`, from Node
`prepare(source, cache, 'slice', budget, { resourceBaseUrl, meshBuild: { allowAssemblies: true } })`,
or on the mesh itself, `"extras": { "allowAssemblies": true, "assembly": { … } }`.

Build: each part once. Each node becomes a scene node under every node placing the assembly's
mesh, drawing the part at the node's transform. Upper levels: the mesh's own triangles are
level-0 clusters; each node's part root (the one cluster ending the part's DAG) enters that level
through the node's transform; levels above are built like any DAG (groups of up to 32 clusters,
simplified, re-split, until one cluster is left). Merged clusters are pages of the assembly's
primitive. Each node keeps in the scene tables the error and ball of the group replacing its part's
root (`rootParents`); the cut opens a node only while that error shows at the ball's distance: near,
each node draws its part's clusters; far, the merged clusters draw. While the assembly's pages stream
in, the merged cluster stands in.

Notes:

- Levels are built per material (after remap) and per attribute set (normals, stored tangents,
  texture sets, colour three or four wide as its accessor says; an all-white colour is none, and a
  part with a colour joins a primitive with none, white there). Nodes of one group climb into the
  assembly primitive wearing the material, or into a primitive the compiler adds (one placeholder
  triangle, never read).
  - A material of one node alone, with no own triangle of that material, climbs nowhere: the node
    draws down to its part's root; counted as `assembly-group-not-merged`.
  - A node whose part primitive has other attributes than the primitive it would join is left out
    the same way, told in that primitive's DAG report (`clusters.json`) and its progress event.
  - A compiler-added primitive that fewer than two nodes can join gets no job (no pages, collider,
    merged-layer place, bounds); its nodes draw down to their roots.
- `simplification: none` builds no level above level 0: nodes draw down to their parts' roots.
- Assembly primitives carrying levels get no finest-detail trim, no voxels, no merged HLOD level; the
  collider covers the mesh's own triangles (nodes collide as their parts do).
- A node naming `boneInfluences` is refused by name; a spline-bent assembly mesh is refused.
- A node's error and its ball's radius scale by its transform's largest axis scale.
- Ray tracing and the sun's shadow maps still hold each node beside the merged clusters far away.
- The reference has one switch for assemblies and voxels together; here each is its own setting
  (`allowAssemblies`, the voxel settings).
- An assembly that does not read refuses the job, naming the field (`INVALID_ASSEMBLY`); the
  reference logs a warning and builds the mesh without its parts.
- Cost: the part's pages once; merged clusters grow with the nodes (about the triangles of the parts'
  roots, twice over the levels); each node carries `[error, x, y, z, radius]` per primitive of its
  part in the tables; every placement holds one more word (4 bytes) in the cut's frame words.

## Run-time assemblies

The browser merges the meshes a page builds the same way, with no compile step
(`browser/session/world/assemblies/`). A placement joins when its geometry was cut with its levels
and kept its roots (`RootTriangles`, at most 1 024 triangles; a geometry of one cluster keeps its one
cut and takes its roots), is static (no waves, no skeleton, no body the simulation
moves, nor a part a moving body carries), is no object the world names one by one (an outline's, a camera's `hidden` or `showOnly`:
its pixels are its own), casts into the shadow maps as its own mesh says, wears a material that does not read where
its object stands (`objectPosition`), and is shown. Placements of the same material, sides,
casting, attributes, far field (`farField`) and switches (`offsetSwitches.ts`, worn by the merged
mesh for all; shadow capsules join none) form a group; each group is cut into cubic cells of about
256 placements (`cells.ts`, side measured from its first quiet placements, again when it holds
four times more).

- A cell left unchanged 0.5 s is merged in a page worker, two cells at a time
  (`geometry-rust/src/runtime/assembly.rs`): the parts' roots once each, every placement's matrix
  about the cell's origin. A world drawn from a camera merges a cell once the camera sees its box or
  the view's streaming reaches it (`session/world/assemblies/ahead.ts`: the camera as the default
  streaming source, at the world streaming settings' defaults, 100 m and no sector), the cells
  reached nearer first by that streaming's rank of a loose cell; out of view and far, its placements
  draw themselves meanwhile, culled, and nothing is merged. Such a cell is set aside and tested again
  only once the view moved a sixteenth of its reach, turned as far at it, or came to rest elsewhere:
  a still view tests none.
  The levels above the roots are built as the compiler builds them; each placement gets the group
  replacing its root, in its part's space (`[error, x, y, z, radius]`, the error and the radius over
  the largest axis scale).
- The merged primitive is drawn by a mesh no scene holds, standing at the cell's origin, seated
  hidden until every page is resident; then it shows and its placements write the group into their
  row (`rootParent`) in one frame: no image loses a placement or draws one twice. Its pages are asked for whether the cut sees them or
  not (`sourceResident`): its finest level lies inside the placements it merges, whose depth hides
  it from the cut's requests, and the coarser levels would otherwise stand in beside them for good.
  A merged mesh not resident within thirty seconds of frames (each step counting 0.1 s at most: a
  page in the background waits) is dropped and the cell left as is until it changes, or until a
  session opens anew.
- A group of the merged primitive over instances' roots alone waits on no finer group
  (`finerGroup`, `geometry/cut/links.ts`): its finer level is the instances.
- A placement that goes, moves or is given another geometry undoes its cell at once, one given
  another geometry once its new row draws (`session/world/seats.ts`, `handOver`); the cell is merged
  again once quiet and reached by the view. One that comes to a merged cell draws itself beside it
  until the cell changes. One that keeps changing — once its cell merged, it hides, shows, or is
  given another material, switches or casting, its resource and its world those it was placed with —
  is volatile in it from then on (`session/world/assemblies/assemblyState.ts`, `leftAside`,
  `placedAside`): the cell's merges leave it out, it draws itself beside the merged mesh, and its
  hides, shows and switches change the cell no more. A lens switched on a signal costs its cell one
  merge without it — those switched within one quiet window share it —, then the rows it writes. A
  refused request (`INVALID_ASSEMBLY`: fewer than two
  placements, a part that does not hold what it names) leaves the cell's placements drawing alone,
  a new session too.
  A placement whose matrix has no inverse stays out of the levels and draws itself.
- Cost: one page-worker job per cell (about a second for 256 pebbles); the merged pages (about the
  roots' triangles, twice over the levels). A field of 10 000 pebbles (`a-field-of-pebbles`): near,
  +4 % triangles (the merged clusters far off); four times farther, 1.25 M → 0.56 M; sixteen times,
  1.26 M → 0.18 M.
