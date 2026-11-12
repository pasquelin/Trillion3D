# Scene and camera

Every node is a slot of one transform tree, walked once a frame over what changed
(`packages/sdk-core/src/world/transform/pass.ts`). A material is declared once into the one surface
record its meshes wear, `pages/surfaceRecord.ts`. The engine composes its own projection, reversed
depth with an infinite far plane, one convention for every pass (`camera/depthConvention.ts`).

A node whose parent moves and whose pose only follows it is composed once, on the GPU: its link is a
node flag (`NODE_WORLD_LAZY`, `packages/sdk-core/src/world/transform/nodeFlags.ts`) that the tree's
walk leaves alone, and the placement's compose slot is the parent's.

- The roots pass writes, in exact double arithmetic, the world, the stretch and the world box of each
  linked root, its moved pose named to the poses the next drawn frame keeps, from which the velocity
  reads its motion.
- The decode of the visible clusters reads the composed worlds where it decodes them
  (`visibility/decode/decodeWgsl.ts`).
- The members pass writes the leaf boxes the placement tree is fitted over; the one tree refit
  (`dag/tree/treeRefit.ts`, a pass any caller names its dirty groups to) fits them and every node
  above, bottom up.
- A CPU reader (transparent depth, a winding) reads the composed world once a frame
  (`composedWorld`, a product of the parent's and the local matrix kept by `state.version`), never a
  second multiply that is written back.
- Models and partition rows link before their rows are written, so no matrix is written for them.
- An instanced mesh holds a batch of its own, row `i` its placement `i` (`session/world/batches.ts`
  `rowsOf`): the mesh's world times the placement's matrix (`poses/poseSeat.ts` `instanceWorld`),
  live while among its `count`. Written whole, its rows are linked to its world at their
  placements' matrices, as a model's rows to the model's (`poses/poseInstances.ts`): a move sends
  its world alone; a write of placements names their runs (`SceneLink.instances`), written and
  linked again alone at the next apply; a flip of whether it is drawn or how it casts writes and
  links them whole. Its parent is never composed, its rows join no merged cell.
- A model's instances (`session/world/models/modelInstances.ts`) are one placement of the model's
  record holding a run of `capacity` ranks (`LoadedModel`, `createSpanAllocator`): copy `i` is row
  `r + i` of every source of the record, the object's world times its matrix times the mesh's world
  in the graph as the object poses it (`modelInstanceRows.ts`), drawing the object's own object of
  the mesh once it holds a node or a switch of its own (`placedRows.ts`). Written whole, the rows
  of the copies that may be drawn — the `count`, never the capacity — are linked to the object's
  world, each at its copy's matrix times its mesh's world (`poses/poseLinks.ts`): a move sends its
  world alone; a write of copies names their runs (`SceneLink.instances`), written and linked again
  alone at the next apply; a flip of whether it is drawn, how it casts or the distance it is drawn
  within writes and links them whole. A hit, an outline or a ray filter names the run
  (`RootTarget.placements`). A model a full-scope compile partitioned into one cell is that cell at
  every copy, read at its first copies (`models/modelCellRead.ts`) by a family of their own
  (`models/modelCopiesCode.ts`, lent the cells' functions, `geometry/partition/cellCopyKit.ts`):
  each copy takes a row of each node's mesh beside the rows the cells place
  (`geometry/partition/cellCopies.ts`, counted in the partition's share) — copies placed before the
  cell arrived take theirs at the world's next reconcile, grown in place (`WorldModels.joinCells`)
  —, each row lying at its copy's rank (`RowCell.instance`) in no cell nor HLOD cell, written and
  linked as the sources' rows, its local the copy's matrix times the node's pose in the graph
  (`models/modelInstanceCellRows.ts`, the family's too).
- A link is never refused for what reads its row: waves, soft bodies and skeletons read the composed
  world of their root; rows no root reads (a blended surface's, or a root a growth has not built yet)
  are composed for their readers (`compose/composeReaders.ts`) and handed to the roots pass once their
  root exists.
- The two kernels that compose are started with what no frame waits for, in every session
  (`compose/gpuComposeFrame.ts`, `startComposeKernels`): the first parent that moves — at load, or
  brought after the first image — finds them made. A parent takes its first links only once both
  landed, or before the session's first image, which waits for them (`takesLinks`); after it, a link
  made while they compile is refused (`Engine.composePlacements` answers false), no frame held, and
  its owner writes the rows as any row until a later write links them.
- Only the pose a session opens on, and the rows of a refused link, are written by an owner
  (`partition/follow.ts`, `world/models/models.ts`, `world/poses/poseLinks.ts`); every CPU product
  of a parent's world and a local matrix is the one `multiplyMatrix4`
  (`packages/math/src/matrix/matrix4.ts`), which the GPU composition reproduces word for word
  (`compose/gpuComposeWgsl.ts`): a row is drawn at the same place whichever writes it.
- The refit and the members pass bind the cut's tables as the cut does, split tables in their parts
  (`geometry/dag/shader/bindings.ts`).
