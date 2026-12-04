// @ts-check

import { tokens } from "@stats-organization/github-readme-stats-core";
import supertest from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { app } from "../app.js";
import { CACHE_TTL, DURATIONS } from "../src/common/cache.js";
import { getUserAccessByName, storeRequest } from "../src/common/database.js";

vi.mock(import("@stats-organization/github-readme-stats-core"), async () => {
  const { mockCore } = await import("./utils.js");
  return mockCore();
});

vi.mock(import("../src/common/database.js"), async (importOriginal) => ({
  ...(await importOriginal()),
  storeRequest: vi.fn(),
  getUserAccessByName: vi.fn(),
}));

const tokensMock = vi.mocked(tokens);
const storeRequestMock = vi.mocked(storeRequest);
const getUserAccessByNameMock = vi.mocked(getUserAccessByName);

const defaultCacheHeader =
  `max-age=${CACHE_TTL.TOKENS_CARD.DEFAULT}, ` +
  `s-maxage=${CACHE_TTL.TOKENS_CARD.DEFAULT}, ` +
  `stale-while-revalidate=${DURATIONS.ONE_DAY}`;

beforeEach(() => {
  tokensMock.mockReset();
  storeRequestMock.mockReset().mockResolvedValue(undefined);
  getUserAccessByNameMock.mockReset().mockResolvedValue(null);
  delete process.env.CACHE_SECONDS;
});

describe("Test /api/tokens backend routing", () => {
  it("happy path forwards query params, sets cache headers and persists request", async () => {
    tokensMock.mockResolvedValue({
      status: "success",
      content: "mock-tokens-svg",
    });

    const res = await supertest(app)
      .get("/api/tokens?username=KiritoXDone&theme=tokyonight&hide_border=true")
      .expect("Cache-Control", defaultCacheHeader)
      .expect("Content-Type", "image/svg+xml")
      .expect(200);

    expect(tokensMock).toHaveBeenCalledWith({
      username: "KiritoXDone",
      theme: "tokyonight",
      hide_border: "true",
    });
    expect(getUserAccessByNameMock).not.toHaveBeenCalled();
    expect(res.body.toString()).toBe("mock-tokens-svg");
    expect(storeRequestMock).toHaveBeenCalledOnce();
  });
});
