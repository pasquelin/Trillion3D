/** What the mark a lit texel of the nearest translucent layer carries says besides that it is lit
 *  (`frontLightWgsl.ts` writes it, the blend's fragments read it, `blend/fragmentWgsl.ts`): the
 *  sampled light of the layer holds no diffuse light (`specularOnly`: the translucent light volume's, which
 *  the fragment adds), or holds no sun (`sunsApart`: the directional lights stay with the forward
 *  loop). The mark is their sum on one: 1, 3, 5 or 7. */
export const FRONT_MARK = { lit: 1, specularOnly: 2, sunsApart: 4 } as const
