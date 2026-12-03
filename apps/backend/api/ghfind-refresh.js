import { BlobPreconditionFailedError, get, put } from "@vercel/blob";

import { collectGhfind } from "../src/ghfind/collect.js";

const pathname = "ghfind/latest.json";

/**
 * Update the private snapshot when Vercel delivers the daily schedule.
 * @param {import('express').Request} req Express request.
 * @param {import('express').Response} res Express response.
 * @returns {Promise<void>} Sends the refresh status without snapshot contents.
 */
export default async function refresh(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).end();
    return;
  }
  const { CRON_SECRET, GHFIND_USERNAME, GHFIND_GITHUB_TOKEN } = process.env;
  if (!CRON_SECRET || req.headers.authorization !== `Bearer ${CRON_SECRET}`) {
    res.status(401).end();
    return;
  }

  const scheduledTime = Date.parse(req.headers["ce-vssscheduledat"]);
  if (!Number.isFinite(scheduledTime)) {
    res.status(400).json({ error: "invalid_schedule_time" });
    return;
  }
  const scheduledAt = new Date(scheduledTime).toISOString();

  try {
    const previous = await get(pathname, {
      access: "private",
      useCache: false,
    });
    if (previous?.statusCode === 200) {
      const snapshot = await new Response(previous.stream).json();
      if (snapshot.scheduledAt >= scheduledAt) {
        res.status(204).end();
        return;
      }
    }

    const result = await collectGhfind(GHFIND_USERNAME, GHFIND_GITHUB_TOKEN);
    if (result.status !== "complete") {
      res.status(503).json({
        error: result.error,
        reasons: result.meta?.truncation_reasons,
      });
      return;
    }
    await put(
      pathname,
      JSON.stringify({
        scheduledAt,
        collectedAt: new Date().toISOString(),
        ...result.data,
      }),
      {
        access: "private",
        contentType: "application/json",
        cacheControlMaxAge: 60,
        ...(previous?.statusCode === 200 && {
          allowOverwrite: true,
          ifMatch: previous.blob.etag,
        }),
      },
    );
    res.status(204).end();
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) {
      res.status(409).json({ error: "snapshot_changed" });
      return;
    }
    res.status(503).json({ error: "snapshot_unavailable" });
  }
}
