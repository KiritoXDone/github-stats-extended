import type { GhfindLayout } from "../cards/ghfind.js";
import { renderGhfindCard } from "../cards/ghfind.js";
import type { ColorParams } from "../common/color.js";
import { findInvalidColorParam, pickColorParams } from "../common/color.js";
import {
  MissingParamError,
  describeError,
  retrieveSecondaryMessage,
} from "../common/error.js";
import { parseBoolean } from "../common/ops.js";
import { renderError } from "../common/render.js";
import { fetchGhfindStats } from "../fetchers/ghfind.js";

import type { ApiResult } from "./api-result.js";

/** Query params the ghfind endpoint accepts, on top of the shared color params. */
interface GhfindApiQuery extends ColorParams {
  username?: string;
  bio?: string;
  custom_title?: string;
  layout?: string;
  locale?: string;
  card_width?: string;
  border_radius?: string;
  hide_title?: string;
  hide_border?: string;
  hide_languages?: string;
  disable_animations?: string;
  api_domain?: string;
}

const VALID_USERNAME = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/;
const VALID_LAYOUTS: ReadonlySet<string> = new Set(["wide", "compact"]);

/**
 * Render the ghfind developer profile card for a set of query params.
 *
 * @param query Raw query params.
 * @param query.username GitHub username.
 * @param query.bio Optional About Me line.
 * @param query.custom_title Optional custom card title.
 * @param query.layout Card layout (`wide` or `compact`).
 * @param query.locale Display locale (`en` or `zh`).
 * @param query.card_width Optional card width override.
 * @param query.border_radius Card border radius.
 * @param query.hide_title Whether to hide the card title.
 * @param query.hide_border Whether to hide the card border.
 * @param query.hide_languages Whether to hide the languages line.
 * @param query.disable_animations Whether to disable SVG animations.
 * @param query.api_domain Optional ghfind base URL override.
 * @returns The rendered card, or a rendered error.
 */
export default async ({
  username,
  bio,
  custom_title,
  layout,
  locale,
  card_width,
  border_radius,
  hide_title,
  hide_border,
  hide_languages,
  disable_animations,
  api_domain,
  ...remainingParams
}: GhfindApiQuery): Promise<ApiResult> => {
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

  if (username && !VALID_USERNAME.test(username)) {
    return {
      status: "error - permanent",
      content: renderError({
        message: "Something went wrong",
        secondaryMessage: "Username contains invalid characters",
        renderOptions: colorParams,
      }),
    };
  }

  if (layout !== undefined && !VALID_LAYOUTS.has(layout)) {
    return {
      status: "error - permanent",
      content: renderError({
        message: "Something went wrong",
        secondaryMessage: 'Invalid layout. Expected "wide" or "compact"',
        renderOptions: colorParams,
      }),
    };
  }

  try {
    const data = await fetchGhfindStats({
      username: username ?? "",
      locale,
      apiDomain: api_domain,
    });

    return {
      status: "success",
      content: renderGhfindCard(data, {
        ...colorParams,
        bio,
        custom_title,
        layout: layout as GhfindLayout | undefined,
        locale,
        card_width: cardWidthParsed,
        border_radius: borderRadiusParsed,
        hide_title: parseBoolean(hide_title),
        hide_border: parseBoolean(hide_border),
        hide_languages: parseBoolean(hide_languages),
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
