import { queryByTestId } from "@testing-library/dom";
import nock from "nock";
import { afterEach, describe, expect, it } from "vitest";

import ghfind from "../src/api/ghfind.js";
import { renderGhfindCard } from "../src/cards/ghfind.js";
import { CustomError, MissingParamError } from "../src/common/error.js";
import {
  fetchGhfindStats,
  parseGhfindRadarSvg,
  parseGhfindScanPrStats,
  parseGhfindScoreJson,
} from "../src/fetchers/ghfind.js";
import type { GhfindData } from "../src/fetchers/types.js";

const SAMPLE_RADAR_SVG_ZH = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="440" height="200" viewBox="0 0 440 200" data-variant="radar">
<text x="62" y="32">@kiritoxdone</text>
<text x="62" y="49">KiritoXD</text>
<text x="18" y="92">Lv.86</text>
<text x="128" y="92">↑7 周</text>
<text x="18" y="116">合体</text>
<text x="59" y="116">顶级开发者 · 一线水准</text>
<text x="18" y="134">前 5.2% · 第 1,602 / 31,186</text>
<polygon points="346.0,76.4 359.5,84.2 359.5,99.8 346.0,107.6 332.5,99.8 332.5,84.2" fill="none" stroke="#2a3757"/>
<polygon points="346.0,46.0 385.8,69.0 385.8,115.0 346.0,138.0 306.2,115.0 306.2,69.0" fill="none" stroke="#2a3757"/>
<polygon points="346.0,46.0 379.9,72.5 381.0,112.2 346.0,128.3 320.6,106.7 306.2,69.0" fill="#A97CF5" stroke="#A97CF5"/>
<g data-dimension="account_maturity"><text x="346" y="26">A</text></g>
<g data-dimension="original_project_quality"><text x="403.2" y="59">A</text></g>
<g data-dimension="contribution_quality"><text x="403.2" y="125">A</text></g>
<g data-dimension="ecosystem_impact"><text x="346" y="158">B</text></g>
<g data-dimension="community_influence"><text x="288.8" y="125">C</text></g>
<g data-dimension="activity_authenticity"><text x="288.8" y="59">A</text></g>
<text x="34" y="180">ghfind.com</text>
<text x="422" y="180">C++ · C · Kotlin</text>
</svg>`;

const SAMPLE_SCAN_JSON = {
  metrics: {
    username: "KiritoXDone",
    merged_pr_count: 81,
    impact_pr_count: 63,
    core_impact_pr_count: 55,
  },
  impact_repos: [
    { repo: "KiritoXDone/c001apk", stars: 99999, prs: 4 },
    { repo: "jlcodes99/cockpit-tools", stars: 20946, prs: 2 },
    { repo: "pingdotgg/t3code", stars: 88553, prs: 9 },
    { repo: "getpaseo/paseo", stars: 26972, prs: 11 },
    { repo: "shuaiplus/nodewarden", stars: 4430, prs: 1 },
  ],
};

const SAMPLE_UNRATED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="200">
<text x="220" y="106">@unknown</text>
<text x="220" y="128">Not yet rated</text>
</svg>`;

const SAMPLE_DATA: GhfindData = {
  username: "kiritoxdone",
  displayName: "KiritoXD",
  score: 86,
  weeklyDelta: "↑7 周",
  tier: "合体",
  rankSummary: "前 5.2% · 第 1,602 / 31,186",
  languages: ["C++", "C", "Kotlin"],
  dimensions: [
    { key: "account_maturity", score: 100, grade: "A" },
    { key: "original_project_quality", score: 85, grade: "A" },
    { key: "contribution_quality", score: 88, grade: "A" },
    { key: "ecosystem_impact", score: 79, grade: "B" },
    { key: "community_influence", score: 64, grade: "C" },
    { key: "activity_authenticity", score: 100, grade: "A" },
  ],
  prStats: {
    mergedPrCount: 81,
    popularRepoPrCount: 63,
    coreCodePercent: 87,
    highStarRepos: [
      { repo: "pingdotgg/t3code", stars: 88553, prs: 9 },
      { repo: "getpaseo/paseo", stars: 26972, prs: 11 },
      { repo: "jlcodes99/cockpit-tools", stars: 20946, prs: 2 },
    ],
  },
  source: "svg",
};

afterEach(() => {
  nock.cleanAll();
});

