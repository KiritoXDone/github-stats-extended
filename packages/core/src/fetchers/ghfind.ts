import axios from "axios";

import { CustomError, MissingParamError } from "../common/error.js";
import { clampValue } from "../common/ops.js";

import type {
  GhfindData,
  GhfindDimension,
  GhfindDimensionKey,
  GhfindImpactRepo,
  GhfindPrStats,
} from "./types.js";

const GHFIND_BASE_URL = "https://ghfind.com";
const REQUEST_TIMEOUT_MS = 8000;

/** Canonical order of the 6 radar axes rendered by ghfind.com. */
const DIMENSION_KEYS: ReadonlyArray<GhfindDimensionKey> = [
  "account_maturity",
  "original_project_quality",
  "contribution_quality",
  "ecosystem_impact",
  "community_influence",
  "activity_authenticity",
];

/**
 * Normalizes a locale parameter to ghfind's supported `en` | `zh` language codes.
 *
 * @param locale Optional locale string (e.g. `zh`, `cn`, `zh-cn`, `en`).
 * @returns Normalized ghfind language code.
 */
const normalizeGhfindLang = (locale?: string): "en" | "zh" => {
  if (!locale) {
    return "en";
  }
  const lowered = locale.trim().toLowerCase();
  return lowered === "zh" || lowered === "cn" || lowered.startsWith("zh-")
    ? "zh"
    : "en";
};

/**
 * Decodes basic XML entities inside SVG text nodes.
 *
 * @param raw Raw XML text.
 * @returns Decoded plain text.
 */
const decodeXmlEntities = (raw: string): string =>
  raw
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'");

/**
 * Maps a numeric 0-100 dimension score to a letter grade when the API omits one.
 *
 * @param score Score between 0 and 100.
 * @returns Letter grade.
 */
const scoreToGrade = (score: number): string => {
  if (score >= 95) {
    return "S";
  }
  if (score >= 85) {
    return "A";
  }
  if (score >= 70) {
    return "B";
  }
  if (score >= 55) {
    return "C";
  }
  return "D";
};

/**
 * Parses an SVG `points` attribute into numeric `[x, y]` coordinate pairs.
 *
 * @param points Raw SVG polygon points string.
 * @returns Parsed coordinate tuples.
 */
const parsePolygonPoints = (points: string): Array<[number, number]> =>
  points
    .trim()
    .split(/\s+/)
    .map((pair): [number, number] | null => {
      const [xStr, yStr] = pair.split(",");
      const x = Number(xStr);
      const y = Number(yStr);
      return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
    })
    .filter((pt): pt is [number, number] => pt !== null);

/**
 * Extracts numeric 0-100 dimension scores from the radar polygons in a ghfind mini SVG.
 *
 * @param svg Raw SVG string from `/api/card/mini/{username}?variant=radar`.
 * @returns Six scores matching {@link DIMENSION_KEYS}, or `null` if unavailable.
 */
const extractRadarScores = (svg: string): Array<number> | null => {
  const polygonMatches = [
    ...svg.matchAll(/<polygon\b([^>]*)\bpoints="([^"]+)"([^>]*)\/?>/g),
  ];
  if (polygonMatches.length < 2) {
    return null;
  }

  let outerPoints: Array<[number, number]> | null = null;
  let dataPoints: Array<[number, number]> | null = null;
  let maxRadius = 0;

  for (const match of polygonMatches) {
    const attrs = `${match[1] ?? ""} ${match[3] ?? ""}`;
    const pts = parsePolygonPoints(match[2] ?? "");
    if (pts.length !== DIMENSION_KEYS.length) {
      continue;
    }

    const fillMatch = /\bfill="([^"]+)"/.exec(attrs);
    const fill = fillMatch?.[1]?.trim().toLowerCase();

    if (fill && fill !== "none") {
      dataPoints = pts;
      continue;
    }

    const firstPt = pts[0];
    if (!firstPt) {
      continue;
    }
    const cx = pts.reduce((acc, [x]) => acc + x, 0) / pts.length;
    const cy = pts.reduce((acc, [, y]) => acc + y, 0) / pts.length;
    const radius = Math.hypot(firstPt[0] - cx, firstPt[1] - cy);
    if (radius > maxRadius) {
      maxRadius = radius;
      outerPoints = pts;
    }
  }

  if (!outerPoints || !dataPoints || maxRadius <= 0) {
    return null;
  }

  const cx = outerPoints.reduce((acc, [x]) => acc + x, 0) / outerPoints.length;
  const cy =
    outerPoints.reduce((acc, [, y]) => acc + y, 0) / outerPoints.length;

  return dataPoints.map(([x, y], index) => {
    const outerPt = outerPoints[index];
    if (!outerPt) {
      return 0;
    }
    const axisMax = Math.hypot(outerPt[0] - cx, outerPt[1] - cy);
    if (axisMax <= 0) {
      return 0;
    }
    const dist = Math.hypot(x - cx, y - cy);
    return Math.round(clampValue((dist / axisMax) * 100, 0, 100));
  });
};

