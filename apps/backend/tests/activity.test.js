// @ts-check

import {
  activity,
  getConfig,
} from "@stats-organization/github-readme-stats-core";
import supertest from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { app } from "../app.js";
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

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("/api/activity", () => {
  it("passes the user PAT and caches at the edge independently of CACHE_SECONDS", async () => {
    vi.stubEnv("CACHE_SECONDS", "3600");
    vi.mocked(getUserAccessByName).mockResolvedValueOnce({ token: "user-pat" });
    vi.mocked(activity).mockResolvedValueOnce({
      status: "success",
      content: "<svg/>",
    });
    const res = await supertest(app)
      .get(
        "/api/activity?username=octocat&theme=dark&layout=compact&view=badges",
      )
      .expect("Content-Type", "image/svg+xml")
      .expect("Cache-Control", "no-cache, max-age=0, must-revalidate")
      .expect("Vercel-CDN-Cache-Control", "public, s-maxage=300")
      .expect(200);
    expect(res.body.toString()).toBe("<svg/>");
    expect(activity).toHaveBeenCalledWith(
      { username: "octocat", theme: "dark", layout: "compact", view: "badges" },
      "user-pat",
    );
    expect(storeRequest).toHaveBeenCalledOnce();
  });

  it("retries a degraded response sooner", async () => {
    vi.mocked(activity).mockResolvedValueOnce({
      status: "error - temporary",
      content: "<svg/>",
    });
    await supertest(app)
      .get("/api/activity?username=octocat")
      .expect("Vercel-CDN-Cache-Control", "public, s-maxage=60")
      .expect(200);
  });

  it("applies the deployment whitelist before using credentials or requesting data", async () => {
    vi.mocked(getConfig, { partial: true }).mockReturnValueOnce({
      whitelist: ["other"],
    });
    await supertest(app).get("/api/activity?username=octocat").expect(200);
    expect(getUserAccessByName).not.toHaveBeenCalled();
    expect(activity).not.toHaveBeenCalled();
    expect(storeRequest).not.toHaveBeenCalled();
  });
});
