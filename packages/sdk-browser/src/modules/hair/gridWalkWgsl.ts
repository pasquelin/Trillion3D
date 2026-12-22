import { wgslFn } from '../../../../math/src/wgsl/decl.ts'

/** One step of a digital differential analyser over a grid: `at` holds the cell walked to (`xy`) and the distance to the next boundary along
 *  each axis (`zw`), returned a step further. The cell whose next boundary is nearer along x is left there, a tie along y: the cell steps by
 *  `step` along that axis, and the distance there grows by `delta`. By value: two pointers into one walk alias, which WGSL refuses. */
export const gridWalkAdvance = wgslFn(
  'gridWalkAdvance',
  [],
  `fn gridWalkAdvance(at:vec4f,delta:vec2f,step:vec2f)->vec4f{
 if(at.z<at.w){return at+vec4f(step.x,0.0,delta.x,0.0);}
 return at+vec4f(0.0,step.y,0.0,delta.y);
}`,
)
