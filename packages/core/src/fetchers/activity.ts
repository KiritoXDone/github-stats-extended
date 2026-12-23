import axios from "axios";

export const WINDOW_DAYS = 14;
const DAY = 86_400_000;

export interface ActivityTotals {
  stars: number | undefined;
  commits: number | undefined;
  tokens: number | undefined;
}

export interface DailyTotals extends ActivityTotals {
  day: number;
}

interface Snapshot {
  username?: unknown;
  history?: Array<{
    date?: unknown;
    stars?: unknown;
    commits?: unknown;
    tokens?: unknown;
    counts?: Partial<ActivityTotals>;
  } | null>;
  overview?: {
    rankLevel?: unknown;
    stats?: {
      stars?: { count?: unknown; value?: unknown };
      commits?: { count?: unknown; value?: unknown };
    };
  };
  tokens?: { count?: unknown; total?: unknown };
  ghfind?: { score?: unknown };
}

// Older profile archives contain display strings such as "3.1k" and "44.4B".
const count = (input: unknown): number | undefined => {
  if (typeof input !== "number" && typeof input !== "string") {
    return undefined;
  }
  const match = /^(\d+(?:\.\d+)?)([KMBT]?)$/i.exec(
    String(input).replaceAll(",", ""),
  );
  if (!match) {
    return undefined;
  }
  const multipliers: Record<string, number> = {
    K: 1e3,
    M: 1e6,
    B: 1e9,
    T: 1e12,
  };
  const value = Math.round(
    Number(match[1]) * (multipliers[match[2]?.toUpperCase() ?? ""] ?? 1),
  );
  return Number.isSafeInteger(value) ? value : undefined;
};

/** Index readings by UTC day, retaining gaps and at most one reading per day. */
export const parseActivitySnapshot = (
  input: unknown,
  username: string,
  now: number,
) => {
  const data = input as Snapshot | null;
  if (
    typeof data?.username !== "string" ||
    data.username.toLowerCase() !== username.toLowerCase()
  ) {
    return undefined;
  }
  const firstDay = Math.floor(now / DAY) - WINDOW_DAYS + 1;
  const rows = new Map<number, DailyTotals>();
  if (Array.isArray(data.history)) {
    for (const row of data.history) {
      if (
        typeof row?.date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(row.date)
      ) {
        continue;
      }
      const date = Date.parse(row.date);
      const day = date / DAY - firstDay;
      if (
        !(day >= 0 && day < WINDOW_DAYS) ||
        new Date(date).toISOString().slice(0, 10) !== row.date
      ) {
        continue;
      }
      rows.set(day, {
        day,
        stars: count(row.counts?.stars) ?? count(row.stars),
        commits: count(row.counts?.commits) ?? count(row.commits),
        tokens: count(row.counts?.tokens) ?? count(row.tokens),
      });
    }
  }
  const stats = data.overview?.stats;
  const rank = data.overview?.rankLevel;
  const score = data.ghfind?.score;
  return {
    history: [...rows.values()].sort((a, b) => a.day - b.day),
    stars: count(stats?.stars?.count ?? stats?.stars?.value),
    commits: count(stats?.commits?.count ?? stats?.commits?.value),
    tokens: count(data.tokens?.count ?? data.tokens?.total),
    rank:
      typeof rank === "string" && /^(?:S|[ABC][+-]?)$/.test(rank)
        ? rank
        : undefined,
    level:
      typeof score === "string" && /^Lv\.(?:\d{1,2}|100)$/.test(score)
        ? Number(score.slice(3))
        : undefined,
  };
};

/** Read only the matching public profile archive. No GitHub credentials are sent. */
export const fetchActivitySnapshot = async (username: string, now: number) => {
  const { data } = await axios.get<unknown>(
    `https://raw.githubusercontent.com/${username}/${username}/main/data/snapshot.json`,
    { maxRedirects: 0, timeout: 2500, maxContentLength: 64 * 1024 },
  );
  return parseActivitySnapshot(data, username, now);
};
