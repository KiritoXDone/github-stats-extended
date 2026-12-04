import { renderOverviewCard } from "../cards/overview.js";
import type { ColorParams } from "../common/color.js";
import { findInvalidColorParam, pickColorParams } from "../common/color.js";
import {
  MissingParamError,
  describeError,
  retrieveSecondaryMessage,
} from "../common/error.js";
import { parseArray, parseBoolean } from "../common/ops.js";
import { renderError } from "../common/render.js";
import { fetchStats } from "../fetchers/stats.js";
import { fetchTopLanguages } from "../fetchers/top-languages.js";

import type { ApiResult } from "./api-result.js";

/** Query params the unified overview endpoint accepts, on top of shared color params. */
interface OverviewApiQuery extends ColorParams {
  username?: string;
  custom_title?: string;
  include_all_commits?: string;
  role?: string;
  exclude_repo?: string;
  hide?: string;
  langs_count?: string;
  card_width?: string;
  border_radius?: string;
  hide_title?: string;
  hide_border?: string;
  hide_rank?: string;
  disable_animations?: string;
}

/**
 * Render the unified GitHub Overview card (Stats + Top Languages) for a set of query params.
 *
 * @param query Raw query params.
 * @param query.username GitHub username.
 * @param query.custom_title Optional custom card title.
 * @param query.include_all_commits Whether to count all-time commits.
 * @param query.role Owner affiliations (comma-separated).
 * @param query.exclude_repo Repositories to exclude (comma-separated).
 * @param query.hide Languages to hide (comma-separated).
 * @param query.langs_count Number of languages to display (1-8).
 * @param query.card_width Optional card width override.
 * @param query.border_radius Card border radius.
 * @param query.hide_title Whether to hide the card title.
 * @param query.hide_border Whether to hide the card border.
 * @param query.hide_rank Whether to hide the rank ring.
 * @param query.disable_animations Whether to disable SVG animations.
 * @param pat Optional GitHub PAT override.
 * @returns The rendered card, or a rendered error.
 */
export default async (
  {
    username,
    custom_title,
    include_all_commits,
    role,
    exclude_repo,
    hide,
    langs_count,
    card_width,
    border_radius,
    hide_title,
    hide_border,
    hide_rank,
    disable_animations,
    ...remainingParams
  }: OverviewApiQuery,
  pat: string | null = null,
): Promise<ApiResult> => {
  const colorParams = pickColorParams(remainingParams);

  const invalidColorInput = findInvalidColorParam(colorParams);
  if (invalidColorInput) {
    return {
      status: "error - permanent",
      content: renderError({
        message: "Something went wrong",
        secondaryMessage: `Invalid color input for parameter "${invalidColorInput}"`,
      }),
    };
  }

  const borderRadiusParsed =
    border_radius === undefined ? undefined : parseFloat(border_radius);
  if (
    borderRadiusParsed !== undefined &&
    !Number.isFinite(borderRadiusParsed)
  ) {
    return {
      status: "error - permanent",
      content: renderError({
        message: "Something went wrong",
        secondaryMessage: 'Invalid number input for parameter "border_radius"',
        renderOptions: colorParams,
      }),
    };
  }

  const cardWidthParsed =
    card_width === undefined ? undefined : parseInt(card_width, 10);
  if (cardWidthParsed !== undefined && !Number.isFinite(cardWidthParsed)) {
    return {
      status: "error - permanent",
      content: renderError({
        message: "Something went wrong",
        secondaryMessage: 'Invalid number input for parameter "card_width"',
        renderOptions: colorParams,
      }),
    };
  }

  const langsCountParsed =
    langs_count === undefined ? undefined : parseInt(langs_count, 10);
  if (langsCountParsed !== undefined && !Number.isFinite(langsCountParsed)) {
    return {
      status: "error - permanent",
      content: renderError({
        message: "Something went wrong",
        secondaryMessage: 'Invalid number input for parameter "langs_count"',
        renderOptions: colorParams,
      }),
    };
  }

  try {
    const excludedRepos = parseArray(exclude_repo ?? "");
    const affiliations = parseArray(role ?? "");
    const login = username ?? "";

    const [stats, topLangs] = await Promise.all([
      fetchStats(
        login,
        parseBoolean(include_all_commits),
        excludedRepos,
        false,
        false,
        false,
        undefined,
        [],
        [],
        false,
        false,
        false,
        false,
        false,
        affiliations,
        false,
        false,
        false,
        pat,
      ),
      fetchTopLanguages(login, excludedRepos, 1, 0, affiliations, pat),
    ]);

    return {
      status: "success",
      content: renderOverviewCard(stats, topLangs, {
        ...colorParams,
        custom_title,
        card_width: cardWidthParsed,
        border_radius: borderRadiusParsed,
        hide_title: parseBoolean(hide_title),
        hide_border: parseBoolean(hide_border),
        hide_rank: parseBoolean(hide_rank),
        hide: parseArray(hide ?? ""),
        langs_count: langsCountParsed,
        disable_animations: parseBoolean(disable_animations),
      }),
    };
  } catch (err) {
    if (err instanceof Error) {
      return {
        status: "error - temporary",
        error: describeError(err),
        content: renderError({
          message: err.message,
          secondaryMessage: retrieveSecondaryMessage(err),
          renderOptions: {
            ...colorParams,
            show_repo_link: !(err instanceof MissingParamError),
          },
        }),
      };
    }
    return {
      status: "error - temporary",
      content: renderError({
        message: "An unknown error occurred",
        renderOptions: colorParams,
      }),
    };
  }
};
