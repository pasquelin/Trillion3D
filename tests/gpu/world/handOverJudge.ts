// How the hand-over proofs judge a play (`hand-over.gpu.ts`, `brush-rewrite.gpu.ts`), apart from the
// device: each frame's red pixels — the meshes painted unlit where a proof reads what a frame drew
// (`handOverPage.ts`) —, the frames each mesh was handed over at, those at which the row it moved to
// was cut with its geometry's levels, and whether the play ended on the row the settled world draws
// it from (`play`, `brushRewritePage.ts`).

/** A play: each frame's red pixels, the frames each mesh was handed over at, the settled image's red
 *  pixels and the meshes painted. */
export type Played = { reds: number[]; handOvers: number[][]; settled: number; meshes: number }

/** One mesh's play: the frames it was handed over at, those at which the row it moved to was cut
 *  with its geometry's levels, and whether the settled world draws it from the row it ended on. */
export type MeshPlay = { handOvers: number[]; refinedAt: number[]; ended: boolean }

/** The pixels of a one-pixel ring about each mesh's outline in the settled image, each taken as a
 *  disc of its share of `settled`: how far two rows of one geometry drawn whole lie apart — its one
 *  level, every cluster, and the level its view asks, whose error the cut keeps within one pixel
 *  (`pixelError`, `docs/engine/webgpu-page-raster/the-cut.md`) —, two tessellations of one sphere a
 *  few tenths of a pixel apart. A mesh lost costs its whole disc, past it. */
const ringOf = (settled: number, meshes: number) =>
  meshes * 2 * Math.sqrt((Math.PI * settled) / meshes)

/** The first frame that draws every mesh whole — within a ring of the settled image —, -1 for none. */
export const firstWhole = ({ reds, settled, meshes }: Played) =>
  reds.findIndex((red) => red >= settled - ringOf(settled, meshes))

/** Why `played` loses a mesh once drawn whole — never drawn whole, or a frame from its first whole
 *  one (`firstWhole`) a ring under the settled image —, none where no frame does: the rule of a
 *  mesh that joins, on its one cut, as of one handed over (`brokenRule`). */
export function lostAfterWhole(played: Played) {
  const { reds, settled, meshes } = played
  const first = firstWhole(played),
    floor = settled - ringOf(settled, meshes)
  if (!(settled > 0) || first < 0) return `never drawn whole (${reds}; settled ${settled})`
  for (let at = first; at < reds.length; at++)
    if (reds[at] < floor) return `frame ${at} drew ${reds[at]} of ${settled}: a mesh lost`
  return undefined
}

/**
 * Why `played` breaks the rule of a hand-over — every frame draws each mesh whole, from the row it
 * leaves until the row it moves to draws at the level its view asks, from that row after —, none
 * where it holds. From the first frame that draws them whole (`firstWhole`): no frame loses a mesh
 * (a ring under the settled image); between two hand-overs every frame draws what the last of them
 * draws — a frame drawing part of a mesh, or a row drawn coarser at its swap and finer as its pages
 * land, differs —, within `slack` pixels, those a camera nudged at each frame may move across an
 * edge; the rows drawn last draw the settled image; and each mesh is handed over past that first
 * frame, inside the play.
 */
export function brokenRule(played: Played, slack: number) {
  const { reds, handOvers, settled } = played
  const lost = lostAfterWhole(played)
  if (lost) return lost
  const first = firstWhole(played)
  const late = handOvers.findIndex((frames) => !(frames[0] > first))
  if (late >= 0)
    return `mesh ${late} handed over at [${handOvers[late]}], drawn whole from ${first}: the play proves nothing`
  const ends = [...new Set(handOvers.flat())].sort((a, b) => a - b)
  ends.push(reds.length)
  let start = first
  for (const end of ends) {
    const steady = reds[end - 1]
    for (let at = start; at < end; at++)
      if (Math.abs(reds[at] - steady) > slack)
        return `frame ${at} drew ${reds[at]} where its rows draw ${steady} (frames ${start} to ${end - 1})`
    start = end
  }
  const last = reds[reds.length - 1]
  if (Math.abs(last - settled) > slack)
    return `its rows draw ${last} as the play ends, the settled image ${settled}`
  return undefined
}

/** Whether a mesh was last handed over to a row cut with its geometry's levels: what a play waits
 *  on. */
export const handedToLevels = ({ handOvers, refinedAt }: Omit<MeshPlay, 'ended'>) =>
  handOvers.length > 0 && refinedAt.at(-1) === handOvers.at(-1)

/**
 * Why a mesh's play did not end where the rule ends it, none where it did: handed over past frame
 * `after` — to a row cut with its levels where its geometry has some (`levels`), the newest row that
 * draws taken
 * (`packages/sdk-browser/src/session/world/seats.ts`, `handOver`) —, inside the play: the settled
 * world draws it from that row.
 */
export function endedAwry(
  { handOvers, refinedAt, ended }: MeshPlay,
  after: number,
  levels: boolean,
) {
  const last = handOvers.at(-1)
  if (last === undefined || last <= after)
    return `never handed over past frame ${after} (at [${handOvers}])`
  if (levels && !handedToLevels({ handOvers, refinedAt }))
    return `handed over at [${handOvers}], to its levels at [${refinedAt}]: the play ended on a row without them`
  if (!ended)
    return `handed over at [${handOvers}]: the settled world draws it from another row, handed over after the play`
  return undefined
}
