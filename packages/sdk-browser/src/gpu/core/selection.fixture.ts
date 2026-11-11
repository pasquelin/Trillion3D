import type { CutRequests, SelectionResult } from './selection.ts'

/** The first `count` ranks of a list read by its count, as an array. */
export const countedList = (list: ArrayLike<number>, count: number) =>
  Array.from({ length: count }, (_, at) => list[at])

/** A readback's requests — their pages, counts and priorities — read by their count, as arrays. */
export const countedRequests = ({ pages, counts, priorities, count }: CutRequests) =>
  [pages, counts, priorities].map((list) => countedList(list, count))

/** The pages a readback's requests name, in their order, as an array: what a test compares. */
export const askedPages = (result: Pick<SelectionResult, 'pageIds' | 'pageCount'>) =>
  countedList(result.pageIds, result.pageCount)
