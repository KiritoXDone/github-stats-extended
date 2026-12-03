import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import supertest from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { app } from "../app.js";
import { collectGhfind } from "../src/ghfind/collect.js";

vi.mock("@vercel/blob", { spy: true });
vi.mock("../src/ghfind/collect.js");

const scheduledAt = "2026-12-03T20:00:00.000Z";
const snapshot = {
  metrics: { username: "octocat" },
  scoring: { final_score: 42 },
};

const refresh = (time = scheduledAt) =>
  supertest(app)
    .post("/api/ghfind/refresh")
    .set("Authorization", "Bearer schedule-test-secret")
    .set("ce-vssscheduledat", time);

describe("daily GHFind refresh", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "schedule-test-secret");
    vi.stubEnv("GHFIND_USERNAME", "octocat");
    vi.stubEnv("GHFIND_GITHUB_TOKEN", "github-test-token");
    vi.mocked(get).mockReset().mockResolvedValue(null);
    vi.mocked(put).mockReset().mockResolvedValue({});
    vi.mocked(collectGhfind)
      .mockReset()
      .mockResolvedValue({ status: "complete", data: snapshot });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("stores a complete snapshot in private storage", async () => {
    await refresh().expect(204);

    expect(collectGhfind).toHaveBeenCalledExactlyOnceWith(
      "octocat",
      "github-test-token",
    );
    expect(put).toHaveBeenCalledExactlyOnceWith(
      "ghfind/latest.json",
      expect.any(String),
      expect.objectContaining({ access: "private" }),
    );
    expect(JSON.parse(vi.mocked(put).mock.calls[0][1])).toMatchObject({
      scheduledAt,
      ...snapshot,
    });
  });

  it("preserves the previous snapshot when a scan is partial", async () => {
    vi.mocked(collectGhfind).mockResolvedValue({
      status: "partial",
      error: "incomplete_collection",
      meta: { truncation_reasons: ["merged_pr_window"] },
    });

    await refresh().expect(503, {
      error: "incomplete_collection",
      reasons: ["merged_pr_window"],
    });
    expect(put).not.toHaveBeenCalled();
  });

  it("skips a duplicate or older occurrence before collecting", async () => {
    vi.mocked(get).mockResolvedValue({
      statusCode: 200,
      stream: new Response(JSON.stringify({ scheduledAt })).body,
    });

    await refresh("2026-12-02T20:00:00.000Z").expect(204);
    expect(collectGhfind).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("does not overwrite a snapshot changed by a concurrent refresh", async () => {
    vi.mocked(get).mockResolvedValue({
      statusCode: 200,
      stream: new Response(
        JSON.stringify({ scheduledAt: "2026-12-02T20:00:00.000Z" }),
      ).body,
      blob: { etag: '"previous"' },
    });
    vi.mocked(put).mockRejectedValue(new BlobPreconditionFailedError());

    await refresh().expect(409, { error: "snapshot_changed" });
    expect(put).toHaveBeenCalledExactlyOnceWith(
      "ghfind/latest.json",
      expect.any(String),
      expect.objectContaining({ allowOverwrite: true, ifMatch: '"previous"' }),
    );
  });

  it("requires the schedule secret before reading storage", async () => {
    await supertest(app).post("/api/ghfind/refresh").expect(401);
    expect(get).not.toHaveBeenCalled();
  });
});
