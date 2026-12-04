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
const WIDE_MIN_WIDTH = 640;
const WIDE_HEIGHT = 156;

const COMPACT_DEFAULT_WIDTH = 440;
const COMPACT_MIN_WIDTH = 360;
const COMPACT_HEIGHT = 195;

const MAX_BIO_LENGTH = 64;

const DIMENSION_LABELS: Record<
  "zh" | "en",
  Record<GhfindDimensionKey, string>
> = {
  zh: {
    account_maturity: "账号成熟",
    original_project_quality: "原创质量",
    contribution_quality: "贡献质量",
    ecosystem_impact: "生态影响",
    community_influence: "社区影响",
    activity_authenticity: "活跃真实",
  },
  en: {
    account_maturity: "Maturity",
    original_project_quality: "Originality",
    contribution_quality: "Contribs",
    ecosystem_impact: "Ecosystem",
    community_influence: "Community",
    activity_authenticity: "Authenticity",
  },
};

/**
 * Estimates visual pill width for short CJK or ASCII badge labels.
 *
 * @param text Plain label text.
 * @returns Pixel width for pill rectangle.
 */
const estimatePillWidth = (text: string): number => {
  let units = 0;
  for (const ch of text) {
    units += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 11.5 : 6.8;
  }
  return Math.max(38, Math.round(units + 18));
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
  .ghf-bio {
    font: 600 13.5px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.textColor};
  }
  .ghf-meta {
    font: 500 11.5px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.9;
  }
  .ghf-sub {
    font: 400 11px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.68;
  }
  .ghf-attribution {
    font: 500 11px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.55;
  }
  .ghf-score-value {
    font: 800 17.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.titleColor};
  }
  .ghf-score-delta {
    font: 700 10px 'Segoe UI', Ubuntu, 'PingFang SC', Sans-Serif;
    fill: ${colors.iconColor};
  }
  .ghf-tier-bg {
    fill: ${colors.iconColor};
    fill-opacity: 0.16;
  }
  .ghf-tier-text {
    font: 700 11px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.iconColor};
  }
  .ghf-ring-track {
    stroke: ${colors.ringColor};
    stroke-opacity: 0.2;
    fill: none;
  }
  .ghf-ring-progress {
    stroke: ${colors.ringColor};
    fill: none;
    stroke-linecap: round;
  }
  .ghf-divider {
    stroke: ${colors.textColor};
    stroke-opacity: 0.14;
  }
  .ghf-dim-label {
    font: 600 11.5px 'Segoe UI', Ubuntu, 'PingFang SC', 'Microsoft YaHei', Sans-Serif;
    fill: ${colors.textColor};
  }
  .ghf-bar-track {
    fill: ${colors.textColor};
    fill-opacity: 0.14;
  }
  .ghf-bar-primary {
    fill: ${colors.ringColor};
  }
  .ghf-bar-accent {
    fill: ${colors.iconColor};
  }
  .ghf-grade {
    font: 700 11px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.78;
  }
