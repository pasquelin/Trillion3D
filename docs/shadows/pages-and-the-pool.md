# Pages and the pool

Every map is virtual: a page table over a fixed pool page pool in two slices, dynamic and
static. The sizes are tuning values the engine declares, each with its reason, in
`pagedShadow/constants.ts` (`PAGED_SHADOW_PAGE_TEXELS`, `PAGED_SHADOW_LEVEL0_PAGES`, `PAGED_SHADOW_MIPS`, `PAGED_SHADOW_POOL_PAGES`); the
buffers are `pagedShadow/resources.ts`. A light takes no page of its own: the pixels mark the pages they
read, only those are allocated and drawn, and a page nobody marks is evicted when a new one needs
room, in the order of the pool rank every GPU pool evicts by (`modules/shadows/pagedShadow/freePagesWgsl.ts`). The set is made at the first lit frame with a casting light, sized for the lights that cast
(`modules/shadows/pagedShadow/frame/enginePagedShadow.ts:fullMapsFor`), and grows with its cache kept
(`modules/shadows/pagedShadow/frame/pagedShadowGrant.ts:growEnginePagedShadow`).