/**
 * Extracts text nodes with their `x` and `y` coordinates from an SVG string.
 *
 * @param svg Raw SVG markup.
 * @returns Ordered list of text nodes.
 */
const extractTextNodes = (
  svg: string,
): Array<{ x: number; y: number; text: string }> => {
  const nodes: Array<{ x: number; y: number; text: string }> = [];
  const regex = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
  let match = regex.exec(svg);
  while (match !== null) {
    const attrs = match[1] ?? "";
    const text = decodeXmlEntities(
      (match[2] ?? "").replace(/<[^>]+>/g, ""),
    ).trim();
    const x = Number(/\bx="([^"]+)"/.exec(attrs)?.[1] ?? NaN);
    const y = Number(/\by="([^"]+)"/.exec(attrs)?.[1] ?? NaN);
    if (text) {
      nodes.push({ x, y, text });
    }
    match = regex.exec(svg);
  }
  return nodes;
};

/**
 * Parses a ghfind `/api/card/mini/{username}?variant=radar` SVG into {@link GhfindData}.
 *
 * @param svg Raw SVG string.
 * @param fallbackUsername Requested GitHub login.
 * @returns Parsed {@link GhfindData}.
 */
const parseGhfindRadarSvg = (
  svg: string,
  fallbackUsername: string,
): GhfindData => {
  if (!svg.includes("<svg") || /Not yet rated|暂未评分|尚未评分/i.test(svg)) {
    throw new CustomError(
      `Could not resolve ghfind score for '${fallbackUsername}'`,
      CustomError.GHFIND_USER_NOT_FOUND,
    );
  }

  const textNodes = extractTextNodes(svg);
  const lvNode = textNodes.find((n) => /^Lv\.\d+$/i.test(n.text));
  if (!lvNode) {
    throw new CustomError(
      `Could not parse ghfind score for '${fallbackUsername}'`,
      CustomError.GHFIND_ERROR,
    );
  }

  const score = clampValue(
    parseInt(lvNode.text.replace(/^Lv\./i, ""), 10),
    0,
    100,
  );
  const handleNode = textNodes.find((n) => n.text.startsWith("@"));
  const username = handleNode ? handleNode.text.slice(1) : fallbackUsername;

  const displayNameNode = textNodes.find(
    (n) =>
      handleNode &&
      n.x === handleNode.x &&
      n.y > handleNode.y &&
      n.y < lvNode.y,
  );
  const displayName = displayNameNode?.text || username;

  const weeklyDelta = textNodes.find(
    (n) => n.y === lvNode.y && n.x > lvNode.x && /^[↑↓+-]/.test(n.text),
  )?.text;

  const tier =
    textNodes.find((n) => n.x === 18 && n.y > lvNode.y && n.y < 125)?.text ??
    "";

  const rankSummary =
    textNodes.find(
      (n) =>
        n.x === 18 &&
        n.y >= 125 &&
        n.y <= 145 &&
        (/(%|#|第)/.test(n.text) || n.text.includes("·")),
    )?.text ?? "";

  const languagesText =
    textNodes.find((n) => n.x >= 400 && n.y >= 170)?.text ?? "";
  const languages = languagesText
    ? languagesText
        .split("·")
        .map((part) => part.trim())
        .filter(Boolean)
    : [];

  const dimGrades = new Map<GhfindDimensionKey, string>();
  const dimRegex =
    /<g\b[^>]*data-dimension="([^"]+)"[^>]*>[\s\S]*?<text\b[^>]*>([^<]+)<\/text>[\s\S]*?<\/g>/g;
  let dimMatch = dimRegex.exec(svg);
  while (dimMatch !== null) {
    const key = dimMatch[1] as GhfindDimensionKey;
    const grade = decodeXmlEntities(dimMatch[2] ?? "").trim();
    if (DIMENSION_KEYS.includes(key) && grade) {
      dimGrades.set(key, grade);
    }
    dimMatch = dimRegex.exec(svg);
  }

  const radarScores = extractRadarScores(svg);
  const dimensions: Array<GhfindDimension> = DIMENSION_KEYS.map(
    (key, index) => {
      const dimScore = radarScores?.[index] ?? 0;
      const grade = dimGrades.get(key) ?? scoreToGrade(dimScore);
      return { key, score: dimScore, grade };
    },
  );

  return {
    username,
    displayName,
    score,
    weeklyDelta,
    tier,
    rankSummary,
    languages,
    dimensions,
    prStats: undefined,
    source: "svg",
  };
};

