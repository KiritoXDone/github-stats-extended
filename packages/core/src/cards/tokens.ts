import { Card } from "../common/Card.js";
import type { CardColors } from "../common/color.js";
import { getLightDarkColors } from "../common/color.js";
import { encodeHTML } from "../common/html.js";
import { clampValue } from "../common/ops.js";
import type { TokensData, TokensModelUsage } from "../fetchers/types.js";

import type { CardOptions, CommonCardOptions } from "./options.js";

export type TokensLayout = "wide" | "compact";

interface TokensCardOptions extends CommonCardOptions {
  card_width: number;
  custom_title: string;
  layout: TokensLayout;
  hide_title: boolean;
  hide_cost: boolean;
  disable_animations: boolean;
}

const WIDE_DEFAULT_WIDTH = 762;
const WIDE_MIN_WIDTH = 660;
const WIDE_HEIGHT = 168;

const COMPACT_DEFAULT_WIDTH = 440;
const COMPACT_MIN_WIDTH = 360;
const COMPACT_HEIGHT = 168;

const MODEL_COLORS = [
  "#70a5fd",
  "#bf91f3",
  "#38bdae",
  "#f5b83d",
  "#f7768e",
  "#9aa5ce",
] as const;

/**
 * Formats large token counts compactly (e.g. `1.00T`, `482.6M`, `12.4K`, `0`).
 *
 * @param count Token count.
 * @returns Compact human-readable string.
 */
