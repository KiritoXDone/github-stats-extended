import { queryByTestId } from "@testing-library/dom";
import { describe, expect, it } from "vitest";

import overview from "../src/api/overview.js";
import { renderOverviewCard } from "../src/cards/overview.js";
import type { StatsData, TopLangData } from "../src/fetchers/types.js";

const SAMPLE_STATS: StatsData = {
  name: "KiritoXD",
  totalPRs: 112,
  totalPRsMerged: 81,
  mergedPRsPercentage: 72.3,
  totalReviews: 14,
  totalCommits: 1842,
  totalIssues: 42,
  totalStars: 788,
  totalDiscussionsStarted: 0,
  totalDiscussionsAnswered: 0,
  contributedTo: 19,
  allTimeContributedTo: 24,
  totalPRsAuthored: 112,
  totalPRsCommented: 30,
  totalPRsReviewed: 14,
  totalIssuesAuthored: 42,
  totalIssuesCommented: 18,
  totalContributions: 1200,
  rank: { level: "A+", percentile: 15.5 },
};

const SAMPLE_LANGS: TopLangData = {
  "C++": { name: "C++", color: "#f34b7d", size: 35200, count: 4 },
  C: { name: "C", color: "#555555", size: 21600, count: 3 },
  Kotlin: { name: "Kotlin", color: "#A97BFF", size: 18400, count: 6 },
  TypeScript: { name: "TypeScript", color: "#3178c6", size: 12800, count: 5 },
  Go: { name: "Go", color: "#00ADD8", size: 7200, count: 2 },
  Python: { name: "Python", color: "#3572A5", size: 4800, count: 2 },
};

describe("renderOverviewCard and overview API", () => {
  it("renders unified 762x184 card with Stats on left and Top Languages on right", () => {
    const svg = renderOverviewCard(SAMPLE_STATS, SAMPLE_LANGS, {
      bg_color: "11161f",
      border_color: "262c36",
      title_color: "f0f6fc",
      icon_color: "a78bfa",
      text_color: "9ca3af",
      ring_color: "a78bfa",
      border_radius: 10,
    });

    document.body.innerHTML = svg;
    expect(svg).toContain('width="762"');
    expect(svg).toContain('height="184"');
    expect(svg).toContain('x1="392"');
    expect(queryByTestId(document.body, "header")?.textContent).toBe(
      "KiritoXD's GitHub Overview",
    );
    expect(
      queryByTestId(document.body, "overview-stat-stars")?.textContent,
    ).toContain("788");
    expect(
      queryByTestId(document.body, "overview-stat-commits")?.textContent,
    ).toContain("1.8k");
    expect(
      queryByTestId(document.body, "overview-stat-commits")?.getAttribute(
        "data-total",
      ),
    ).toBe("1842");
    expect(queryByTestId(document.body, "overview-rank")?.textContent).toBe(
      "A+",
    );
    expect(
      queryByTestId(document.body, "overview-lang-0")?.textContent,
    ).toContain("C++");
    expect(
      queryByTestId(document.body, "overview-lang-2")?.textContent,
    ).toContain("Kotlin");
  });

  it("hides excluded languages and supports hide_rank", () => {
    const svg = renderOverviewCard(SAMPLE_STATS, SAMPLE_LANGS, {
      hide: ["C"],
      hide_rank: true,
    });

    document.body.innerHTML = svg;
    expect(queryByTestId(document.body, "overview-rank-ring")).toBeNull();
    expect(document.body.textContent).not.toContain("C 21");
  });

  it("validates query params in overview api handler", async () => {
    const badColor = await overview({
      username: "KiritoXDone",
      bg_color: "invalid",
    });
    expect(badColor.status).toBe("error - permanent");

    const badCount = await overview({
      username: "KiritoXDone",
      langs_count: "abc",
    });
    expect(badCount.status).toBe("error - permanent");
  });
});