interface GhfindScanImpactRepoRaw {
  repo?: unknown;
  stars?: unknown;
  prs?: unknown;
}

interface GhfindScanJsonPayload {
  metrics?: {
    username?: unknown;
    merged_pr_count?: unknown;
    impact_pr_count?: unknown;
    core_impact_pr_count?: unknown;
    impact_repos?: unknown;
  };
  impact_repos?: unknown;
}

/**
 * Parses PR impact statistics from `GET /api/scan?username={username}`.
 *
 * @param payload Raw JSON payload from `/api/scan`.
 * @param username GitHub login (used to exclude self-owned repositories).
 * @returns Parsed {@link GhfindPrStats}, or `null` if unavailable.
 */
const parseGhfindScanPrStats = (
  payload: unknown,
  username: string,
): GhfindPrStats | null => {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const data = payload as GhfindScanJsonPayload;
  const metrics = data.metrics;
  if (!metrics || typeof metrics !== "object") {
    return null;
  }

  const mergedRaw = Number(metrics.merged_pr_count);
  if (!Number.isFinite(mergedRaw) || mergedRaw < 0) {
    return null;
  }

  const mergedPrCount = Math.round(mergedRaw);
  const popularRaw = Number(metrics.impact_pr_count);
  const popularRepoPrCount =
    Number.isFinite(popularRaw) && popularRaw >= 0 ? Math.round(popularRaw) : 0;

  const coreRaw = Number(metrics.core_impact_pr_count);
  const coreCodePercent =
    popularRepoPrCount > 0 && Number.isFinite(coreRaw) && coreRaw >= 0
      ? Math.round(clampValue((coreRaw / popularRepoPrCount) * 100, 0, 100))
      : null;

  const rawRepos = Array.isArray(data.impact_repos)
    ? data.impact_repos
    : Array.isArray(metrics.impact_repos)
      ? metrics.impact_repos
      : [];

  const ownerPrefix = `${(typeof metrics.username === "string" &&
  metrics.username
    ? metrics.username
    : username
  ).toLowerCase()}/`;

  const seen = new Set<string>();
  const highStarRepos: Array<GhfindImpactRepo> = [];
  for (const item of rawRepos) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const raw = item as GhfindScanImpactRepoRaw;
    if (typeof raw.repo !== "string" || !raw.repo.includes("/")) {
      continue;
    }
    const stars = Number(raw.stars);
    const prs = Number(raw.prs);
    if (!Number.isFinite(stars) || !Number.isFinite(prs) || prs <= 0) {
      continue;
    }
    const lowered = raw.repo.toLowerCase();
    if (lowered.startsWith(ownerPrefix) || seen.has(lowered)) {
      continue;
    }
    seen.add(lowered);
    highStarRepos.push({
      repo: raw.repo,
      stars: Math.round(stars),
      prs: Math.round(prs),
    });
  }

  highStarRepos.sort((a, b) => b.stars - a.stars);

  return {
    mergedPrCount,
    popularRepoPrCount,
    coreCodePercent,
    highStarRepos: highStarRepos.slice(0, 3),
  };
};

