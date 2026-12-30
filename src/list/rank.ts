import {LexoRank} from 'lexorank'

/** The field that holds a document's place: the one `@sanity/orderable-document-list` writes. */
export const RANK_FIELD = 'orderRank'

/** An entry of an ordered level: `rank` is what is stored, if anything. */
export type Ranked = {id: string; rank?: string | null}

const min = LexoRank.min()
const max = LexoRank.max()

function parse(rank: unknown): LexoRank | null {
  if (typeof rank !== 'string') return null
  try {
    const parsed = LexoRank.parse(rank)
    // Ranks of another bucket sort elsewhere: they are made again rather than compared.
    return parsed.toString() === rank && parsed.getBucket().equals(min.getBucket()) ? parsed : null
  } catch {
    return null
  }
}

const below = (a: LexoRank, b: LexoRank) => a.toString() < b.toString()

function between(low: LexoRank, high: LexoRank): LexoRank {
  const middle = low.between(high)
  if (!below(low, middle) || !below(middle, high)) throw new Error('No rank left between two neighbours')
  return middle
}

const after = (rank: LexoRank): LexoRank => {
  const next = rank.genNext()
  return below(rank, next) && below(next, max) ? next : between(rank, max)
}

const before = (rank: LexoRank): LexoRank => {
  const previous = rank.genPrev()
  return below(previous, rank) && below(min, previous) ? previous : between(min, rank)
}

/** `count` ranks in order between two neighbours; a missing one is an open end of the list. */
function fill(low: LexoRank | null, high: LexoRank | null, count: number): LexoRank[] {
  if (count <= 0) return []
  if (low && high) {
    const middle = between(low, high)
    const left = Math.floor((count - 1) / 2)
    return [...fill(low, middle, left), middle, ...fill(middle, high, count - 1 - left)]
  }
  const ranks: LexoRank[] = []
  let last = low ?? high
  for (let index = 0; index < count; index += 1) {
    last = !last ? LexoRank.middle() : high ? before(last) : after(last)
    ranks.push(last)
  }
  return high ? ranks.reverse() : ranks
}

/** The indexes of the longest run of ranks already in order: those documents need no write. */
function inPlace(ranks: (LexoRank | null)[]): number[] {
  const tails: number[] = []
  const previous = new Array<number>(ranks.length).fill(-1)
  for (const [index, rank] of ranks.entries()) {
    if (!rank) continue
    let low = 0
    let high = tails.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (below(ranks[tails[middle]!]!, rank)) low = middle + 1
      else high = middle
    }
    if (low) previous[index] = tails[low - 1]!
    tails[low] = index
  }
  const kept: number[] = []
  for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index]!) kept.unshift(index)
  return kept
}

function assign(ranks: (LexoRank | null)[], kept: number[]): LexoRank[] {
  const stops = [-1, ...kept, ranks.length]
  return stops.slice(1).flatMap((stop, position) => {
    const start = stops[position]!
    const made = fill(ranks[start] ?? null, ranks[stop] ?? null, stop - start - 1)
    return stop < ranks.length ? [...made, ranks[stop]!] : made
  })
}

/**
 * The ranks to write so that `order` sorts as given: as few as possible. Missing, broken or duplicate
 * ranks are repaired on the way, and the whole level is ranked again when no room is left.
 */
export function rankPatches(order: Ranked[]): Map<string, string> {
  const ranks = order.map((entry) => parse(entry.rank))
  let next: LexoRank[]
  try {
    next = assign(ranks, inPlace(ranks))
  } catch {
    next = fill(null, null, order.length)
  }
  return new Map(
    order.flatMap(({id, rank}, index) => {
      const value = next[index]!.toString()
      return value === rank ? [] : [[id, value] as const]
    }),
  )
}

/** The rank of a new document, before the `first` stored one or after the `last`. */
export function newRank(edge: unknown, position: 'first' | 'last'): string {
  const rank = parse(edge)
  if (!rank) return LexoRank.middle().toString()
  return (position === 'first' ? before(rank) : after(rank)).toString()
}

/** Stored order: by rank, as GROQ's `order(orderRank)` does, the unranked ones last. */
export function byRank(a: Ranked, b: Ranked): number {
  if (!a.rank || !b.rank) return Number(!a.rank) - Number(!b.rank)
  return a.rank < b.rank ? -1 : Number(a.rank > b.rank)
}
