import { queryByTestId } from "@testing-library/dom";
import nock from "nock";
import { afterEach, describe, expect, it } from "vitest";

import tokens from "../src/api/tokens.js";
import { renderTokensCard } from "../src/cards/tokens.js";
import { CustomError, MissingParamError } from "../src/common/error.js";
import {
  fetchTokensStats,
  parseTokensUserJson,
} from "../src/fetchers/tokens.js";
import type { TokensData } from "../src/fetchers/types.js";

const SAMPLE_TOKENS_JSON = {
  user: {
    username: "KiritoXDone",
    displayName: "KiritoXD",
    isPrivate: false,
    rank: 42,
  },
  stats: {
    totalTokens: 482_600_000,
    totalCost: 1240.5,
    inputTokens: 12_400_000,
    outputTokens: 8_900_000,
    cacheReadTokens: 461_300_000,
    cacheWriteTokens: 0,
    reasoningTokens: 1_200_000,
    activeDays: 38,
    sessionCount: 412,
  },
  clients: ["claude", "codex", "antigravity"],
  modelUsage: [
    {
      model: "claude-opus-5-5",
      tokens: 240_000_000,
      cost: 680,
      percentage: 49.7,
    },
    { model: "gpt-5.4", tokens: 150_000_000, cost: 340, percentage: 31.1 },
    { model: "gemini-4-neon", tokens: 65_000_000, cost: 150, percentage: 13.5 },
    {
      model: "claude-sonnet-4",
      tokens: 27_600_000,
      cost: 70.5,
      percentage: 5.7,
    },
  ],
  updatedAt: "2026-12-04T18:36:18.711Z",
};

const SAMPLE_DATA: TokensData = parseTokensUserJson(
  SAMPLE_TOKENS_JSON,
  "KiritoXDone",
);

afterEach(() => {
  nock.cleanAll();
});

describe("tokens fetcher and parser", () => {
  it("parses tokens.ci user JSON cleanly", () => {
    expect(SAMPLE_DATA.username).toBe("KiritoXDone");
    expect(SAMPLE_DATA.displayName).toBe("KiritoXD");
    expect(SAMPLE_DATA.rank).toBe(42);
    expect(SAMPLE_DATA.totalTokens).toBe(482_600_000);
    expect(SAMPLE_DATA.totalCost).toBe(1240.5);
    expect(SAMPLE_DATA.clients).toEqual(["claude", "codex", "antigravity"]);
    expect(SAMPLE_DATA.modelUsage).toHaveLength(4);
  });

  it("throws TOKENS_USER_NOT_FOUND for private profile", () => {
    expect(() =>
      parseTokensUserJson(
        { user: { username: "priv", isPrivate: true } },
        "priv",
      ),
    ).toThrow(CustomError);
  });

  it("throws MissingParamError when username is empty", async () => {
    await expect(fetchTokensStats({ username: "" })).rejects.toThrow(
      MissingParamError,
    );
  });

  it("fetches user profile from tokens.ci API", async () => {
    nock("https://tokens.ci")
      .get("/api/users/KiritoXDone")
      .reply(200, SAMPLE_TOKENS_JSON);

    const data = await fetchTokensStats({ username: "KiritoXDone" });
    expect(data.totalTokens).toBe(482_600_000);
    expect(data.rank).toBe(42);
  });
});

describe("renderTokensCard and tokens API", () => {
  it("renders wide 762x168 card with formatted totals, models, and theme colors", () => {
    const svg = renderTokensCard(SAMPLE_DATA, {
      theme: "tokyonight",
      hide_border: true,
    });

    document.body.innerHTML = svg;
    expect(svg).toContain('width="762"');
    expect(svg).toContain('height="168"');
    expect(svg).toContain("#1a1b27");
    expect(queryByTestId(document.body, "header")?.textContent).toBe(
      "KiritoXD's AI Token Usage",
    );
    expect(queryByTestId(document.body, "tokens-total")?.textContent).toBe(
      "482.6M",
    );
    expect(
      queryByTestId(document.body, "tokens-total")?.getAttribute("data-total"),
    ).toBe("482600000");
    expect(queryByTestId(document.body, "tokens-cost")?.textContent).toBe(
      "$1,240.50",
    );
    expect(queryByTestId(document.body, "tokens-rank")?.textContent).toBe(
      "#42",
    );
    expect(
      queryByTestId(document.body, "tokens-model-0")?.textContent,
    ).toContain("claude-opus-5-5");
    expect(queryByTestId(document.body, "tokens-clients")?.textContent).toBe(
      "claude · codex · antigravity",
    );
  });

  it("renders empty-submission account gracefully without NaN", () => {
    const empty = parseTokensUserJson(
      {
        user: { username: "KiritoXDone", displayName: "KiritoXD", rank: null },
        stats: { totalTokens: 0, totalCost: 0 },
        clients: [],
        modelUsage: [],
      },
      "KiritoXDone",
    );

    const svg = renderTokensCard(empty);
    document.body.innerHTML = svg;
    expect(svg).not.toContain("NaN");
    expect(queryByTestId(document.body, "tokens-total")?.textContent).toBe("0");
    expect(queryByTestId(document.body, "tokens-empty")?.textContent).toContain(
      "No submissions yet",
    );
  });

  it("validates params and renders end-to-end via tokens api handler", async () => {
    const bad = await tokens({ username: "bad/user" });
    expect(bad.status).toBe("error - permanent");

    nock("https://tokens.ci")
      .get("/api/users/KiritoXDone")
      .reply(200, SAMPLE_TOKENS_JSON);

    const ok = await tokens({
      username: "KiritoXDone",
      theme: "tokyonight",
      hide_border: "true",
    });
    expect(ok.status).toBe("success");
    document.body.innerHTML = ok.content;
    expect(queryByTestId(document.body, "tokens-total")?.textContent).toBe(
      "482.6M",
    );
  });
});