interface GhfindScoreJsonPayload {
  username?: string;
  login?: string;
  name?: string;
  display_name?: string;
  score?: number;
  total_score?: number;
  tier?: string | { name?: string; label?: string; zh?: string; en?: string };
  tier_zh?: string;
  tier_en?: string;
  percentile?: number;
  rank?: number;
  total_users?: number;
  weekly_delta?: number;
  languages?: Array<string>;
  top_languages?: Array<string>;
  sub_scores?: Record<string, number | { score?: number; grade?: string }>;
  dimensions?: Record<string, number | { score?: number; grade?: string }>;
}

/**
 * Parses a JSON payload from `GET /api/score/{username}` into {@link GhfindData}.
 *
 * @param payload Raw JSON payload.
 * @param fallbackUsername Requested GitHub login.
 * @param lang Requested language (`en` | `zh`).
 * @returns Parsed {@link GhfindData}, or `null` if payload does not match the score schema.
 */
const parseGhfindScoreJson = (
  payload: unknown,
  fallbackUsername: string,
  lang: "en" | "zh",
): GhfindData | null => {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const data = payload as GhfindScoreJsonPayload;
  const rawScore =
    typeof data.score === "number"
      ? data.score
      : typeof data.total_score === "number"
        ? data.total_score
        : NaN;
  if (!Number.isFinite(rawScore)) {
    return null;
  }

  const score = Math.round(clampValue(rawScore, 0, 100));
  const username = data.username || data.login || fallbackUsername;
  const displayName = data.display_name || data.name || username;

  let tier = "";
  if (lang === "zh" && data.tier_zh) {
    tier = data.tier_zh;
  } else if (lang === "en" && data.tier_en) {
    tier = data.tier_en;
  } else if (typeof data.tier === "string") {
    tier = data.tier;
  } else if (data.tier && typeof data.tier === "object") {
    tier =
      (lang === "zh" ? data.tier.zh : data.tier.en) ||
      data.tier.label ||
      data.tier.name ||
      "";
  }

  const rankParts: Array<string> = [];
  if (typeof data.percentile === "number" && Number.isFinite(data.percentile)) {
    const topPct = Math.max(0.1, Number((100 - data.percentile).toFixed(1)));
    rankParts.push(lang === "zh" ? `前 ${topPct}%` : `Top ${topPct}%`);
  }
  if (typeof data.rank === "number" && Number.isFinite(data.rank)) {
    const rankStr = data.rank.toLocaleString("en-US");
    const totalStr =
      typeof data.total_users === "number" && Number.isFinite(data.total_users)
        ? ` / ${data.total_users.toLocaleString("en-US")}`
        : "";
    rankParts.push(
      lang === "zh" ? `第 ${rankStr}${totalStr}` : `#${rankStr}${totalStr}`,
    );
  }

  const weeklyDelta =
    typeof data.weekly_delta === "number" &&
    Number.isFinite(data.weekly_delta) &&
    data.weekly_delta !== 0
      ? `${data.weekly_delta > 0 ? "↑" : "↓"}${Math.abs(data.weekly_delta)} ${
          lang === "zh" ? "周" : "wk"
        }`
      : undefined;

  const rawDims = data.sub_scores ?? data.dimensions ?? {};
  const dimensions: Array<GhfindDimension> = DIMENSION_KEYS.map((key) => {
    const entry = rawDims[key];
    const dimScore =
      typeof entry === "number"
        ? Math.round(clampValue(entry, 0, 100))
        : typeof entry?.score === "number"
          ? Math.round(clampValue(entry.score, 0, 100))
          : 0;
    const grade =
      typeof entry === "object" && entry.grade
        ? entry.grade
        : scoreToGrade(dimScore);
    return { key, score: dimScore, grade };
  });

  const languages = (data.languages ?? data.top_languages ?? [])
    .filter(
      (item): item is string => typeof item === "string" && item.trim() !== "",
    )
    .slice(0, 3);

  return {
    username,
    displayName,
    score,
    weeklyDelta,
    tier,
    rankSummary: rankParts.join(" · "),
    languages,
    dimensions,
    prStats: undefined,
    source: "api",
  };
};

/**
 * Best-effort fetch of PR impact statistics from `/api/scan?username={username}`.
 *
 * @param baseUrl Normalized ghfind base URL.
 * @param username GitHub username.
 * @param apiKey Optional Bearer API key.
 * @returns Parsed PR stats, or `undefined` if unavailable/rate-limited.
 */
