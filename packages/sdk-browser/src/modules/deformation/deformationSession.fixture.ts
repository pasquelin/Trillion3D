// A WebGPU session's preparation state for the deformation module's proofs
// (`deformationTurn.test.ts`, `deformationStop.test.ts`, `prepare.test.ts`): its roots, its word on
// the module, the pool's layout spied.
import * as G from '../../scene/host/graph/graph.fixture.ts'
import type { SlotGate } from '../../session/world/worldModules.ts'
import { prepareDeformationGeometry } from './prepare.ts'
import { followDeformationGate } from './growth.ts'

/** A page whose node morphs: a root standing on it deforms. */
export const morphed = () => ({
  attributes: G.triangleAttributes(),
  drawSource: { node: { morphTargetInfluences: [0] }, dynamic: false },
})

/** A page nothing moves. */
export const still = () => ({ attributes: G.triangleAttributes() })

/** A root of the session: its pages, its world, its pages' results once it deforms, the measure
 *  of what moves its pages and whether a class move parked it. */
type Root = {
  pages: object[]
  world: object
  deformationOutputs?: unknown[]
  deformation?: { joints: number[]; targets: number[] }
  retired?: boolean
}

/** A root that joins the session later, over a page that morphs. */
export const joiningRoot = (): Root => ({ pages: [morphed()], world: {} })

/** The preparation state of a session under `context`, over `pages` and `roots`, with no copy. */
export const preparationState = <C extends object>(
  context: C,
  pages: object[],
  roots: object[] = [],
) => ({
  context,
  vis: { geometryBlocks: new Map() } as Record<string, unknown> & {
    geometryBlocks: Map<never, never>
  },
  layout: { selectionRoots: roots, clusters: { placementInfo: { layOut() {} } } },
  setup: {
    worlds: { of: () => undefined },
    blendCopies: [],
    allPages: pages,
    deformationBlocks: [] as unknown[],
  },
  blendState: { blendGpu: [] },
  run: { lost: false, gate: { resourcesChanged() {} } },
})

/**
 * A WebGPU session's prepare state on `device`, over the roots of `pages` — one each —, under the
 * module's word `gate`: the pool's tail laid out again counted by the code it was laid out for
 * (`laid`, after the preparation), the refusals said (`failed`).
 */
export function sessionOf(device: GPUDevice, gate: SlotGate, pages: object[]) {
  const roots: Root[] = pages.map((page) => ({ pages: [page], world: {} }))
  const failed: string[] = []
  const rt = {
    ...preparationState({ deformationGate: gate }, pages, roots),
    gpu: { device },
    signal: new AbortController().signal,
    diag: { diagnosticFailure: (phase: string) => void failed.push(phase) },
  }
  const laid: { code: unknown; whole: boolean }[] = []
  /** The preparation done, the pool's layout spied: what a turn asks of it is counted. */
  const prepared = async () => {
    await prepareDeformationGeometry(rt as never, device)
    rt.vis.extendGeometry = (_: unknown, code: unknown, whole: boolean) =>
      laid.push({ code, whole }) > 0
  }
  const deformation = () =>
    rt.vis.deformation as {
      still: boolean
      rested: boolean
      any: boolean
      base: number
      rowWord(rank: number): number
    }
  return { rt, roots, failed, laid, prepared, deformation }
}

/** The turn told to the session (`followDeformationGate`), whether it may change the image. */
export const follow = (rt: object) => followDeformationGate(rt as never)

