// A pool drawn as one ribbon (`ParticleBirth.ribbon`), as Niagara's ribbon renderer joins an
// emitter's particles in their order (`NiagaraRibbonVertexFactory.ush`, its screen facing): its live
// particles in birth order — the list its order leaves (`depthSortWgsl.ts`, the key `'birth'`) —, two
// vertices each, across the band its way along the ribbon and the view's axis leave, its half width
// the particle's size; a picture's U along the ribbon — by segment from the newest, or by age —, its
// V across.
import type { DrawModules } from './moduleSet.ts'

/** The picture's U of the list's particle `k` of `total`, at share `life` of its life. */
const ALONG: Record<Exclude<DrawModules['ribbon'], 'none'>, string> = {
  segments: 'f32(total - 1u - k) / f32(total - 1u)',
  age: 'life',
}

/**
 * The vertex stage's text of a ribbon, `dead` what it returns for a vertex drawn nowhere: vertex `v`
 * is side `v & 1` of the list's particle `v / 2`, its way the line from the particle before it to the
 * one after it in the list — from itself at the ends —, the band across that way and the view's axis,
 * the view's right where the way runs along the view; a list of fewer than two draws nothing. The
 * disc's falloff (`texelText`) reads the corner across alone.
 */
export const ribbonVertexText = (m: DrawModules, dead: string, look: string) => `
  let total = sorted.head[0] / 2u;
  let k = min(v >> 1u, max(total, 1u) - 1u);
  let p = state.particles[draw.base + sorted.slots[k]];
  var o: Out;
  o.at = vec4f(2, 2, 2, 1);
  if (total < 2u || !(p.position.w < p.velocity.w)) { return ${dead}; }
  let side = f32(v & 1u) * 2.0 - 1.0;
  o.corner = vec2f(0.0, side);
  let life = p.position.w / p.velocity.w;${look}
  let ahead = state.particles[draw.base + sorted.slots[min(k + 1u, total - 1u)]].position.xyz;
  let behind = state.particles[draw.base + sorted.slots[max(k, 1u) - 1u]].position.xyz;
  let across = cross(ahead - behind, draw.forward);
  let span = length(across);
  let axis = select(draw.right, across / span, span > DIVISOR_FLOOR);
  o.local = p.position.xyz + axis * (side * p.shape.x * grow);
  o.at = draw.clip * vec4f(o.local, 1);${
    m.ribbon === 'none' || m.flipbook === 'none'
      ? ''
      : `
  o.frames = vec4f(${ALONG[m.ribbon]}, 0.5 - 0.5 * side, 0.0, 0.0);`
  }`
