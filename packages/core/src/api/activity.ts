import { renderActivityBadges, renderActivityCard } from "../cards/activity.js";
import { renderError } from "../common/render.js";
import { WINDOW_DAYS, fetchActivitySnapshot } from "../fetchers/activity.js";
import { fetchGhfindStats } from "../fetchers/ghfind.js";
import { fetchOverviewStats } from "../fetchers/stats.js";
import { fetchTokensStats } from "../fetchers/tokens.js";

import type { ApiResult } from "./api-result.js";

interface ActivityQuery {
  username?: string;
  theme?: string;
  layout?: string;
  view?: string;
}

// A slow source must not prevent GitHub's image proxy from getting the card.
const optional = async <T>(request: Promise<T>): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
          resolve(undefined);
        }, 4500);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
};

export default async (
  {
    username = "",
    theme = "light",
    layout = "wide",
    view = "totals",
  }: ActivityQuery,
  pat: string | null = null,
): Promise<ApiResult> => {
  if (
    typeof username !== "string" ||
    !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(username) ||
    !["wide", "compact"].includes(layout) ||
    !["totals", "badges"].includes(view) ||
    !["light", "dark"].includes(theme)
  ) {
    return {
      status: "error - permanent",
      content: renderError({
        message: "Invalid activity card parameters",
        secondaryMessage: "Check username, layout, view and theme.",
      }),
    };
  }

  const dark = theme === "dark";
  const now = Date.now();
  // The scope matches the archived overview. A different scope would break the trends.
  const github = optional(
    fetchOverviewStats(
      username,
      true,
      [],
      ["OWNER", "ORGANIZATION_MEMBER", "COLLABORATOR"],
      pat,
    ),
  );
  const archive = optional(fetchActivitySnapshot(username, now));

  if (view === "badges") {
    const [stats, snapshot, ghfind] = await Promise.all([
      github,
      archive,
      optional(fetchGhfindStats({ username, includePrStats: false })),
    ]);
    return {
      status: stats && ghfind ? "success" : "error - temporary",
      content: renderActivityBadges(
        stats?.rank.level ?? snapshot?.rank,
        ghfind?.score ?? snapshot?.level,
        dark,
        layout === "compact",
      ),
    };
  }

  const [stats, snapshot, usage] = await Promise.all([
    github,
    archive,
    optional(fetchTokensStats({ username })),
  ]);
  const totals = {
    stars: stats?.totalStars ?? snapshot?.stars,
    commits: stats?.totalCommits ?? snapshot?.commits,
    tokens: usage?.totalTokens ?? snapshot?.tokens,
  };

  // Replace only the current day's fresh readings. Never plot an older fallback as new.
  const history = snapshot?.history ?? [];
  const day = WINDOW_DAYS - 1;
  const saved = history.find((row) => row.day === day);
  const previous = history.filter((row) => row.day < day);
  previous.push({
    day,
    stars: stats?.totalStars ?? saved?.stars,
    commits: stats?.totalCommits ?? saved?.commits,
    tokens: usage?.totalTokens ?? saved?.tokens,
  });
  const fallback = [];
  if (!stats) {
    fallback.push("GitHub");
  }
  if (!usage) {
    fallback.push("tokens.ci");
  }
  return {
    status: fallback.length ? "error - temporary" : "success",
    content: renderActivityCard(totals, previous, {
      dark,
      compact: layout === "compact",
      fallback,
    }),
  };
};
