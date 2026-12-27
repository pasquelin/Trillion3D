/** A culling node's fields in its row of `CULLING_STRIDE` numbers: its box (min, max), its LOD
 *  sphere, its error ceiling (-1 over a subtree holding a root), its least own error, its first
 *  child and child count, its first page and page count (`page-codec-wasm/src/culling.rs`). */
export const CULL_MIN = 0,
  CULL_MAX = 3,
  CULL_SPHERE = 6,
  CULL_CEIL = 10,
  CULL_FLOOR = 11,
  CULL_FIRST_CHILD = 12,
  CULL_CHILD_COUNT = 13,
  CULL_FIRST_PAGE = 14,
  CULL_PAGE_COUNT = 15