describe("ghfind parsers", () => {
  it("parses zh radar SVG with reconstructed dimension percentages", () => {
    const parsed = parseGhfindRadarSvg(SAMPLE_RADAR_SVG_ZH, "kiritoxdone");
    expect(parsed.username).toBe("kiritoxdone");
    expect(parsed.displayName).toBe("KiritoXD");
    expect(parsed.score).toBe(86);
    expect(parsed.weeklyDelta).toBe("↑7 周");
    expect(parsed.tier).toBe("合体");
    expect(parsed.rankSummary).toBe("前 5.2% · 第 1,602 / 31,186");
    expect(parsed.languages).toEqual(["C++", "C", "Kotlin"]);
    expect(parsed.dimensions).toEqual([
      { key: "account_maturity", score: 100, grade: "A" },
      { key: "original_project_quality", score: 85, grade: "A" },
      { key: "contribution_quality", score: 88, grade: "A" },
      { key: "ecosystem_impact", score: 79, grade: "B" },
      { key: "community_influence", score: 64, grade: "C" },
      { key: "activity_authenticity", score: 100, grade: "A" },
    ]);
  });

  it("parses PR impact stats from /api/scan JSON, excluding self repos and sorting by stars", () => {
    const prStats = parseGhfindScanPrStats(SAMPLE_SCAN_JSON, "kiritoxdone");
    expect(prStats).toEqual({
      mergedPrCount: 81,
      popularRepoPrCount: 63,
      coreCodePercent: 87,
      highStarRepos: [
        { repo: "pingdotgg/t3code", stars: 88553, prs: 9 },
        { repo: "getpaseo/paseo", stars: 26972, prs: 11 },
        { repo: "jlcodes99/cockpit-tools", stars: 20946, prs: 2 },
      ],
    });
  });

  it("throws GHFIND_USER_NOT_FOUND for unrated placeholder SVG", () => {
    expect(() => parseGhfindRadarSvg(SAMPLE_UNRATED_SVG, "unknown")).toThrow(
      CustomError,
    );
  });

  it("parses JSON score API payload cleanly", () => {
    const parsed = parseGhfindScoreJson(
      {
        username: "KiritoXDone",
        name: "KiritoXD",
        score: 86,
        tier_zh: "合体",
        percentile: 94.8,
        rank: 1602,
        total_users: 31186,
        weekly_delta: 7,
        languages: ["C++", "C", "Kotlin"],
        sub_scores: {
          account_maturity: 100,
          original_project_quality: 85,
          contribution_quality: 88,
          ecosystem_impact: 79,
          community_influence: 64,
          activity_authenticity: 100,
        },
      },
      "kiritoxdone",
      "zh",
    );

    expect(parsed).not.toBeNull();
    expect(parsed?.score).toBe(86);
    expect(parsed?.tier).toBe("合体");
    expect(parsed?.weeklyDelta).toBe("↑7 周");
    expect(parsed?.rankSummary).toBe("前 5.2% · 第 1,602 / 31,186");
    expect(parsed?.source).toBe("api");
  });
});

describe("fetchGhfindStats", () => {
  it("throws MissingParamError when username is empty", async () => {
    await expect(fetchGhfindStats({ username: "" })).rejects.toThrow(
      MissingParamError,
    );
  });

  it("uses JSON score API and attaches scan PR stats when available", async () => {
    nock("https://ghfind.com")
      .get("/api/scan")
      .query({ username: "kiritoxdone" })
      .reply(200, SAMPLE_SCAN_JSON);
    nock("https://ghfind.com")
      .get("/api/score/kiritoxdone")
      .reply(200, {
        username: "kiritoxdone",
        name: "KiritoXD",
        score: 86,
        tier_en: "Body Integ.",
        percentile: 94.8,
        rank: 1602,
        total_users: 31186,
        sub_scores: {
          account_maturity: 100,
          original_project_quality: 85,
          contribution_quality: 88,
          ecosystem_impact: 79,
          community_influence: 64,
          activity_authenticity: 100,
        },
      });

    const data = await fetchGhfindStats({ username: "kiritoxdone" });
    expect(data.source).toBe("api");
    expect(data.score).toBe(86);
    expect(data.tier).toBe("Body Integ.");
    expect(data.prStats?.mergedPrCount).toBe(81);
    expect(data.prStats?.highStarRepos[0]?.repo).toBe("pingdotgg/t3code");
  });

  it("falls back to radar SVG when /api/score is Cloudflare-challenged (403) and keeps scan PR stats", async () => {
    nock("https://ghfind.com")
      .get("/api/scan")
      .query({ username: "kiritoxdone" })
      .reply(200, SAMPLE_SCAN_JSON);
    nock("https://ghfind.com")
      .get("/api/score/kiritoxdone")
      .reply(403, "<html><title>Just a moment...</title></html>", {
        "Content-Type": "text/html",
      });
    nock("https://ghfind.com")
      .get("/api/card/mini/kiritoxdone")
      .query({ variant: "radar", theme: "dark", lang: "zh" })
      .reply(200, SAMPLE_RADAR_SVG_ZH, {
        "Content-Type": "image/svg+xml",
      });

    const data = await fetchGhfindStats({
      username: "kiritoxdone",
      locale: "zh",
    });
    expect(data.source).toBe("svg");
    expect(data.score).toBe(86);
    expect(data.tier).toBe("合体");
    expect(data.prStats?.mergedPrCount).toBe(81);
  });
});

