# Reusing a compiled folder

When a folder already exists under the key, the compiler proves it whole with the compile path's
own checks — every product, object and baked texture level the manifest names — keeps it and skips
to the pointer (`compiler/cache/reuse.rs`). A failed check names its reason on the `reuse` event and the
job compiles again. A recompile of an unchanged source costs the hashing, not a build. A folder
whose HLOD left out a material graph its device did not compile (`worldRoots.graphsLeftOut`) is
that device's product, not the job's: it is never kept, and the job compiles again ([Graph
materials](hlod/graph-materials.md#graph-materials)).

A changed source compiles again, but not all of it: each HLOD cell's actors are kept in the cache
under a key of their own, and a compile builds only the cells whose key changed — a moved object's
cells and every cell above them ([Incremental builds](hlod/incremental-builds.md#incremental-builds)).
A proven folder keeps the cells its manifest names; the prune removes the others.
