import { Card } from "../common/Card.js";
import type { CardColors } from "../common/color.js";
import { getLightDarkColors } from "../common/color.js";
import { encodeHTML } from "../common/html.js";
import { clampValue } from "../common/ops.js";
import { normalizeGhfindLang } from "../fetchers/ghfind.js";
import type {
  GhfindData,
  GhfindDimension,
  GhfindDimensionKey,
  GhfindImpactRepo,
  GhfindPrStats,
} from "../fetchers/types.js";

import type { CardOptions, CommonCardOptions } from "./options.js";

export type GhfindLayout = "wide" | "compact";

interface GhfindCardOptions extends CommonCardOptions {
  card_width: number;
  custom_title: string;
  bio: string;
  layout: GhfindLayout;
  locale: string;
  hide_title: boolean;
  hide_languages: boolean;
  disable_animations: boolean;
}

const WIDE_DEFAULT_WIDTH = 762;
const WIDE_MIN_WIDTH = 660;
const WIDE_HEIGHT = 202;

const COMPACT_DEFAULT_WIDTH = 440;
const COMPACT_MIN_WIDTH = 360;
const COMPACT_HEIGHT = 195;

const MAX_BIO_LENGTH = 64;
const SEGMENT_COUNT = 6;

const MEDAL_COLORS = ["#f5b83d", "#b8c4d4", "#d48852"] as const;

const SHORT_DIMENSION_LABELS: Record<
  "zh" | "en",
  Record<GhfindDimensionKey, string>
> = {
  zh: {
    account_maturity: "成熟",
    original_project_quality: "原创",
    contribution_quality: "贡献",
    ecosystem_impact: "生态",
    community_influence: "社区",
    activity_authenticity: "真实",
  },
  en: {
    account_maturity: "Maturity",
    original_project_quality: "Original",
    contribution_quality: "Contribs",
    ecosystem_impact: "Ecosystem",
    community_influence: "Community",
    activity_authenticity: "Authentic",
  },
};

/**
 * Estimates visual pixel width for mixed ASCII / CJK text.
 *
 * @param text Plain string.
 * @param asciiPx Approximate width per ASCII char.
 * @param cjkPx Approximate width per CJK char.
 * @returns Estimated pixel width.
 */
const estimateTextWidth = (
  text: string,
  asciiPx: number,
  cjkPx: number,
): number => {
  let units = 0;
  for (const ch of text) {
    if (/[\u3000-\u9fff\uff00-\uffef]/.test(ch)) {
      units += cjkPx;
    } else if (/[ijlI1tf.,/:-]/.test(ch)) {
      units += asciiPx * 0.65;
    } else if (/[A-ZMWmw@]/.test(ch)) {
      units += asciiPx * 1.15;
    } else {
      units += asciiPx;
    }
  }
  return Math.round(units);
};

/**
 * Estimates pill width for short badge labels.
 *
 * @param text Plain label text.
 * @returns Pixel width for pill rectangle.
 */
const estimatePillWidth = (text: string): number =>
  Math.max(40, estimateTextWidth(text, 6.8, 11.5) + 18);

/**
 * Formats repository star counts compactly (e.g. `88553` -> `89k`, `1156` -> `1.2k`).
 *
 * @param stars Star count.
 * @returns Formatted label.
 */
