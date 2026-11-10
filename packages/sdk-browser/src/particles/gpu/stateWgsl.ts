import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** A pool's state as the step writes it: the window (`PARTICLE_STATE_HEAD`), then the slots. */
export const STATE_WGSL = wgslBlock(
  'STATE_WGSL',
  [],
  `
struct Particle { position: vec4f, velocity: vec4f, shape: vec4f, color: vec4f }
struct Window { vertices: u32, instances: u32, firstVertex: u32, firstInstance: u32, first: u32, pad0: u32, pad1: u32, pad2: u32 }
struct State { window: Window, particles: array<Particle> }`,
)
