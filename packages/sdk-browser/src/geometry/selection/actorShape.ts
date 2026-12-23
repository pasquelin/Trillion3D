import type { DagRoot } from '../dag/types.ts'

/** The links of `root`'s groups, and its culling hierarchy: its own, or, for an HLOD actor whose records
 *  come with its cell (`LateActor`), what is made of them while they are in. */
export const structureOf = ({ structure, hlod }: Pick<DagRoot, 'structure' | 'hlod'>) =>
  structure ?? hlod?.late?.made?.structure
export const hierarchyOf = ({ culling, hlod }: Pick<DagRoot, 'culling' | 'hlod'>) =>
  culling ?? hlod?.late?.made?.culling
