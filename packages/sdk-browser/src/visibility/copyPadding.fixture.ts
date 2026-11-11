// The texts a session that draws no copy of a model's instances compiles, as they were before a copy
// carried any: the records name two words of their padding for a copy (`PageInfo.random`, `fade`,
// `../visibility/pageInfo.ts`; `PlacementInfo.random`, `../geometry/dag/info/placementInfoLayout.ts`),
// which take no byte more and which no text of such a session reads. Taking those names out gives
// back the text compiled before, which the tests compare with its old digest.

/** `text` with the names a copy's words take in the records' padding taken out. */
export const withoutCopyPadding = (text: string) =>
  text
    .replace(/(struct PageInfo\{[^}]*?)random:f32,fade:u32,\}/g, '$1}')
    .replace(/(struct PlacementInfo\{[^}]*?)random:f32,\}/g, '$1}')
