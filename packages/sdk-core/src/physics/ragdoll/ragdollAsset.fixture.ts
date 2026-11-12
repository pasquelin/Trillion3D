import type { RagdollPart } from './ragdollAsset.ts'

/** A part on `bone` under `parent` of every field — the contract's whole shape —, a spine part
 *  unless `change` says otherwise. */
export const part = (
  bone: number,
  parent: number,
  change: Partial<RagdollPart> = {},
): RagdollPart => ({
  bone,
  parent,
  role: 'spine',
  side: 0,
  center: [0, 0.1, 0],
  rotation: [0, 0, 0, 1],
  radius: 0.1,
  halfHeight: 0.05,
  mass: 10,
  joint: {
    position: [0, 0, 0],
    twistAxis: [0, 1, 0],
    planeAxis: [1, 0, 0],
    normalHalfCone: 0.5,
    planeHalfCone: 0.5,
    twistMin: -0.2,
    twistMax: 0.2,
    planeCentre: 0.25,
    normalCentre: -0.25,
    soft: { margin: 0.1, frequency: 4, damping: 1 },
  },
  ...change,
})
