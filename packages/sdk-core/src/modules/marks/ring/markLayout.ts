/**
 * THE WORDS OF A TYRE MARK'S NODE, one point of a strip a tyre laid (`./layMarks.ts`), twelve floats
 * in the ring (`MarkStore.nodes`) and in the GPU's copy of it, where the marks' program reads them
 * as three `vec4f` (`packages/sdk-browser/src/modules/marks/markWgsl.ts`): the contact point in the
 * world, the ground's normal there, the half width of the strip, the share of rubber and of print it
 * lays (0 to 1; a print below 0 is a track's links, its share the opposite), the world's time it was
 * laid at, how far along its strip it stands counted in its tread's pitches (the tread's phase),
 * and the ring index of the node before it on its strip, −1 for a strip's first. A segment is drawn
 * from a node's previous one to it: a node alone draws nothing.
 */
export const MARK_NODE = {
  x: 0,
  y: 1,
  z: 2,
  normalX: 3,
  normalY: 4,
  normalZ: 5,
  halfWidth: 6,
  rubber: 7,
  print: 8,
  birth: 9,
  tread: 10,
  previous: 11,
} as const
/** Floats of a node. */
export const MARK_NODE_WORDS = 12
/** A strip's first node: none before it. */
export const NO_PREVIOUS = -1
/** A node's tread's phase is kept modulo it: a 32-bit float holds it to a thousandth of a pitch,
 *  and the pattern repeats every pitch. */
export const TREAD_PERIOD = 4096

/** The share of the ring, from its oldest node, a full ring fades out over: a node about to be
 *  written over is drawn faint already, never cut off at once. */
export const RING_FADE_SHARE = 1 / 16
