/** The size of a primed draw of an image of `width × height`, its targets shifted right by `shift`
 *  and never under a pixel. */
export const primedExtent = (value: number, shift: number) => Math.max(1, value >> shift)
