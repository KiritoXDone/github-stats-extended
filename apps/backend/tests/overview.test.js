// @ts-check

import { overview } from "@stats-organization/github-readme-stats-core";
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

const overviewMock = vi.mocked(overview);
const storeRequestMock = vi.mocked(storeRequest);
const getUserAccessByNameMock = vi.mocked(getUserAccessByName);

const defaultCacheHeader =
  `max-age=${CACHE_TTL.STATS_CARD.DEFAULT}, ` +
  `s-maxage=${CACHE_TTL.STATS_CARD.DEFAULT}, ` +
  `stale-while-revalidate=${DURATIONS.ONE_DAY}`;

beforeEach(() => {
  overviewMock.mockReset();
  storeRequestMock.mockReset().mockResolvedValue(undefined);
  getUserAccessByNameMock.mockReset().mockResolvedValue(null);
  delete process.env.CACHE_SECONDS;
});

describe("Test /api/overview backend routing", () => {
  it("happy path forwards query params and user PAT, responds with SVG and persists request", async () => {
    overviewMock.mockResolvedValue({
      status: "success",
      content: "mock-overview-svg",
    });
    getUserAccessByNameMock.mockResolvedValue({ token: "user-pat" });

    const res = await supertest(app)
      .get("/api/overview?username=KiritoXDone&include_all_commits=true")
      .expect("Cache-Control", defaultCacheHeader)
      .expect("Content-Type", "image/svg+xml")
      .expect(200);

    expect(overviewMock).toHaveBeenCalledWith(
      {
        username: "KiritoXDone",
        include_all_commits: "true",
      },
      "user-pat",
    );
    expect(res.body.toString()).toBe("mock-overview-svg");
    expect(storeRequestMock).toHaveBeenCalledOnce();
  });
});
