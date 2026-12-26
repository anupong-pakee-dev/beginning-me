/** `list` with the item at `from` moved to `to`. */
export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

/** Where the item at `from` lands when dropped at `y`, given the middle of every row before the drag. */
export function dropIndex(mids: readonly number[], from: number, y: number): number {
  return mids.reduce((n, mid, i) => (i !== from && mid < y ? n + 1 : n), 0);
}

/** The same for cards in a grid: the place whose centre is nearest to the moved card's centre. */
export function nearestIndex(centres: readonly { x: number; y: number }[], at: { x: number; y: number }): number {
  const far = centres.map((c) => Math.hypot(c.x - at.x, c.y - at.y));
  return far.indexOf(Math.min(...far));
}

/** Where item `i` sits while the item at `from` is held over `to`. */
export function placeWhile(i: number, from: number, to: number): number {
  return i === from ? to : i > from && i <= to ? i - 1 : i < from && i >= to ? i + 1 : i;
}

/** `to`, kept inside the run of neighbours that share `from`'s group (e.g. the same day). */
export function withinGroup(groups: readonly string[], from: number, to: number): number {
  let [lo, hi] = [from, from];
  while (lo > 0 && groups[lo - 1] === groups[from]) lo--;
  while (hi < groups.length - 1 && groups[hi + 1] === groups[from]) hi++;
  return Math.min(hi, Math.max(lo, to));
}

/**
 * Puts a rearranged part of a list back into the whole: the part's items take the places
 * they held between them, and everything else (e.g. income while arranging expenses) stays put.
 */
export function mergeOrder<T extends { id: string }>(all: readonly T[], ids: readonly string[]): T[] {
  const byId = new Map(all.map((x) => [x.id, x]));
  const next = ids.filter((id) => byId.has(id));
  const part = new Set(next);
  let i = 0;
  return all.map((x) => (part.has(x.id) ? byId.get(next[i++])! : x));
}
