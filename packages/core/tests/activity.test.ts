import nock from "nock";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import activity from "../src/api/activity.js";
import { parseActivitySnapshot } from "../src/fetchers/activity.js";
import { fetchOverviewStats } from "../src/fetchers/stats.js";

vi.mock(import("../src/fetchers/stats.js"), () => ({
  fetchOverviewStats: vi.fn(),
}));

const username = "octocat";
const now = Date.parse("2026-12-23T09:00:00Z");
const github = vi.mocked(fetchOverviewStats, { partial: true });
const archive = {
  username,
  overview: {
    rankLevel: "B+",
    stats: { stars: { value: "3.2k" }, commits: { count: 7001 } },
  },
  tokens: { total: "41.2B" },
  ghfind: { score: "Lv.79" },
  history: [
    { date: "2026-12-10", stars: "2.8k", commits: "6k", tokens: "39B" },
    { date: "2026-12-22", stars: 3210, commits: 7001, tokens: 41_200_000_000 },
  ],
};
const profile = () =>
  nock("https://raw.githubusercontent.com").get(
    "/octocat/octocat/main/data/snapshot.json",
  );
const usage = () => nock("https://tokens.ci").get("/api/users/octocat");
const score = () => nock("https://ghfind.com").get("/api/score/octocat");

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  github.mockReset().mockResolvedValue({
    totalStars: 3277,
    totalCommits: 7093,
    rank: { level: "A+", percentile: 7 },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("activity card", () => {
  it.each(["wide", "compact"])(
    "merges fresh totals with the %s UTC series",
    async (layout) => {
      profile().reply(200, {
        ...archive,
        history: [
          ...archive.history,
          { date: "2026-12-23", stars: "100", commits: "200", tokens: "10" },
        ],
      });
      usage().reply(200, {
        user: { username },
        stats: { totalTokens: 44_461_543_193 },
      });
      const result = await activity(
        { username, layout, theme: "dark" },
        "user-pat",
      );
      expect(github).toHaveBeenCalledWith(
        username,
        true,
        [],
        ["OWNER", "ORGANIZATION_MEMBER", "COLLABORATOR"],
        "user-pat",
      );
      expect(result.status).toBe("success");
      const doc = new DOMParser().parseFromString(
        result.content,
        "image/svg+xml",
      );
      expect(doc.documentElement.getAttribute("width")).toBe(
        layout === "wide" ? "960" : "480",
      );
      expect(
        doc.querySelector('[data-testid="activity-stars"]')?.textContent,
      ).toBe("3.3k");
      expect(
        doc.querySelector('[data-testid="activity-commits"]')?.textContent,
      ).toBe("7.1k");
      expect(
        doc.querySelector('[data-testid="activity-tokens"]')?.textContent,
      ).toBe("44.46B");
      expect(doc.querySelector("title")?.textContent).toContain(
        "Stars 3,277 · Commits 7,093 · Agent tokens 44,461,543,193",
      );
      expect(doc.querySelectorAll("circle")).toHaveLength(3);
      for (const path of doc.querySelectorAll("path[stroke-linejoin]")) {
        expect(path.getAttribute("d")?.match(/L/g)).toHaveLength(2);
      }
      expect(result.content).toContain("#eeeeef");
      expect(result.content).not.toMatch(/NaN|undefined|Infinity|user-pat/);
    },
  );

  it("omits trailing zeros on whole thousands and millions", async () => {
    profile().reply(404);
    github.mockResolvedValueOnce({ totalStars: 999, totalCommits: 7000 });
    usage().reply(200, {
      user: { username },
      stats: { totalTokens: 2_000_000 },
    });
    const { content } = await activity({ username });
    expect(content).toContain(">999</text>");
    expect(content).toContain(">7k</text>");
    expect(content).toContain(">2M</text>");
  });

  it("shows the overview grade and ghfind level without a PR scan or tokens request", async () => {
    profile().reply(200, archive);
    score().reply(200, { username, score: 90 });
    const scan = nock("https://ghfind.com")
      .get("/api/scan")
      .query(true)
      .reply(200, {});
    const tokens = usage().reply(500);
    const result = await activity({
      username,
      view: "badges",
      layout: "compact",
    });
    expect(result.status).toBe("success");
    expect(result.content).toContain("GitHub rank A+ · ghfind Lv.90");
    expect(result.content).not.toContain("Lv.79");
    expect(scan.isDone()).toBe(false);
    expect(tokens.isDone()).toBe(false);
  });

  it("falls back independently and never plots yesterday's total as today's", async () => {
    profile().reply(200, archive);
    usage().reply(503);
    const result = await activity({ username });
    expect(result.status).toBe("error - temporary");
    expect(result.content).toContain(">3.3k</text>");
    expect(result.content).toContain("41.2B");
    const doc = new DOMParser().parseFromString(
      result.content,
      "image/svg+xml",
    );
    expect(
      doc
        .querySelector('[data-testid="trend-tokens"] circle')
        ?.getAttribute("cx"),
    ).toBe("97.8");
    expect(
      doc
        .querySelector('[data-testid="trend-stars"] circle')
        ?.getAttribute("cx"),
    ).toBe("106");
  });

  it("uses archived badges on failure and keeps a real level zero", async () => {
    github.mockRejectedValue(new Error("temporary failure"));
    profile().twice().reply(200, archive);
    score().reply(404);
    score().reply(200, { username, score: 0 });
    const query = { username, view: "badges" };
    expect((await activity(query)).content).toContain(
      "GitHub rank B+ · ghfind Lv.79",
    );
    expect((await activity(query)).content).toContain(
      "GitHub rank B+ · ghfind Lv.0",
    );
  });

  it("does not invent trends or zeroes for a missing archive or an unavailable service", async () => {
    profile().reply(404);
    usage().reply(404);
    const result = await activity({ username });
    expect(result.content).toContain(">—</text>");
    expect(result.content).not.toMatch(/<circle|Something went wrong/);
  });

  it("rejects malformed usernames, themes and layouts before calling GitHub", async () => {
    for (const query of [
      {},
      { username: "../other" },
      { username, theme: "blue" },
      { username, layout: "small" },
      { username, view: "other" },
    ]) {
      expect((await activity(query)).status).toBe("error - permanent");
    }
    expect(github).not.toHaveBeenCalled();
  });

  it("validates untrusted archive data, filters dates and preserves real zeroes", () => {
    expect(parseActivitySnapshot(archive, "other", now)).toBeUndefined();
    const snapshot = parseActivitySnapshot(
      {
        username,
        overview: { rankLevel: "<script>" },
        ghfind: { score: "Lv.500" },
        history: [
          null,
          { date: "2026-12-09" },
          { date: "2026-12-24" },
          { date: "not-a-date" },
          { date: "2026-12-22", stars: 31 },
          {
            date: "2026-12-10",
            stars: "3.1k",
            commits: "1,234",
            tokens: "1.23B",
            counts: { stars: 3119, tokens: 1_231_234_567 },
          },
          { date: "2026-12-22", stars: 0, commits: "bad", tokens: -5 },
        ],
      },
      username,
      now,
    );
    expect(snapshot?.rank).toBeUndefined();
    expect(snapshot?.level).toBeUndefined();
    expect(snapshot?.history).toEqual([
      { day: 0, stars: 3119, commits: 1234, tokens: 1_231_234_567 },
      { day: 12, stars: 0, commits: undefined, tokens: undefined },
    ]);
  });
});