const fetchGhfindPrStats = async (
  baseUrl: string,
  username: string,
  apiKey?: string,
): Promise<GhfindPrStats | undefined> => {
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (apiKey) {
      headers["Authorization"] = `Bearer ${apiKey}`;
    }
    const response = await axios.get<unknown>(
      `${baseUrl}/api/scan?username=${encodeURIComponent(username)}`,
      {
        headers,
        timeout: REQUEST_TIMEOUT_MS,
        validateStatus: () => true,
      },
    );
    if (response.status >= 200 && response.status < 300) {
      return parseGhfindScanPrStats(response.data, username) ?? undefined;
    }
  } catch {
    // Non-fatal: card still renders score & dimensions cleanly without PR stats.
  }
  return undefined;
};

/**
 * Fetches developer trust score data from `ghfind.com`.
 *
 * Attempts the JSON `/api/score/{username}` endpoint first (using `GHFIND_API_KEY`
 * if configured) and seamlessly falls back to parsing the edge-cached radar SVG
 * at `/api/card/mini/{username}?variant=radar` when Cloudflare challenges `/api/score`.
 *
 * @param props Fetcher arguments.
 * @param props.username GitHub username.
 * @param props.locale Optional locale (`en` or `zh`).
 * @param props.includePrStats Skip the scan request for cards that only show a level.
 * @param props.apiDomain Optional ghfind base URL override (defaults to `https://ghfind.com`).
 * @returns Normalized {@link GhfindData}.
 */
const fetchGhfindStats = async ({
  username,
  locale,
  includePrStats = true,
  apiDomain = GHFIND_BASE_URL,
}: {
  username: string;
  locale?: string | undefined;
  includePrStats?: boolean;
  apiDomain?: string | undefined;
}): Promise<GhfindData> => {
  if (!username) {
    throw new MissingParamError(["username"]);
  }

  const lang = normalizeGhfindLang(locale);
  const baseUrl = apiDomain.replace(/\/+$/, "");
  const encodedUser = encodeURIComponent(username);
  const apiKey = process.env["GHFIND_API_KEY"]?.trim();

  const prStatsPromise = includePrStats
    ? fetchGhfindPrStats(baseUrl, username, apiKey)
    : Promise.resolve(undefined);

  // Channel 1: JSON score API (preferred when unchallenged or authenticated)
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (apiKey) {
      headers["Authorization"] = `Bearer ${apiKey}`;
    }
    const response = await axios.get<unknown>(
      `${baseUrl}/api/score/${encodedUser}`,
      {
        headers,
        timeout: REQUEST_TIMEOUT_MS,
        validateStatus: () => true,
      },
    );

    if (response.status === 404) {
      throw new CustomError(
        `Could not resolve ghfind score for '${username}'`,
        CustomError.GHFIND_USER_NOT_FOUND,
      );
    }

    if (response.status >= 200 && response.status < 300) {
      const parsed = parseGhfindScoreJson(response.data, username, lang);
      if (parsed) {
        const prStats = await prStatsPromise;
        return { ...parsed, prStats };
      }
    }
  } catch (err) {
    if (err instanceof CustomError) {
      throw err;
    }
    // Fall through to SVG channel on network / Cloudflare challenge errors.
  }

  // Channel 2: Edge-cached mini radar SVG (always bypasses CF challenge for GitHub Camo)
  try {
    const [response, prStats] = await Promise.all([
      axios.get<string>(
        `${baseUrl}/api/card/mini/${encodedUser}?variant=radar&theme=dark&lang=${lang}`,
        {
          responseType: "text",
          timeout: REQUEST_TIMEOUT_MS,
        },
      ),
      prStatsPromise,
    ]);

    return {
      ...parseGhfindRadarSvg(response.data, username),
      prStats,
    };
  } catch (err) {
    if (err instanceof CustomError) {
      throw err;
    }
    throw new CustomError(
      `Could not fetch ghfind score for '${username}'`,
      CustomError.GHFIND_ERROR,
    );
  }
};

export {
  fetchGhfindStats,
  normalizeGhfindLang,
  parseGhfindRadarSvg,
  parseGhfindScanPrStats,
  parseGhfindScoreJson,
};