`;

/**
 * Renders the circular Lv.score indicator matching the stats card rank ring style.
 *
 * @param props Ring arguments.
 * @param props.cx Center X coordinate.
 * @param props.cy Center Y coordinate.
 * @param props.radius Ring radius.
 * @param props.score Numeric score (0-100).
 * @param props.weeklyDelta Optional weekly delta label.
 * @returns SVG markup fragment.
 */
const renderScoreRing = ({
  cx,
  cy,
  radius,
  score,
  weeklyDelta,
}: {
  cx: number;
  cy: number;
  radius: number;
  score: number;
  weeklyDelta: string | undefined;
}): string => {
  const circumference = 2 * Math.PI * radius;
  const filled = (circumference * clampValue(score, 0, 100)) / 100;
  const valueY = weeklyDelta ? 2 : 6;

  return `
    <g transform="translate(${cx}, ${cy})" data-testid="ghfind-score-ring">
      <circle r="${radius}" class="ghf-ring-track" stroke-width="5.5" />
      <circle
        r="${radius}"
        class="ghf-ring-progress"
        stroke-width="5.5"
        stroke-dasharray="${filled.toFixed(1)} ${circumference.toFixed(1)}"
        transform="rotate(-90)"
      />
      <text x="0" y="${valueY}" text-anchor="middle" class="ghf-score-value" data-testid="ghfind-score">Lv.${score}</text>
      ${
        weeklyDelta
          ? `<text x="0" y="17" text-anchor="middle" class="ghf-score-delta">${encodeHTML(weeklyDelta)}</text>`
          : ""
      }
    </g>
  `;
};

/**
 * Renders the 2x3 six-dimension bar grid.
 *
 * @param props Grid arguments.
 * @param props.dimensions Six ghfind dimensions.
 * @param props.lang Display language.
 * @param props.startX Left edge of column 1.
 * @param props.startY Baseline Y of row 1.
 * @param props.colStride Horizontal distance between columns.
 * @param props.rowGap Vertical distance between rows.
 * @param props.labelWidth Reserved width for dimension label.
 * @param props.barWidth Progress bar width.
 * @returns SVG markup fragment.
 */
const renderDimensionsGrid = ({
  dimensions,
  lang,
  startX,
  startY,
  colStride,
  rowGap,
  labelWidth,
  barWidth,
}: {
  dimensions: Array<GhfindDimension>;
  lang: "zh" | "en";
  startX: number;
  startY: number;
  colStride: number;
  rowGap: number;
  labelWidth: number;
  barWidth: number;
}): string => {
  const labels = DIMENSION_LABELS[lang];
  return dimensions
    .slice(0, 6)
    .map((dim, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const x = startX + col * colStride;
      const y = startY + row * rowGap;
      const fillWidth = Math.max(
        4,
        Math.round((barWidth * clampValue(dim.score, 0, 100)) / 100),
      );
      const barClass = col === 0 ? "ghf-bar-primary" : "ghf-bar-accent";
      const label = labels[dim.key];

      return `
        <g data-testid="ghfind-dim-${dim.key}">
          <text x="${x}" y="${y}" class="ghf-dim-label">${encodeHTML(label)}</text>
          <rect x="${x + labelWidth}" y="${y - 8}" width="${barWidth}" height="7" rx="3.5" class="ghf-bar-track" />
          <rect x="${x + labelWidth}" y="${y - 8}" width="${fillWidth}" height="7" rx="3.5" class="${barClass}" />
          <text x="${x + labelWidth + barWidth + 8}" y="${y}" class="ghf-grade">${encodeHTML(dim.grade)}</text>
        </g>
      `;
    })
    .join("");
};

/**
 * Renders the wide Bento-hero body layout (default 762x156, aligned with Stats + Top Langs row).
 *
 * @param data Fetched ghfind data.
 * @param config Layout configuration.
 * @param config.width Card width.
 * @param config.lang Display language.
 * @param config.bio Optional custom About Me bio.
 * @param config.hideTitle Whether the card title is hidden.
 * @param config.hideLanguages Whether to hide the top languages line.
 * @returns Sanitized SVG body fragment.
 */
const renderWideBody = (
  data: GhfindData,
  {
    width,
    lang,
    bio,
    hideTitle,
    hideLanguages,
  }: {
    width: number;
    lang: "zh" | "en";
    bio: string;
    hideTitle: boolean;
    hideLanguages: boolean;
  },
): string => {
  const dividerX = Math.round(width * 0.467); // ~356 on 762px
  const rightStartX = dividerX + 18;
  const rightAvail = width - 25 - rightStartX;
  const colGap = 18;
  const colWidth = Math.floor((rightAvail - colGap) / 2);
  const labelWidth = lang === "zh" ? 54 : 68;
  const gradeWidth = 18;
  const barWidth = Math.max(48, colWidth - labelWidth - gradeWidth);

  const cleanBio = bio ? truncateText(bio, MAX_BIO_LENGTH) : "";
  const pillWidth = data.tier ? estimatePillWidth(data.tier) : 0;

  let identityRows: string;
  if (cleanBio) {
    const rankX = data.tier ? 114 + pillWidth + 8 : 114;
    const subParts: Array<string> = [`@${data.username}`];
    if (!hideLanguages && data.languages.length > 0) {
      subParts.push(data.languages.join(" · "));
    }
    identityRows = `
      <text x="114" y="21" class="ghf-bio" data-testid="ghfind-bio">${encodeHTML(cleanBio)}</text>
      ${
        data.tier
          ? `
            <rect x="114" y="34" width="${pillWidth}" height="20" rx="10" class="ghf-tier-bg" />
            <text x="${114 + pillWidth / 2}" y="48" text-anchor="middle" class="ghf-tier-text" data-testid="ghfind-tier">${encodeHTML(data.tier)}</text>
          `
          : ""
      }
      ${
        data.rankSummary
          ? `<text x="${rankX}" y="48" class="ghf-meta" data-testid="ghfind-rank">${encodeHTML(data.rankSummary)}</text>`
          : ""
      }
      <text x="114" y="72" class="ghf-sub">${encodeHTML(subParts.join("  ·  "))}</text>
    `;
  } else {
    const handleText = `@${data.username}`;
    const handleWidth = Math.round(handleText.length * 8.2);
    const pillX = 114 + handleWidth + 8;
    const langLine =
      !hideLanguages && data.languages.length > 0
        ? data.languages.join(" · ")
        : "";
    identityRows = `
      <text x="114" y="21" class="ghf-bio" data-testid="ghfind-bio">${encodeHTML(handleText)}</text>
      ${
        data.tier
          ? `
            <rect x="${pillX}" y="7" width="${pillWidth}" height="20" rx="10" class="ghf-tier-bg" />
            <text x="${pillX + pillWidth / 2}" y="21" text-anchor="middle" class="ghf-tier-text" data-testid="ghfind-tier">${encodeHTML(data.tier)}</text>
          `
          : ""
      }
      ${
        data.rankSummary
          ? `<text x="114" y="48" class="ghf-meta" data-testid="ghfind-rank">${encodeHTML(data.rankSummary)}</text>`
          : ""
      }
      ${
        langLine
          ? `<text x="114" y="72" class="ghf-sub">${encodeHTML(langLine)}</text>`
          : ""
      }
    `;
  }

  const attribution = hideTitle
    ? ""
    : `<text x="${width - 25}" y="-21" text-anchor="end" class="ghf-attribution">ghfind.com</text>`;

  return `
    ${attribution}
    ${renderScoreRing({
      cx: 63,
      cy: 45,
      radius: 33,
      score: data.score,
      weeklyDelta: data.weeklyDelta,
    })}

    <g data-testid="ghfind-identity">
      ${identityRows}
    </g>

    <line x1="${dividerX}" y1="6" x2="${dividerX}" y2="80" class="ghf-divider" stroke-width="1" />

    ${renderDimensionsGrid({
      dimensions: data.dimensions,
      lang,
      startX: rightStartX,
      startY: 21,
      colStride: colWidth + colGap,
      rowGap: 26,
      labelWidth,
      barWidth,
    })}
  `;
};

/**
 * Renders the compact card body layout (default 440x195).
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
  const cleanBio = bio ? truncateText(bio, 42) : "";
  const primaryLine = cleanBio || `@${data.username}`;
  const pillWidth = data.tier ? estimatePillWidth(data.tier) : 0;
  const rankX = data.tier ? 102 + pillWidth + 8 : 102;

  const contentWidth = width - 50;
  const colGap = 16;
  const colWidth = Math.floor((contentWidth - colGap) / 2);
  const labelWidth = lang === "zh" ? 50 : 64;
  const barWidth = Math.max(42, colWidth - labelWidth - 16);

  const attribution = hideTitle
    ? ""
    : `<text x="${width - 25}" y="-21" text-anchor="end" class="ghf-attribution">ghfind.com</text>`;

  return `
    ${attribution}
    ${renderScoreRing({
      cx: 56,
      cy: 26,
      radius: 26,
      score: data.score,
      weeklyDelta: data.weeklyDelta,
    })}

    <g data-testid="ghfind-identity">
      <text x="102" y="18" class="ghf-bio" data-testid="ghfind-bio">${encodeHTML(primaryLine)}</text>
      ${
        data.tier
          ? `
            <rect x="102" y="28" width="${pillWidth}" height="18" rx="9" class="ghf-tier-bg" />
            <text x="${102 + pillWidth / 2}" y="41" text-anchor="middle" class="ghf-tier-text" data-testid="ghfind-tier">${encodeHTML(data.tier)}</text>
          `
          : ""
      }
      ${
        data.rankSummary
          ? `<text x="${rankX}" y="41" class="ghf-meta" data-testid="ghfind-rank">${encodeHTML(data.rankSummary)}</text>`
          : ""
      }
    </g>

    <line x1="25" y1="62" x2="${width - 25}" y2="62" class="ghf-divider" stroke-width="1" />

    ${renderDimensionsGrid({
      dimensions: data.dimensions,
      lang,
      startX: 25,
      startY: 82,
      colStride: colWidth + colGap,
      rowGap: 20,
      labelWidth,
      barWidth,
    })}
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
    hide_languages = false,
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
    desc: [bio, data.tier, data.rankSummary].filter(Boolean).join(" · "),
  });

  const body =
    resolvedLayout === "wide"
      ? renderWideBody(data, {
          width,
          lang,
          bio,
          hideTitle: hide_title,
          hideLanguages: hide_languages,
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
