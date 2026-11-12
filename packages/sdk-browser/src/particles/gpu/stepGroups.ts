// The groups an arena's steps and re-expressions bind (`stepEncode.ts`, `poolReshape.ts`), made
// again only when one of the buffers they bind is — the arena's grown (`Arena.generation`), the
// image's words grown (`StepSlots.generation`), the counts grown —, and the scene's depth group a
// colliding set binds beside them.
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { Arena, ArenaGroups } from './arena.ts'
import type { StepSlots } from './stepSlots.ts'
import type { stepLayouts } from './particleStep.ts'
import { ARENA_MEMBERS } from './stateWgsl.ts'
import { SET_HEAD, SIGHT, STEP } from './stepLayout.ts'
import { REFRAME } from './reframeWgsl.ts'

/** Bytes of the image's words a step, a plan or a colliding step binds from a dynamic offset: a
 *  round's every entry, set head or sight, as many as an arena holds members. */
export const WORDS_PAST = ARENA_MEMBERS * STEP.words * 4
const HEADS_BOUND = ARENA_MEMBERS * SET_HEAD.words * 4,
  SIGHTS_BOUND = ARENA_MEMBERS * SIGHT.words * 4

/** `arena`'s groups over the image's words `words` and the counts `counts`, made again where one of
 *  the buffers they bind was (`makeGroups`). It defines no function: one that reads its arguments
 *  makes V8 allocate a context at every call, the groups held or not. */
export function arenaGroups(
  device: GPUDevice,
  layouts: ReturnType<typeof stepLayouts>,
  arena: Arena,
  words: StepSlots,
  counts: GPUBuffer,
): ArenaGroups {
  const held = arena.groups
  if (
    held &&
    held.made === arena.generation &&
    held.words === words.generation &&
    held.counts === counts
  )
    return held
  return (arena.groups = makeGroups(device, layouts, arena, words, counts))
}

/** `arena`'s groups over `words` and `counts`, made (`arenaGroups`). */
function makeGroups(
  device: GPUDevice,
  layouts: ReturnType<typeof stepLayouts>,
  arena: Arena,
  words: StepSlots,
  counts: GPUBuffer,
): ArenaGroups {
  const run = (size: number) => ({ buffer: words.buffer!, size }),
    { state, params, partials, tables, args } = arena
  const group = (name: string, layout: GPUBindGroupLayout, entries: GPUBindingResource[]) =>
    device.createBindGroup({
      label: `${PARTICLES_PASS} ${name}`,
      layout,
      entries: sequentialEntries(entries),
    })
  const own = (...list: GPUBuffer[]) => list.map((buffer) => ({ buffer }))
  return {
    step: group('step', layouts.layout, [
      run(WORDS_PAST),
      ...own(params, state, partials, tables, counts),
    ]),
    bound: group('bound', layouts.boundLayout, [run(WORDS_PAST), ...own(state, partials, args)]),
    plan: group('plan', layouts.planLayout, [
      run(HEADS_BOUND),
      run(WORDS_PAST),
      ...own(state, partials, args),
    ]),
    reframe: group('reframe', layouts.reframeLayout, [run(REFRAME.words * 4), { buffer: state }]),
    made: arena.generation,
    words: words.generation,
    counts,
  }
}

/** The scene's depth of the image as a colliding set binds it beside its arena's groups, with the
 *  image's sights: its group, made again when the image's depth is another view or the words grew;
 *  none while the image has none. */
export function depthGroup(device: GPUDevice, layout: GPUBindGroupLayout) {
  let held: GPUTextureView | undefined,
    at = -1,
    made: GPUBindGroup | undefined
  return (view: GPUTextureView | undefined, words: StepSlots) => {
    if (!view) return undefined
    if (view !== held || at !== words.generation) {
      held = view
      at = words.generation
      made = device.createBindGroup({
        label: `${PARTICLES_PASS} scene depth`,
        layout,
        entries: sequentialEntries([view, { buffer: words.buffer!, size: SIGHTS_BOUND }]),
      })
    }
    return made
  }
}
