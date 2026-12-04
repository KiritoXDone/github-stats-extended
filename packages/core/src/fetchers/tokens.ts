import axios from "axios";

import { CustomError, MissingParamError } from "../common/error.js";
import { clampValue } from "../common/ops.js";

import type { TokensData, TokensModelUsage } from "./types.js";

const TOKENS_BASE_URL = "https://tokens.ci";
const REQUEST_TIMEOUT_MS = 8000;

interface TokensUserPayload {
  user?: {
    username?: unknown;
    displayName?: unknown;
    isPrivate?: unknown;
    rank?: unknown;
  };
  stats?: {
    totalTokens?: unknown;
    totalCost?: unknown;
    inputTokens?: unknown;
    outputTokens?: unknown;
    cacheReadTokens?: unknown;
    cacheWriteTokens?: unknown;
    reasoningTokens?: unknown;
    activeDays?: unknown;
    sessionCount?: unknown;
  };
  clients?: unknown;
  modelUsage?: unknown;
  updatedAt?: unknown;
}

interface RawModelUsage {
  model?: unknown;
  tokens?: unknown;
  cost?: unknown;
  percentage?: unknown;
}

/**
 * Coerces a numeric API field to a finite non-negative number.
 *
 * @param value Raw field value.
 * @returns Non-negative finite number, or `0`.
 */
const asNonNegativeNumber = (value: unknown): number => {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : 0;
};

/**
 * Parses a JSON payload from `GET https://tokens.ci/api/users/{username}` into {@link TokensData}.
 *
 * @param payload Raw JSON payload.
 * @param fallbackUsername Requested GitHub login.
 * @returns Normalized {@link TokensData}.
 */
const parseTokensUserJson = (
  payload: unknown,
  fallbackUsername: string,
): TokensData => {
  if (!payload || typeof payload !== "object") {
    throw new CustomError(
      `Could not parse tokens.ci profile for '${fallbackUsername}'`,
      CustomError.TOKENS_ERROR,
    );
  }

  const data = payload as TokensUserPayload;
  const user = data.user;
  if (!user || typeof user !== "object") {
    throw new CustomError(
      `Could not resolve tokens.ci profile for '${fallbackUsername}'`,
      CustomError.TOKENS_USER_NOT_FOUND,
    );
  }

  if (user.isPrivate === true) {
    throw new CustomError(
      `tokens.ci profile for '${fallbackUsername}' is private`,
      CustomError.TOKENS_USER_NOT_FOUND,
    );
  }

  const username =
    typeof user.username === "string" && user.username.trim()
      ? user.username.trim()
      : fallbackUsername;
  const displayName =
    typeof user.displayName === "string" && user.displayName.trim()
      ? user.displayName.trim()
      : username;

  const rawRank = Number(user.rank);
  const rank =
    Number.isFinite(rawRank) && rawRank > 0 ? Math.round(rawRank) : null;

  const stats = data.stats ?? {};
  const totalTokens = Math.round(asNonNegativeNumber(stats.totalTokens));
  const totalCost = asNonNegativeNumber(stats.totalCost);
  const inputTokens = Math.round(asNonNegativeNumber(stats.inputTokens));
  const outputTokens = Math.round(asNonNegativeNumber(stats.outputTokens));
  const cacheReadTokens = Math.round(
    asNonNegativeNumber(stats.cacheReadTokens),
  );
  const cacheWriteTokens = Math.round(
    asNonNegativeNumber(stats.cacheWriteTokens),
  );
  const reasoningTokens = Math.round(
    asNonNegativeNumber(stats.reasoningTokens),
  );
  const activeDays = Math.round(asNonNegativeNumber(stats.activeDays));
  const sessionCount = Math.round(asNonNegativeNumber(stats.sessionCount));

  const clients = Array.isArray(data.clients)
    ? data.clients
        .filter(
          (item): item is string =>
            typeof item === "string" && item.trim() !== "",
        )
        .map((item) => item.trim())
    : [];

  const rawModels = Array.isArray(data.modelUsage) ? data.modelUsage : [];
  const parsedModels: Array<TokensModelUsage> = [];
  for (const entry of rawModels) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const item = entry as RawModelUsage;
    if (typeof item.model !== "string" || !item.model.trim()) {
      continue;
    }
    const tokens = Math.round(asNonNegativeNumber(item.tokens));
    if (tokens <= 0) {
      continue;
    }
    const cost = asNonNegativeNumber(item.cost);
    const pctRaw = Number(item.percentage);
    const percentage =
      Number.isFinite(pctRaw) && pctRaw >= 0
        ? clampValue(pctRaw, 0, 100)
        : totalTokens > 0
          ? clampValue((tokens / totalTokens) * 100, 0, 100)
          : 0;
    parsedModels.push({
      model: item.model.trim(),
      tokens,
      cost,
      percentage,
    });
  }

  parsedModels.sort((a, b) => b.tokens - a.tokens);

  const updatedAt =
    typeof data.updatedAt === "string" && data.updatedAt.trim()
      ? data.updatedAt.trim()
      : undefined;

  return {
    username,
    displayName,
    rank,
    totalTokens,
    totalCost,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens,
    activeDays,
    sessionCount,
    clients,
    modelUsage: parsedModels,
    updatedAt,
  };
};

/**
 * Fetches AI coding-assistant token usage stats from `tokens.ci`.
 *
 * @param props Fetcher arguments.
 * @param props.username GitHub username on tokens.ci.
 * @param props.apiDomain Optional base URL override (defaults to `https://tokens.ci`).
 * @returns Normalized {@link TokensData}.
 */
const fetchTokensStats = async ({
  username,
  apiDomain = TOKENS_BASE_URL,
}: {
  username: string;
  apiDomain?: string | undefined;
}): Promise<TokensData> => {
  if (!username) {
    throw new MissingParamError(["username"]);
  }

  const baseUrl = apiDomain.replace(/\/+$/, "");
  const encodedUser = encodeURIComponent(username);

  try {
    const response = await axios.get<unknown>(
      `${baseUrl}/api/users/${encodedUser}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": "github-stats-extended/1.0",
        },
        timeout: REQUEST_TIMEOUT_MS,
        validateStatus: () => true,
      },
    );

    if (response.status === 404) {
      throw new CustomError(
        `Could not resolve tokens.ci profile for '${username}'`,
        CustomError.TOKENS_USER_NOT_FOUND,
      );
    }

    if (response.status < 200 || response.status >= 300) {
      throw new CustomError(
        `Could not fetch tokens.ci profile for '${username}'`,
        CustomError.TOKENS_ERROR,
      );
    }

    return parseTokensUserJson(response.data, username);
  } catch (err) {
    if (err instanceof CustomError) {
      throw err;
    }
    throw new CustomError(
      `Could not fetch tokens.ci profile for '${username}'`,
      CustomError.TOKENS_ERROR,
    );
  }
};

export { fetchTokensStats, parseTokensUserJson };
