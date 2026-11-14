// What the TAA pixel's reads run over (`taaPixel.ts`, #1598): the programs of the temporal pass's
// history update and shading rejection as the engine made them — their text, entry and constants,
// from the shader modules and pipelines it creates — and, at each of their dispatches, the groups the
// engine bound for it: the image's own, the last dispatch of each being the image's. Hooked once a
// process, before the page opens, through the bench's one way of looking at the WebGPU calls
// (`hookAfter`); a pass of another program costs a map read.
import { hookAfter, onMade, type Proto } from '../page/hook.ts'

/** The programs read, by what their text holds: the update's last cut, the rejection's entry. */
export type TaaKind = 'update' | 'reject'
export const kindOfCode = (code: string): TaaKind | null =>
  code.includes('// @cut dither keep:') && code.includes('fn resolve(')
    ? 'update'
    : code.includes('fn rejectShading(')
      ? 'reject'
      : null

/** A program as a pipeline was made of it. */
export interface TaaProgram {
  kind: TaaKind
  code: string
  constants: Record<string, number>
}
/** A dispatch of one: its pipeline, its program and the groups bound when it ran. */
export interface TaaDispatch {
  pipeline: GPUComputePipeline
  program: TaaProgram
  groups: (GPUBindGroup | undefined)[]
}

const codes = new WeakMap<object, string>()
const programs = new WeakMap<object, TaaProgram>()
/** What a compute pass encoder holds bound: its pipeline and its groups by index. */
const passes = new WeakMap<
  object,
  { pipeline: object | null; groups: (GPUBindGroup | undefined)[] }
>()
/** The last dispatch of each program. */
export const taaDispatches: Partial<Record<TaaKind, TaaDispatch>> = {}
let armed = false

const stateOf = (pass: object) => {
  let state = passes.get(pass)
  if (!state) passes.set(pass, (state = { pipeline: null, groups: [] }))
  return state
}

/** Hooks the WebGPU globals `g`: module and pipeline creation, a compute pass's pipeline, groups and dispatches. Once a process. */
export function armTaaPixel(
  g = globalThis as unknown as Record<string, { prototype: Proto } | undefined>,
) {
  if (armed) return
  armed = true
  const device = g.GPUDevice?.prototype
  hookAfter(device, 'createShaderModule', (_s, [d], made) => {
    const { code } = d as GPUShaderModuleDescriptor
    if (kindOfCode(code)) codes.set(made as object, code)
  })
  const pipeline = (_s: object, [d]: never[], made: unknown) => {
    const { module, constants } = (d as GPUComputePipelineDescriptor).compute
    const code = codes.get(module)
    const kind = code && kindOfCode(code)
    if (!kind) return
    const program = { kind, code, constants: { ...(constants as Record<string, number>) } }
    onMade(made, (p) => programs.set(p, program))
  }
  hookAfter(device, 'createComputePipeline', pipeline)
  hookAfter(device, 'createComputePipelineAsync', pipeline)
  const pass = g.GPUComputePassEncoder?.prototype
  hookAfter(pass, 'setPipeline', (self, [p]) => void (stateOf(self).pipeline = p as object))
  hookAfter(pass, 'setBindGroup', (self, [at, group]) => {
    stateOf(self).groups[at as number] = group as GPUBindGroup | undefined
  })
  for (const name of ['dispatchWorkgroups', 'dispatchWorkgroupsIndirect'])
    hookAfter(pass, name, (self) => {
      const state = passes.get(self)
      const program = state?.pipeline ? programs.get(state.pipeline) : undefined
      if (!program) return
      const groups = [...state!.groups]
      taaDispatches[program.kind] = {
        pipeline: state!.pipeline as GPUComputePipeline,
        program,
        groups,
      }
    })
}