const formatCompactTokens = (count: number): string => {
  if (count >= 1e12) {
    return `${(count / 1e12).toFixed(2).replace(/\.?0+$/, "")}T`;
  }
  if (count >= 1e9) {
    return `${(count / 1e9).toFixed(2).replace(/\.?0+$/, "")}B`;
  }
  if (count >= 1e6) {
    return `${(count / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (count >= 1e3) {
    return `${(count / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return String(Math.round(count));
};

/**
 * Formats USD cost cleanly (e.g. `$507.5K`, `$1,240.50`, `$0.00`).
 *
 * @param cost Cost in USD.
 * @returns Formatted currency string.
 */
const formatUsdCost = (cost: number): string => {
  if (cost >= 100_000) {
    return `$${(cost / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return `$${cost.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

/**
 * Formats an ISO timestamp into a short UTC date label (e.g. `Dec 4, 2026`).
 *
 * @param iso Optional ISO timestamp string.
 * @returns Short date label, or empty string if unparseable.
 */
const formatShortDate = (iso?: string): string => {
  if (!iso) {
    return "";
  }
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return "";
  }
  return new Date(parsed).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
};

/**
 * Truncates long model identifiers cleanly for compact legends.
 *
 * @param name Raw model name.
 * @param maxLen Maximum characters.
 * @returns Truncated string.
 */
const truncateText = (name: string, maxLen: number): string => {
  const trimmed = name.trim();
  if (trimmed.length <= maxLen) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}…`;
};

/**
 * Builds theme-scoped CSS for the tokens card.
 *
 * @param colors Resolved card palette.
 * @returns CSS stylesheet fragment.
 */
const buildStyles = (colors: CardColors): string => `
  .tok-hero-value {
    font: 800 30px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.titleColor};
    letter-spacing: -0.6px;
  }
  .tok-hero-unit {
    font: 500 12.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.82;
  }
  .tok-cost {
    font: 700 12px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.iconColor};
  }
  .tok-meta {
    font: 500 11.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.86;
  }
  .tok-caption {
    font: 600 10.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.62;
  }
  .tok-stat-val {
    font: 700 12.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
  }
  .tok-sub {
    font: 500 10.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.65;
  }
  .tok-attribution {
    font: 500 11px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.55;
  }
  .tok-rank-bg {
    fill: ${colors.iconColor};
    fill-opacity: 0.18;
  }
  .tok-rank-text {
    font: 700 11px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.iconColor};
  }
  .tok-divider {
    stroke: ${colors.textColor};
    stroke-opacity: 0.14;
  }
  .tok-bar-track {
    fill: ${colors.textColor};
    fill-opacity: 0.14;
  }
  .tok-legend {
    font: 500 11px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.92;
  }
`;

/**
 * Renders the stacked multi-model bar and 2x2 legend matching the Top Languages aesthetic.
 *
 * @param props Model breakdown props.
 * @param props.models Sorted model usage list.
 * @param props.clients Active client names.
 * @param props.updatedAt Optional last updated ISO timestamp.
 * @param props.startX Left edge of right pane.
 * @param props.availWidth Available horizontal width.
 * @returns SVG markup fragment.
 */
const renderModelsPane = ({
  models,
  clients,
  updatedAt,
  startX,
  availWidth,
}: {
  models: Array<TokensModelUsage>;
  clients: Array<string>;
  updatedAt: string | undefined;
  startX: number;
  availWidth: number;
}): string => {
  const topModels = models.slice(0, 4);
  const topPctSum = topModels.reduce((acc, m) => acc + m.percentage, 0);
  const otherPct =
    models.length > 4 && topPctSum < 99.5 ? Math.max(0, 100 - topPctSum) : 0;

  const barSegments: Array<{ width: number; color: string; x: number }> = [];
  let cursorX = startX;
  const totalPct =
    topModels.reduce((acc, m) => acc + m.percentage, 0) + otherPct;

  if (totalPct > 0) {
    topModels.forEach((m, idx) => {
      const segW = Math.max(
        3,
        Math.round((clampValue(m.percentage, 0, 100) / totalPct) * availWidth),
      );
      const clampedW = Math.min(segW, startX + availWidth - cursorX);
      if (clampedW > 0) {
        barSegments.push({
          x: cursorX,
          width: clampedW,
          color: MODEL_COLORS[idx % MODEL_COLORS.length] ?? "#70a5fd",
        });
        cursorX += clampedW;
      }
    });
    if (otherPct > 0 && cursorX < startX + availWidth) {
      barSegments.push({
        x: cursorX,
        width: startX + availWidth - cursorX,
        color: MODEL_COLORS[5],
      });
    }
  }

  const colStride = Math.floor(availWidth / 2) + 4;
  const legendItems =
    topModels.length > 0
      ? topModels
          .map((m, idx) => {
            const col = idx % 2;
            const row = Math.floor(idx / 2);
            const x = startX + col * colStride;
            const y = 52 + row * 21;
            const color = MODEL_COLORS[idx % MODEL_COLORS.length] ?? "#70a5fd";
            const pctStr = `${m.percentage.toFixed(1).replace(/\.0$/, "")}%`;
            const label = `${truncateText(m.model, 15)} ${pctStr}`;

            return `
              <g data-testid="tokens-model-${idx}">
                <circle cx="${x + 4.5}" cy="${y - 3.5}" r="4.2" fill="${color}" />
                <text x="${x + 14}" y="${y}" class="tok-legend">${encodeHTML(label)}</text>
              </g>
            `;
          })
          .join("")
      : `<text x="${startX}" y="58" class="tok-sub" data-testid="tokens-empty">No submissions yet — run tokens login &amp; submit</text>`;

  const clientsText =
    clients.length > 0 ? truncateText(clients.slice(0, 4).join(" · "), 28) : "";
  const updatedLabel = formatShortDate(updatedAt);
  const footerText = updatedLabel ? `Updated ${updatedLabel}` : "";

  return `
    <g data-testid="tokens-models-section">
      <text x="${startX}" y="13" class="tok-caption">Top Models</text>
      ${
        clientsText
          ? `<text x="${startX + availWidth}" y="13" text-anchor="end" class="tok-sub" data-testid="tokens-clients">${encodeHTML(clientsText)}</text>`
          : ""
      }
      <defs>
        <clipPath id="tokens-bar-clip">
          <rect x="${startX}" y="22" width="${availWidth}" height="8" rx="4" />
        </clipPath>
      </defs>
      <rect x="${startX}" y="22" width="${availWidth}" height="8" rx="4" class="tok-bar-track" />
      <g clip-path="url(#tokens-bar-clip)">
        ${barSegments
          .map(
            (seg) =>
              `<rect x="${seg.x}" y="22" width="${seg.width}" height="8" fill="${seg.color}" />`,
          )
          .join("")}
      </g>
      ${legendItems}
      ${
        footerText
          ? `<text x="${startX}" y="94" class="tok-sub">${encodeHTML(footerText)}</text>`
          : ""
      }
    </g>
  `;
};

/**
 * Estimates pixel width of a hero numeric string like `482.6M` or `1.00T`.
 *
 * @param value Formatted compact metric string.
 * @returns Estimated pixel width at 30px bold font.
 */
const estimateHeroWidth = (value: string): number => {
  let width = 0;
  for (const ch of value) {
    if (ch === ".") {
      width += 8;
    } else if (/[A-Z]/.test(ch)) {
      width += 21;
    } else {
      width += 17.5;
    }
  }
  return Math.max(20, Math.round(width));
};

/**
 * Renders the wide Bento body layout (762x168) aligned with ghfind + Stats + Top Languages.
 *
 * @param data Normalized tokens.ci profile data.
 * @param config Layout configuration.
 * @param config.width Card width.
 * @param config.hideTitle Whether the card title is hidden.
 * @param config.hideCost Whether to hide the USD cost value.
 * @returns Sanitized SVG body fragment.
 */
const renderWideBody = (
  data: TokensData,
  {
    width,
    hideTitle,
    hideCost,
  }: {
    width: number;
    hideTitle: boolean;
    hideCost: boolean;
  },
): string => {
  const dividerX = Math.round(width * 0.514); // 392 on 762px — unified Bento spine
  const leftRightEdge = dividerX - 18;
  const rightStartX = dividerX + 20;
  const rightAvailWidth = width - 25 - rightStartX;

  const totalStr = formatCompactTokens(data.totalTokens);
  const totalWidth = estimateHeroWidth(totalStr);
  const unitX = 25 + totalWidth + 8;

  const rankLabel =
    data.rank === null ? "" : `#${data.rank.toLocaleString("en-US")}`;
  const rankPillW = rankLabel ? Math.max(42, rankLabel.length * 7.5 + 18) : 0;
  const rankPillX = leftRightEdge - rankPillW;

  const metaParts: Array<string> = [];
  if (data.activeDays > 0) {
    metaParts.push(`${data.activeDays}d active`);
  }
  if (data.sessionCount > 0) {
    metaParts.push(`${formatCompactTokens(data.sessionCount)} sessions`);
  }
  const metaSuffix = metaParts.join(" · ");

  const costStr = hideCost ? "" : formatUsdCost(data.totalCost);
  const costWidth = costStr ? Math.round(costStr.length * 7.2) : 0;
  const metaX = costStr ? 25 + costWidth + 8 : 25;

  const attribution = hideTitle
    ? ""
    : `<text x="${width - 25}" y="-21" text-anchor="end" class="tok-attribution">tokens.ci</text>`;

  return `
    ${attribution}
    <g data-testid="tokens-summary-section">
      <text x="25" y="26" class="tok-hero-value" data-testid="tokens-total" data-total="${data.totalTokens}">${encodeHTML(totalStr)}</text>
      <text x="${unitX}" y="26" class="tok-hero-unit">tokens</text>
      ${
        rankLabel
          ? `
            <rect x="${rankPillX}" y="6" width="${rankPillW}" height="20" rx="10" class="tok-rank-bg" />
            <text x="${rankPillX + rankPillW / 2}" y="20" text-anchor="middle" class="tok-rank-text" data-testid="tokens-rank">${encodeHTML(rankLabel)}</text>
          `
          : ""
      }
      ${
        costStr
          ? `<text x="25" y="48" class="tok-cost" data-testid="tokens-cost">${encodeHTML(costStr)}</text>`
          : ""
      }
      ${
        metaSuffix
          ? `<text x="${metaX}" y="48" class="tok-meta">${encodeHTML(costStr ? `· ${metaSuffix}` : metaSuffix)}</text>`
          : ""
      }

      <g data-testid="tokens-breakdown">
        <text x="25" y="75" class="tok-caption">Input</text>
        <text x="25" y="93" class="tok-stat-val">${encodeHTML(formatCompactTokens(data.inputTokens))}</text>

        <text x="144" y="75" class="tok-caption">Output</text>
        <text x="144" y="93" class="tok-stat-val">${encodeHTML(formatCompactTokens(data.outputTokens))}</text>

        <text x="263" y="75" class="tok-caption">Cache Read</text>
        <text x="263" y="93" class="tok-stat-val">${encodeHTML(formatCompactTokens(data.cacheReadTokens))}</text>
      </g>
    </g>

    <line x1="${dividerX}" y1="4" x2="${dividerX}" y2="96" class="tok-divider" stroke-width="1" />

    ${renderModelsPane({
      models: data.modelUsage,
      clients: data.clients,
      updatedAt: data.updatedAt,
      startX: rightStartX,
      availWidth: rightAvailWidth,
    })}
  `;
};

/**
 * Renders the compact body layout (440x168).
 *
 * @param data Normalized tokens.ci profile data.
 * @param config Layout configuration.
 * @param config.width Card width.
 * @param config.hideTitle Whether the card title is hidden.
 * @param config.hideCost Whether to hide the USD cost value.
 * @returns Sanitized SVG body fragment.
 */
const renderCompactBody = (
  data: TokensData,
  {
    width,
    hideTitle,
    hideCost,
  }: {
    width: number;
    hideTitle: boolean;
    hideCost: boolean;
  },
): string => {
  const totalStr = formatCompactTokens(data.totalTokens);
  const totalWidth = estimateHeroWidth(totalStr);
  const unitX = 25 + totalWidth + 8;

  const rankLabel =
    data.rank === null ? "" : `#${data.rank.toLocaleString("en-US")}`;
  const rankPillW = rankLabel ? Math.max(42, rankLabel.length * 7.5 + 18) : 0;
  const rankPillX = width - 25 - rankPillW;

  const costStr = hideCost ? "" : formatUsdCost(data.totalCost);
  const costWidth = costStr ? Math.round(costStr.length * 7.2) : 0;
  const metaParts: Array<string> = [];
  if (data.activeDays > 0) {
    metaParts.push(`${data.activeDays}d active`);
  }
  if (data.sessionCount > 0) {
    metaParts.push(`${formatCompactTokens(data.sessionCount)} sessions`);
  }
  const metaSuffix = metaParts.join(" · ");

  const attribution = hideTitle
    ? ""
    : `<text x="${width - 25}" y="-21" text-anchor="end" class="tok-attribution">tokens.ci</text>`;

  return `
    ${attribution}
    <g data-testid="tokens-summary-section">
      <text x="25" y="26" class="tok-hero-value" data-testid="tokens-total" data-total="${data.totalTokens}">${encodeHTML(totalStr)}</text>
      <text x="${unitX}" y="26" class="tok-hero-unit">tokens</text>
      ${
        rankLabel
          ? `
            <rect x="${rankPillX}" y="6" width="${rankPillW}" height="20" rx="10" class="tok-rank-bg" />
            <text x="${rankPillX + rankPillW / 2}" y="20" text-anchor="middle" class="tok-rank-text" data-testid="tokens-rank">${encodeHTML(rankLabel)}</text>
          `
          : ""
      }
      ${
        costStr
          ? `<text x="25" y="48" class="tok-cost" data-testid="tokens-cost">${encodeHTML(costStr)}</text>`
          : ""
      }
      ${
        metaSuffix
          ? `<text x="${costStr ? 25 + costWidth + 8 : 25}" y="48" class="tok-meta">${encodeHTML(costStr ? `· ${metaSuffix}` : metaSuffix)}</text>`
          : ""
      }

      <g data-testid="tokens-breakdown">
        <text x="25" y="75" class="tok-caption">Input</text>
        <text x="25" y="93" class="tok-stat-val">${encodeHTML(formatCompactTokens(data.inputTokens))}</text>

        <text x="155" y="75" class="tok-caption">Output</text>
        <text x="155" y="93" class="tok-stat-val">${encodeHTML(formatCompactTokens(data.outputTokens))}</text>

        <text x="285" y="75" class="tok-caption">Cache Read</text>
        <text x="285" y="93" class="tok-stat-val">${encodeHTML(formatCompactTokens(data.cacheReadTokens))}</text>
      </g>
    </g>
  `;
};

/**
 * Renders the theme-matched tokens.ci AI token usage card SVG.
 *
 * @param data Normalized tokens.ci user data.
 * @param options Card customization options.
 * @returns Rendered SVG markup.
 */
const renderTokensCard = (
  data: TokensData,
  options: CardOptions<TokensCardOptions> = {},
): string => {
  const {
    card_width,
    custom_title,
    layout = "wide",
    hide_title = false,
    hide_border = false,
    hide_cost = false,
    border_radius,
    disable_animations = false,
    ...colorOptions
  } = options;

  const resolvedLayout: TokensLayout =
    layout === "compact" ? "compact" : "wide";

  const defaultWidth =
    resolvedLayout === "wide" ? WIDE_DEFAULT_WIDTH : COMPACT_DEFAULT_WIDTH;
  const minWidth =
    resolvedLayout === "wide" ? WIDE_MIN_WIDTH : COMPACT_MIN_WIDTH;
  const width =
    card_width !== undefined && Number.isFinite(card_width)
      ? Math.max(minWidth, card_width)
      : defaultWidth;
  const height = resolvedLayout === "wide" ? WIDE_HEIGHT : COMPACT_HEIGHT;

  const { lightColors, darkColors } = getLightDarkColors(colorOptions);
  const titleName = data.displayName || data.username;
  const defaultTitle = `${titleName}'s AI Token Usage`;

  const card = new Card({
    width,
    height,
    border_radius,
    colors: { light: lightColors, dark: darkColors },
    customTitle: custom_title,
    defaultTitle,
  });

  card.setHideBorder(hide_border);
  card.setHideTitle(hide_title);
  if (disable_animations) {
    card.disableAnimations();
  }

  card.setCSS({
    light: buildStyles,
    dark: buildStyles,
  });

  card.setAccessibilityLabel({
    title: `${card.title}, ${formatCompactTokens(data.totalTokens)} tokens`,
    desc: [
      `${formatCompactTokens(data.totalTokens)} tokens`,
      hide_cost ? "" : formatUsdCost(data.totalCost),
      data.rank === null ? "" : `Rank #${data.rank}`,
    ]
      .filter(Boolean)
      .join(" · "),
  });

  const body =
    resolvedLayout === "wide"
      ? renderWideBody(data, {
          width,
          hideTitle: hide_title,
          hideCost: hide_cost,
        })
      : renderCompactBody(data, {
          width,
          hideTitle: hide_title,
          hideCost: hide_cost,
        });

  return card.render(body);
};

export { formatCompactTokens, renderTokensCard };
