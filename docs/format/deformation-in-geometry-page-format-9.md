# Deformation in geometry page format 9

Joints, weights, morph deltas and simulation-source IDs behind a geometry page's flags;
`primitives[].deformation` bounds their reach.

- `deformation.joints`: per joint, `[x, y, z, radius]`, the smallest ball of every vertex a cluster
  of any level names, at the position its page decodes it to on the primitive's grid — whatever its
  cell —, that the joint weighs (a weight not zero) with the bones its page gives it
  (`codec/cut/reach.rs:drawn_balls`), so a vertex the GPU skins lies in the ball of each joint that
  moves it; zeros for a joint that moves none. A run-time cut measures its own the same way
  (`geometry-rust/src/runtime.rs`, `Reach`), and the engine grows a joint's ball by the bricks of
  voxels it carries when it joins them (`sdk-core/src/page/voxelReach.ts`). A weight on a joint the
  skin does not have is left out of the pages and told (`SKIN_JOINT_UNKNOWN`), one rule
  (`codec/encode/deformation.rs:leave_unknown_joints`) for a compiled skin — its skin of fewest
  joints — and a run-time cut — the skeleton its mesh is drawn through, the request's `SKIN_JOINTS`.
- `deformation.still`: of a skin that is not a soft body's, the box `[lo.x, lo.y, lo.z, hi.x, hi.y,
hi.z]` of the vertices no weight surely moves — none normal: the blend leaves a vertex whose
  weights total zero where it lies, and a GPU may flush a subnormal one to zero —, where their pages
  decode them, `[]` for none (`Balls::still`). The engine joins it to a posed skin's box
  (`browser/modules/deformation/posedBox.ts:posedSkinBox`); a record without it, older, bounds no
  posed skin. No format version moves: an optional key, 11 bytes where every vertex has a weight.
- `deformation.targets`: each morph target's largest displacement; `softVertices`, a soft body's
  simulation vertices, which has no ball.

- Flags: `FLAG_SKIN`, `FLAG_MORPH` (`codec/deform.rs`), `FLAG_SOFT_SOURCE` (`codec/lib.rs`).
- Writes `codec/encode/deformation.rs:page_deformation`; reads `codec/deform.rs:parse` (through
  `browser/geometry/codec/geometryPage.ts:decodeGeometryPage`),
  `browser/modules/deformation/soft/softSource.ts:cookedSoftSource`.
