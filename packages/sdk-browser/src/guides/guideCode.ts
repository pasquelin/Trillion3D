// The guides' code, a family on demand (`../session/host/families.ts`, #1353): the guide pass and
// the packer of what it uploads, one module so that the CDN bundle makes one chunk of it.
export { createWebgpuGuidePass } from './guidePass.ts'
export { packGroup } from './guidePack.ts'