describe("renderGhfindCard and ghfind API", () => {
  it("renders wide card with mini segmented bars on left and PR impact pills on right", () => {
    const svg = renderGhfindCard(SAMPLE_DATA, {
      theme: "tokyonight",
      hide_border: true,
      locale: "zh",
      custom_title: "KiritoXD's GitHub Score",
    });

    document.body.innerHTML = svg;
    expect(svg).toContain('width="762"');
    expect(svg).toContain('height="202"');
    expect(svg).toContain("#1a1b27");
    expect(svg).toContain('stroke-opacity="0"');
    expect(queryByTestId(document.body, "header")?.textContent).toBe(
      "KiritoXD's GitHub Score",
    );
    expect(queryByTestId(document.body, "ghfind-score")?.textContent).toBe(
      "Lv.86",
    );
    expect(queryByTestId(document.body, "ghfind-tier")?.textContent).toBe(
      "合体",
    );
    expect(
      queryByTestId(document.body, "ghfind-dim-account_maturity")?.textContent,
    ).toContain("成熟");
    expect(queryByTestId(document.body, "ghfind-pr-count")?.textContent).toBe(
      "81",
    );
    expect(queryByTestId(document.body, "ghfind-pr-summary")?.textContent).toBe(
      "63 into popular repos · 87% core code",
    );
    expect(
      queryByTestId(document.body, "ghfind-pr-repo-0")?.textContent,
    ).toContain("pingdotgg/t3code");
    expect(
      queryByTestId(document.body, "ghfind-pr-repo-0")?.textContent,
    ).toContain("89k");
    expect(document.body.textContent).not.toContain("顶级开发者");
  });

  it("HTML-encodes bio and supports compact layout", () => {
    const svg = renderGhfindCard(SAMPLE_DATA, {
      layout: "compact",
      bio: "<script>alert(1)</script> & Android",
    });

    document.body.innerHTML = svg;
    expect(svg).toContain('width="440"');
    expect(svg).toContain('height="195"');
    expect(svg).not.toContain("<script>");
    expect(queryByTestId(document.body, "ghfind-rank")?.textContent).toContain(
      "<script>alert(1)</script> & Android",
    );
  });

  it("validates query params in ghfind api handler", async () => {
    const badColor = await ghfind({
      username: "kiritoxdone",
      bg_color: "not-a-color",
    });
    expect(badColor.status).toBe("error - permanent");

    const badLayout = await ghfind({
      username: "kiritoxdone",
      layout: "invalid",
    });
    expect(badLayout.status).toBe("error - permanent");

    const badUser = await ghfind({
      username: "bad/user",
    });
    expect(badUser.status).toBe("error - permanent");
  });

  it("renders card end-to-end via ghfind api handler", async () => {
    nock("https://ghfind.com")
      .get("/api/scan")
      .query({ username: "kiritoxdone" })
      .reply(200, SAMPLE_SCAN_JSON);
    nock("https://ghfind.com")
      .get("/api/score/kiritoxdone")
      .reply(403, "<html>Just a moment</html>");
    nock("https://ghfind.com")
      .get("/api/card/mini/kiritoxdone")
      .query({ variant: "radar", theme: "dark", lang: "zh" })
      .reply(200, SAMPLE_RADAR_SVG_ZH);

    const result = await ghfind({
      username: "kiritoxdone",
      custom_title: "KiritoXD's GitHub Score",
      theme: "tokyonight",
      hide_border: "true",
      locale: "zh",
    });

    expect(result.status).toBe("success");
    document.body.innerHTML = result.content;
    expect(queryByTestId(document.body, "ghfind-score")?.textContent).toBe(
      "Lv.86",
    );
    expect(queryByTestId(document.body, "ghfind-pr-count")?.textContent).toBe(
      "81",
    );
  });
});
