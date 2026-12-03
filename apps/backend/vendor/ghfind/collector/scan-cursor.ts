/** One owned public repo as stored in the cursor book. */
export interface CursorRepo {
  id: string;
  name: string;
  fullName: string;
  size: number;
  stars: number;
  forks: number;
  openIssues: number;
  description: string | null;
  pushedAt: string | null;
  language: string | null;
  topics: string[];
}

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Equal timestamps are not before the watermark. Same-second siblings stay. */
export function cursorBeforeWatermark(itemTime: string | null | undefined, watermark: string): boolean {
  const item = parseTimestamp(itemTime);
  const bound = parseTimestamp(watermark);
  if (item == null || bound == null) return true;
  return item < bound;
}

/** Stable dedupe key. Numeric GitHub id wins; full name is the fallback. */
export function repoCursorKey(repo: Pick<CursorRepo, "id" | "fullName" | "name">): string {
  const id = repo.id.trim();
  if (id) return `id:${id}`;
  const name = (repo.fullName || repo.name).trim().toLowerCase();
  return name ? `name:${name}` : "";
}

/**
 * Upsert a delta into the previous page. Never deletes. Newest `pushedAt`
 * first; same-second siblings both stay, ordered by repo id.
 */
export function mergeInventoryRepos(previous: CursorRepo[], delta: CursorRepo[]): CursorRepo[] {
  const byKey = new Map<string, CursorRepo>();
  for (const repo of previous) {
    const key = repoCursorKey(repo);
    if (key) byKey.set(key, repo);
  }
  for (const repo of delta) {
    const key = repoCursorKey(repo);
    if (key) byKey.set(key, repo);
  }
  return [...byKey.values()].sort(compareReposNewestFirst);
}

function compareReposNewestFirst(a: CursorRepo, b: CursorRepo): number {
  const left = parseTimestamp(a.pushedAt);
  const right = parseTimestamp(b.pushedAt);
  if (left != null && right != null && left !== right) return right - left;
  if ((left != null) !== (right != null)) return left != null ? -1 : 1;
  return repoCursorKey(b).localeCompare(repoCursorKey(a));
}
