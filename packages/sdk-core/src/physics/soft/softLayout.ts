export const SOFT_VERTEX_WORDS = 4
/** Words of SOFT before its vertices: after its counts, `carries`, the engine id of the page's soft
 *  body it replaces at another scale (`NO_INDEX` for none), whose vertices' places and velocities
 *  it goes on from, scaled (`physics-jolt-wasm/src/softPlacement.h`), the filter the soft body is
 *  made with (`FILTER_WORDS`, `layout.ts`), then what the module reckons its skin's hold from at
 *  any step (`SoftRecord.vertexMass` and `area`, two floats; 0 for no hold). */
export const SOFT_WORDS = 26
/**
 * The soft bodies after a step (`jolt_soft`): per body that moved since it was last written, `engine
 * id, vertex count`, then per vertex `x, y, z` in the geometry's own frame.
 */
export const SOFT_STATE_WORDS = 2
