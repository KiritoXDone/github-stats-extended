// @ts-check

import { ghfind } from "@stats-organization/github-readme-stats-core";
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

const ghfindMock = vi.mocked(ghfind);
const storeRequestMock = vi.mocked(storeRequest);
const getUserAccessByNameMock = vi.mocked(getUserAccessByName);

const defaultCacheHeader =
  `max-age=${CACHE_TTL.GHFIND_CARD.DEFAULT}, ` +
  `s-maxage=${CACHE_TTL.GHFIND_CARD.DEFAULT}, ` +
  `stale-while-revalidate=${DURATIONS.ONE_DAY}`;

const errorCacheHeader =
  `max-age=${CACHE_TTL.ERROR}, ` +
  `s-maxage=${CACHE_TTL.ERROR}, ` +
  `stale-while-revalidate=${DURATIONS.ONE_DAY}`;

beforeEach(() => {
  ghfindMock.mockReset();
  storeRequestMock.mockReset().mockResolvedValue(undefined);
  getUserAccessByNameMock.mockReset().mockResolvedValue(null);
  delete process.env.CACHE_SECONDS;
});

describe("Test /api/ghfind backend routing", () => {
  it("happy path forwards query params, sets cache headers and persists request", async () => {
    ghfindMock.mockResolvedValue({
      status: "success",
      content: "mock-ghfind-svg",
    });

    const res = await supertest(app)
      .get(
        "/api/ghfind?username=KiritoXDone&theme=tokyonight&locale=zh&bio=Android%20%2F%20Agent",
      )
      .expect("Cache-Control", defaultCacheHeader)
      .expect("Content-Type", "image/svg+xml")
      .expect(200);

    expect(ghfindMock).toHaveBeenCalledWith({
      username: "KiritoXDone",
      theme: "tokyonight",
      locale: "zh",
      bio: "Android / Agent",
    });
    expect(getUserAccessByNameMock).not.toHaveBeenCalled();
    expect(res.body.toString()).toBe("mock-ghfind-svg");
    expect(storeRequestMock).toHaveBeenCalledOnce();
  });

  it("uses short error cache header on temporary errors", async () => {
    ghfindMock.mockResolvedValue({
      status: "error - temporary",
      content: "mock-error-svg",
    });

    const res = await supertest(app)
      .get("/api/ghfind?username=KiritoXDone")
      .expect("Cache-Control", errorCacheHeader)
      .expect("Content-Type", "image/svg+xml")
      .expect(200);

    expect(res.body.toString()).toBe("mock-error-svg");
    expect(storeRequestMock).toHaveBeenCalledOnce();
  });
});