const formatCompactStars = (stars: number): string => {
  if (stars >= 10_000) {
    return `${Math.round(stars / 1000)}k`;
  }
  if (stars >= 1000) {
    return `${(stars / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(stars);
};

/**
 * Truncates text to a maximum character count, appending an ellipsis if needed.
 *
 * @param text Raw text.
 * @param maxLen Maximum character count.
 * @returns Truncated string.
 */
const truncateText = (text: string, maxLen: number): string => {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}…`;
};

/**
 * Builds theme-scoped CSS for the ghfind card.
 *
 * @param colors Resolved card palette.
 * @returns CSS stylesheet fragment.
 */
const buildStyles = (colors: CardColors): string => `
  .ghf-hero-score {
    font: 800 30px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.titleColor};
    letter-spacing: -0.6px;
  }
  .ghf-hero-pr {
    font: 800 30px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.iconColor};
    letter-spacing: -0.6px;
  }
  .ghf-hero-unit {
    font: 500 13px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.85;
  }
  .ghf-score-delta {
    font: 700 11px 'Segoe UI', Ubuntu, 'PingFang SC', Sans-Serif;
    fill: ${colors.iconColor};
  }
  .ghf-meta {
    font: 500 11px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.86;
  }
  .ghf-caption {
    font: 500 10.5px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.62;
  }
  .ghf-attribution {
    font: 500 11px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.55;
  }
  .ghf-tier-bg {
    fill: ${colors.iconColor};
    fill-opacity: 0.18;
  }
  .ghf-tier-text {
    font: 700 11px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.iconColor};
  }
  .ghf-divider {
    stroke: ${colors.textColor};
    stroke-opacity: 0.14;
  }
  .ghf-dim-label {
    font: 600 10.5px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.85;
  }
  .ghf-seg-filled {
    fill: ${colors.iconColor};
  }
  .ghf-seg-empty {
    fill: ${colors.textColor};
    fill-opacity: 0.16;
  }
  .ghf-pill-bg {
    fill: ${colors.textColor};
    fill-opacity: 0.07;
    stroke: ${colors.textColor};
    stroke-opacity: 0.18;
  }
  .ghf-pill-repo {
    font: 700 10.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.titleColor};
  }
  .ghf-pill-stars {
    font: 600 10.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.88;
  }
  .ghf-medal-num {
    font: 800 8.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: #0e1628;
  }
`;

/**
 * Renders the 2x3 six-segment block bars matching the ghfind mini `bars` card.
 *
 * @param props Grid arguments.
 * @param props.dimensions Six ghfind dimensions.
 * @param props.lang Display language.
 * @param props.startX Left edge of column 1.
 * @param props.startY Baseline Y of row 1.
 * @param props.colStride Horizontal distance between columns.
 * @param props.rowGap Vertical distance between rows.
 * @param props.labelWidth Reserved width for dimension label.
 * @param props.segWidth Single segment block width.
 * @param props.segGap Gap between segment blocks.
 * @returns SVG markup fragment.
 */
const renderSegmentedBars = ({
  dimensions,
  lang,
  startX,
  startY,
  colStride,
  rowGap,
  labelWidth,
  segWidth,
  segGap,
}: {
  dimensions: Array<GhfindDimension>;
  lang: "zh" | "en";
  startX: number;
  startY: number;
  colStride: number;
  rowGap: number;
  labelWidth: number;
  segWidth: number;
  segGap: number;
}): string => {
  const labels = SHORT_DIMENSION_LABELS[lang];
  const segStep = segWidth + segGap;

  return dimensions
    .slice(0, 6)
    .map((dim, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const x = startX + col * colStride;
      const y = startY + row * rowGap;
      const filledCount = Math.round(
        (clampValue(dim.score, 0, 100) / 100) * SEGMENT_COUNT,
      );
      const label = labels[dim.key];

      const segments = Array.from({ length: SEGMENT_COUNT }, (_, segIdx) => {
        const cls = segIdx < filledCount ? "ghf-seg-filled" : "ghf-seg-empty";
        return `<rect x="${x + labelWidth + segIdx * segStep}" y="${y - 7.5}" width="${segWidth}" height="7" rx="1.5" class="${cls}" />`;
      }).join("");

      return `
        <g data-testid="ghfind-dim-${dim.key}">
          <text x="${x}" y="${y}" class="ghf-dim-label">${encodeHTML(label)}</text>
          ${segments}
        </g>
      `;
    })
    .join("");
};

/**
 * Renders the wrapped medal pills for top high-star repositories.
 *
 * @param repos Top external repositories merged into (up to 3).
 * @param startX Left edge of pill region.
 * @param startY Top edge of row 1.
 * @param maxWidth Available horizontal width.
 * @returns SVG markup fragment.
 */
const renderRepoPills = (
  repos: Array<GhfindImpactRepo>,
  startX: number,
  startY: number,
  maxWidth: number,
): string => {
  const pillHeight = 22;
  const gapX = 6;
  const gapY = 6;

  let curX = startX;
  let curY = startY;
  let rowIndex = 0;

  return repos
    .slice(0, 3)
    .map((item, idx) => {
      const repoLabel = truncateText(item.repo, 26);
      const starLabel = formatCompactStars(item.stars);
      const repoWidth = estimateTextWidth(repoLabel, 6.0, 10);
      const starWidth = estimateTextWidth(starLabel, 6.2, 10);
      const pillWidth = Math.min(
        maxWidth,
        24 + repoWidth + 18 + starWidth + 10,
      );

      if (curX > startX && curX + pillWidth > startX + maxWidth) {
        curX = startX;
        rowIndex += 1;
        curY = startY + rowIndex * (pillHeight + gapY);
      }

      const x = curX;
      const y = curY;
      curX += pillWidth + gapX;

      const medalColor = MEDAL_COLORS[idx] ?? MEDAL_COLORS[2];
      const starX = x + 24 + repoWidth + 5;
      const starTextX = starX + 13;

      return `
        <g data-testid="ghfind-pr-repo-${idx}">
          <rect x="${x}" y="${y}" width="${pillWidth}" height="${pillHeight}" rx="11" class="ghf-pill-bg" stroke-width="1" />
          <circle cx="${x + 12}" cy="${y + 11}" r="6.2" fill="${medalColor}" />
          <text x="${x + 12}" y="${y + 14}" text-anchor="middle" class="ghf-medal-num">${idx + 1}</text>
          <text x="${x + 23}" y="${y + 14.5}" class="ghf-pill-repo">${encodeHTML(repoLabel)}</text>
          <path
            d="M5.5 0.6l1.45 2.94 3.25.47-2.35 2.29.56 3.23L5.5 8l-2.91 1.53.56-3.23L.8 4.01l3.25-.47z"
            fill="#f5b83d"
            transform="translate(${starX}, ${y + 5.6})"
          />
          <text x="${starTextX}" y="${y + 14.5}" class="ghf-pill-stars">${encodeHTML(starLabel)}</text>
        </g>
      `;
    })
    .join("");
};

/**
 * Renders the right half featuring merged PR impact stats (matching ghfind `variant=pr`).
 *
 * @param prStats Parsed PR impact stats.
 * @param startX Left edge of right half.
 * @param availWidth Available horizontal width.
 * @returns SVG markup fragment.
 */
const renderPrImpactSection = (
  prStats: GhfindPrStats,
  startX: number,
  availWidth: number,
): string => {
  const countStr = String(prStats.mergedPrCount);
  const countWidth = Math.max(24, countStr.length * 18.5);
  const unitX = startX + countWidth + 8;

  const detailParts: Array<string> = [];
  if (prStats.popularRepoPrCount > 0) {
    detailParts.push(`${prStats.popularRepoPrCount} into popular repos`);
  }
  if (prStats.coreCodePercent !== null) {
    detailParts.push(`${prStats.coreCodePercent}% core code`);
  }
  const detailLine = detailParts.join(" · ");

  return `
    <g data-testid="ghfind-pr-section">
      <text x="${startX}" y="27" class="ghf-hero-pr" data-testid="ghfind-pr-count">${encodeHTML(countStr)}</text>
      <text x="${unitX}" y="27" class="ghf-hero-unit">merged PRs</text>
      ${
        detailLine
          ? `<text x="${startX}" y="48" class="ghf-meta" data-testid="ghfind-pr-summary">${encodeHTML(detailLine)}</text>`
          : ""
      }
      ${
        prStats.highStarRepos.length > 0
          ? `
            <text x="${startX}" y="68" class="ghf-caption">Landed in high-star projects</text>
            ${renderRepoPills(prStats.highStarRepos, startX, 77, availWidth)}
          `
          : ""
      }
    </g>
  `;
};

/**
 * Renders the wide Bento-hero body layout:
 * Left half = ghfind mini `bars` layout; Right half = ghfind `variant=pr` impact layout.
 *
 * @param data Fetched ghfind data.
 * @param config Layout configuration.
 * @param config.width Card width.
 * @param config.lang Display language.
 * @param config.bio Optional custom About Me bio.
 * @param config.hideTitle Whether the card title is hidden.
 * @returns Sanitized SVG body fragment.
 */
const renderWideBody = (
  data: GhfindData,
  {
    width,
    lang,
    bio,
    hideTitle,
  }: {
    width: number;
    lang: "zh" | "en";
    bio: string;
    hideTitle: boolean;
  },
): string => {
  const dividerX = Math.round(width * 0.514); // 392 on 762px — unified Bento spine
  const leftRightEdge = dividerX - 18;
  const rightStartX = dividerX + 20;
  const rightAvailWidth = width - 25 - rightStartX;

  const lvText = `Lv.${data.score}`;
  const lvWidth = Math.round(lvText.length * 16.5);
  const deltaX = 25 + lvWidth + 8;

  const pillWidth = data.tier ? estimatePillWidth(data.tier) : 0;
  const pillX = leftRightEdge - pillWidth;

  const cleanBio = bio ? truncateText(bio, MAX_BIO_LENGTH) : "";
  const rankParts = [cleanBio || `@${data.username}`, data.rankSummary].filter(
    Boolean,
  );
  const rankLine = rankParts.join(" · ");

  const segLabelWidth = lang === "zh" ? 30 : 66;
  const segWidth = lang === "zh" ? 15 : 12;
  const segGap = 3;
  const leftColStride =
    Math.floor((leftRightEdge - 25) / 2) + (lang === "zh" ? 4 : 6);

  const attribution = hideTitle
    ? ""
    : `<text x="${width - 25}" y="-21" text-anchor="end" class="ghf-attribution">ghfind.com</text>`;

  const rightSection = data.prStats
    ? renderPrImpactSection(data.prStats, rightStartX, rightAvailWidth)
    : `
      <g data-testid="ghfind-fallback-right">
        <text x="${rightStartX}" y="27" class="ghf-hero-unit">${
          data.languages.length > 0
            ? encodeHTML(data.languages.join(" · "))
            : encodeHTML(`@${data.username}`)
        }</text>
      </g>
    `;

  return `
    ${attribution}
    <g data-testid="ghfind-score-section">
      <text x="25" y="27" class="ghf-hero-score" data-testid="ghfind-score">${encodeHTML(lvText)}</text>
      ${
        data.weeklyDelta
          ? `<text x="${deltaX}" y="27" class="ghf-score-delta">${encodeHTML(data.weeklyDelta)}</text>`
          : ""
      }
      ${
        data.tier
          ? `
            <rect x="${pillX}" y="7" width="${pillWidth}" height="20" rx="10" class="ghf-tier-bg" />
            <text x="${pillX + pillWidth / 2}" y="21" text-anchor="middle" class="ghf-tier-text" data-testid="ghfind-tier">${encodeHTML(data.tier)}</text>
          `
          : ""
      }
      <text x="25" y="48" class="ghf-meta" data-testid="ghfind-rank">${encodeHTML(rankLine)}</text>
      ${renderSegmentedBars({
        dimensions: data.dimensions,
        lang,
        startX: 25,
        startY: 79,
        colStride: leftColStride,
        rowGap: 22,
        labelWidth: segLabelWidth,
        segWidth,
        segGap,
      })}
    </g>

    <line x1="${dividerX}" y1="4" x2="${dividerX}" y2="128" class="ghf-divider" stroke-width="1" />

    ${rightSection}
  `;
};

/**
 * Renders the compact card body layout (default 440x195, mini `bars` style).
 *
 * @param data Fetched ghfind data.
 * @param config Layout configuration.
 * @param config.width Card width.
 * @param config.lang Display language.
 * @param config.bio Optional custom About Me bio.
 * @param config.hideTitle Whether the card title is hidden.
 * @returns Sanitized SVG body fragment.
 */
const renderCompactBody = (
  data: GhfindData,
  {
    width,
    lang,
    bio,
    hideTitle,
  }: {
    width: number;
    lang: "zh" | "en";
    bio: string;
    hideTitle: boolean;
  },
): string => {
  const lvText = `Lv.${data.score}`;
  const lvWidth = Math.round(lvText.length * 16.5);
  const deltaX = 25 + lvWidth + 8;

  const pillWidth = data.tier ? estimatePillWidth(data.tier) : 0;
  const pillX = width - 25 - pillWidth;

  const cleanBio = bio ? truncateText(bio, 42) : "";
  const rankParts = [cleanBio || `@${data.username}`, data.rankSummary].filter(
    Boolean,
  );

  const segLabelWidth = lang === "zh" ? 34 : 60;
  const segWidth = lang === "zh" ? 15 : 12;
  const colStride = Math.floor((width - 50) / 2) + 6;

  const attribution = hideTitle
    ? ""
    : `<text x="${width - 25}" y="-21" text-anchor="end" class="ghf-attribution">ghfind.com</text>`;

  return `
    ${attribution}
    <g data-testid="ghfind-score-section">
      <text x="25" y="25" class="ghf-hero-score" data-testid="ghfind-score">${encodeHTML(lvText)}</text>
      ${
        data.weeklyDelta
          ? `<text x="${deltaX}" y="25" class="ghf-score-delta">${encodeHTML(data.weeklyDelta)}</text>`
          : ""
      }
      ${
        data.tier
          ? `
            <rect x="${pillX}" y="5" width="${pillWidth}" height="20" rx="10" class="ghf-tier-bg" />
            <text x="${pillX + pillWidth / 2}" y="19" text-anchor="middle" class="ghf-tier-text" data-testid="ghfind-tier">${encodeHTML(data.tier)}</text>
          `
          : ""
      }
      <text x="25" y="46" class="ghf-meta" data-testid="ghfind-rank">${encodeHTML(rankParts.join(" · "))}</text>
      ${renderSegmentedBars({
        dimensions: data.dimensions,
        lang,
        startX: 25,
        startY: 75,
        colStride,
        rowGap: 21,
        labelWidth: segLabelWidth,
        segWidth,
        segGap: 3,
      })}
    </g>
  `;
};

/**
 * Renders the theme-matched ghfind developer profile card SVG.
 *
 * @param data Normalized ghfind score data.
 * @param options Card customization options.
 * @returns Rendered SVG markup.
 */
const renderGhfindCard = (
  data: GhfindData,
  options: CardOptions<GhfindCardOptions> = {},
): string => {
  const {
    card_width,
    custom_title,
    bio = "",
    layout = "wide",
    locale,
    hide_title = false,
    hide_border = false,
    border_radius,
    disable_animations = false,
    ...colorOptions
  } = options;

  const lang = normalizeGhfindLang(locale);
  const resolvedLayout: GhfindLayout =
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
  const defaultTitle =
    lang === "zh"
      ? `${titleName} 的 GitHub 评分`
      : `${titleName}'s GitHub Score`;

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
    title: `${card.title}, Lv.${data.score}`,
    desc: [
      data.tier,
      data.rankSummary,
      data.prStats ? `${data.prStats.mergedPrCount} merged PRs` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  });

  const body =
    resolvedLayout === "wide"
      ? renderWideBody(data, {
          width,
          lang,
          bio,
          hideTitle: hide_title,
        })
      : renderCompactBody(data, {
          width,
          lang,
          bio,
          hideTitle: hide_title,
        });

  return card.render(body);
};

export { renderGhfindCard };
