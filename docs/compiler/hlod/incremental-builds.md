# Incremental builds

A world's compile is cached whole under its key ([Reusing a compiled
folder](../reusing-a-compiled-folder.md#reusing-a-compiled-folder)): one object moved, the key
changes and the job compiles again. Its HLOD does not rebuild whole: each cell's job — the actors a
layer makes of the cell's objects — is kept in the compile cache under a key of its own, and a
compile reads every job whose key still holds instead of building it, as Unreal's World Grid
HLOD builder skips an HLOD actor whose hash did not change
(`hlod/chain/builds/keys.rs`, `store.rs`).

## What a cell's key names

- The format its job is made in: the cell jobs' own version (`HLOD_CELL_VERSION`), the world-roots
  products' (`WORLD_ROOTS_VERSION`) and the compiler's; the cells lie in the folder of the
  compiler's implementation fingerprint, so another build of the compiler reads none.
- The job's settings every cell is built under: the block families its images are cooked in, the
  distance field and imprints settings an HLOD mesh is given, whether the bakes read the occlusion
  and anisotropy maps, the automatic atlas's ceiling (`MAX_AUTO_HLOD_TEXTURE_SIZE`) and an atlas's
  most bytes.
- Its layer's resolved options — its builder, accuracy, sizing, atlas side, maps, cluster DAG,
  mesh build, grid size and range, every other —, its recipe, its level and the distance it is
  first drawn from (its grid's range).
- Its content, built from the cells below up:
  - each object of an HLOD 0 cell, in the cell's order: the fingerprint of its source mesh's
    geometry as the builds read it — positions, attributes, triangles and the LODs a merged layer
    takes —, its world matrix, its material — its rank, its document, each texture it names with
    its sampler and the bytes of its image, its class among equivalent materials, whether it is a
    sky material and, where the job draws it by a graph and the cell's layer bakes its materials,
    the graph's translation as the job wrote it and the bytes of each image it reads ([Graph
    materials](graph-materials.md#graph-materials)) —, whether it stands as itself, its track and
    fallback, and its resolved assignment (its layer, a rule it overruled, `hlodInstance`);
  - for a cell above, the content of each cell below it, and which of them each of its objects
    lies under;
  - for every object, the rank of its node, its mesh and its source mesh among the cell's:
    the order and the sharing the builds read, never a rank of the scene's.

The job's RAM allowance (`ramBudgetMb`) and its threads enter no key: they decide how fast and in
how much memory the cells are built, never what they are.

## What rebuilds

- An object moved, added, removed, or its mesh, material, texture or settings changed — the graph
  its material is drawn by too, or an image that graph reads, for a layer baking its materials —:
  its HLOD 0 cell's job and every job above it, through the content each cell takes from the cells
  below. No other cell rebuilds.
- A layer's option changed: that layer's jobs alone; a change to its grid regroups its cells, so
  the cells above it, whose cells below changed, rebuild too.
- A job setting every cell reads changed (the block families, the HLOD distance field or imprints, a
  layer starting to bake the occlusion or anisotropy maps), or another compiler: every cell.
- A kept job whose cooked images' level files left the texture store is built again.
- A job of a layer baking its materials that wears a graph its device left out
  ([Graph materials](graph-materials.md#graph-materials)) was never kept: it is built again, the
  graph compiled on the device again. A layer keeping its materials, or a voxel layer, reads no
  graph: its jobs are kept whatever the device.

Whatever a compile reads or builds, its products are the bytes a compile from an empty cache
writes. The GPU an atlas is baked on is no part of a key, as it is no part of the job's own key:
a cache moved to a machine of another GPU keeps the atlases baked on the first.

## In the cache

Each job lies among the compile cache's derived results, under its key (`native/derived/<the
implementation's fingerprint>/hlod-cell/<key>.bin`): its actors whole — their cluster DAG, the
arrays it indexes, what they wear and their cooked images, a voxel actor's pages, the distance field
and imprints of the cell — or the reason none could be made, and what the making measured but its
times. The manifest names every job's key its world read (`worldRoots.cellKeys`); the prune that
ends a compile keeps the jobs a surviving manifest names and removes the others
(`removedHlodCells` on the `prune` event).

Each cell's `hlod` progress event says whether its job was kept (`kept`); the job's metrics count
the jobs built and kept (`hlodCellsBuilt`, `hlodCellsKept`) and the material graphs read and
compiled on the device (`hlodGraphsRead`, `hlodGraphsChecked`), which the manifest's head leaves to
the run's result: `hlodGraphsChecked` counts the graphs compiled on the device, refused or not, a
graph known to compile from an earlier compile of the process counting none. A compile whose every
cell is kept decodes no texture of the scene and reads no graph. A compile whose HLOD left out a
graph its device does not compile names its materials in its manifest (`worldRoots.graphsLeftOut`)
and is never reused whole: the same job built again builds the cells wearing that graph again.

## One unwrap a mesh in a compile

A merged cell baking its parts on their own meshes lays each source mesh at the unwrap of its first
part. The cells of every level over an object take the same part — the same cut of the same source,
placed the same, where their layers take one LOD of it —, so a mesh's coordinates are made once in
a compile and read by every other cell laying the same part (`merge/flat/lays.rs`): kept under the
fingerprint of what the unwrap reads — the part's positions, attributes and triangles, whether it is
mirrored, whether the layer lays its meshes out together, the unwrap and, for the old layout
(`legacy`) alone, the atlas's side, which no other unwrap reads. A cell reads the bits its own
unwrap makes; two cells asking one mesh at once both make it rather than wait. The kept coordinates
hold a sixteenth of the RAM allowance at most, past which a lay is made and not kept. The metrics
count the lays asked and made (`hlodUnwrapsAsked`, `hlodUnwrapsMade`).

The coordinates are not shared between two placements of a mesh, nor kept between compiles: an
unwrap reads the part placed in the world — its welded points by their bits, its patches grown by
distances in metres a scale changes —, so the same mesh placed elsewhere unwraps to other bits, and
unwrapping it once in its own space would change the atlases every build writes today.
