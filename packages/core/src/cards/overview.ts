import { Card } from "../common/Card.js";
import type { CardColors } from "../common/color.js";
import { getLightDarkColors } from "../common/color.js";
import { kFormatter } from "../common/fmt.js";
import { encodeHTML } from "../common/html.js";
import { icons } from "../common/icons.js";
import { DEFAULT_LANG_COLOR } from "../common/languageColors.js";
import { clampValue, lowercaseTrim } from "../common/ops.js";
import type { Lang, StatsData, TopLangData } from "../fetchers/types.js";

import type { CardOptions, CommonCardOptions } from "./options.js";

interface OverviewCardOptions extends CommonCardOptions {
  card_width: number;
  custom_title: string;
  hide_title: boolean;
  hide_rank: boolean;
  hide: Array<string>;
  langs_count: number;
  disable_animations: boolean;
}

const DEFAULT_WIDTH = 762;
const MIN_WIDTH = 660;
const DEFAULT_HEIGHT = 184;
const DEFAULT_LANGS_COUNT = 6;
const MAX_LANGS_COUNT = 8;

/**
 * Truncates long language labels cleanly for compact columns.
 *
 * @param name Raw language name.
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
 * Filters hidden languages, sorts by byte size descending, and slices to requested count.
 *
 * @param topLangs Raw top languages map.
 * @param hide Lowercased language names to exclude.
 * @param langsCount Desired language count.
 * @returns Filtered list and total byte size.
 */
const trimTopLanguages = (
  topLangs: TopLangData,
  hide: Array<string>,
  langsCount: number,
): { langs: Array<Lang>; totalSize: number } => {
  const hiddenSet = new Set(hide.map(lowercaseTrim));
  const count = clampValue(langsCount, 1, MAX_LANGS_COUNT);
  const langs = Object.values(topLangs)
    .filter((lang) => lang.size > 0 && !hiddenSet.has(lowercaseTrim(lang.name)))
    .sort((a, b) => b.size - a.size)
    .slice(0, count);

  const totalSize = langs.reduce((acc, lang) => acc + lang.size, 0);
  return { langs, totalSize };
};

/**
 * Builds theme-scoped CSS for the unified GitHub Overview card.
 *
 * @param colors Resolved card palette.
 * @returns CSS stylesheet fragment.
 */
const buildStyles = (colors: CardColors): string => `
  .ov-stat-label {
    font: 500 12px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.9;
  }
  .ov-stat-val {
    font: 700 12.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.titleColor};
  }
  .ov-icon {
    fill: ${colors.iconColor};
  }
  .ov-ring-track {
    stroke: ${colors.ringColor};
    stroke-opacity: 0.2;
    fill: none;
  }
  .ov-ring-progress {
    stroke: ${colors.ringColor};
    fill: none;
    stroke-linecap: round;
  }
  .ov-rank-level {
    font: 800 22px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.titleColor};
  }
  .ov-rank-caption {
    font: 600 8.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    letter-spacing: 1.4px;
    fill: ${colors.textColor};
    opacity: 0.6;
  }
  .ov-caption {
    font: 600 10.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.62;
  }
  .ov-sub {
    font: 500 10.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.62;
  }
  .ov-attribution {
    font: 500 11px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.55;
  }
  .ov-divider {
    stroke: ${colors.textColor};
    stroke-opacity: 0.14;
  }
  .ov-bar-track {
    fill: ${colors.textColor};
    fill-opacity: 0.14;
  }
  .ov-lang-name {
    font: 500 11.5px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.94;
  }
  .ov-lang-pct {
    font: 600 11px 'Segoe UI', Ubuntu, Sans-Serif;
    fill: ${colors.textColor};
    opacity: 0.68;
  }
`;

/**
 * Renders the left pane containing GitHub Stats rows and the rank ring.
 *
 * @param stats Fetched GitHub stats.
 * @param hideRank Whether to omit the rank ring.
 * @param leftRightEdge Right edge of left pane.
 * @returns SVG markup fragment.
 */
const renderStatsPane = (
  stats: StatsData,
  hideRank: boolean,
  leftRightEdge: number,
): string => {
  const items = [
    {
      id: "stars",
      icon: icons.star,
      label: "Total Stars",
      value: String(kFormatter(stats.totalStars)),
    },
    {
      id: "commits",
      icon: icons.commits,
      label: "Total Commits",
      value: String(kFormatter(stats.totalCommits)),
    },
    {
      id: "prs",
      icon: icons.prs,
      label: "Total PRs",
      value: String(kFormatter(stats.totalPRs)),
    },
    {
      id: "issues",
      icon: icons.issues,
      label: "Total Issues",
      value: String(kFormatter(stats.totalIssues)),
    },
    {
      id: "contribs",
      icon: icons.contribs,
      label: "Contributed To",
      value: String(kFormatter(stats.contributedTo)),
    },
  ];

  const valX = hideRank ? leftRightEdge : leftRightEdge - 118;

  const rowsSvg = items
    .map((item, idx) => {
      const y = 14 + idx * 23;
      return `
        <g data-testid="overview-stat-${item.id}">
          <svg x="25" y="${y - 11}" width="13.5" height="13.5" viewBox="0 0 16 16" class="ov-icon">
            ${item.icon}
          </svg>
          <text x="46" y="${y}" class="ov-stat-label">${item.label}</text>
          <text x="${valX}" y="${y}" text-anchor="end" class="ov-stat-val">${encodeHTML(item.value)}</text>
        </g>
      `;
    })
    .join("");

  if (hideRank) {
    return `<g data-testid="overview-stats-section">${rowsSvg}</g>`;
  }

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const progress = clampValue(100 - stats.rank.percentile, 4, 100);
  const filled = (circumference * progress) / 100;
  const ringCx = leftRightEdge - 48;
  const ringCy = 57;

  return `
    <g data-testid="overview-stats-section">
      ${rowsSvg}
      <g transform="translate(${ringCx}, ${ringCy})" data-testid="overview-rank-ring">
        <circle r="${radius}" class="ov-ring-track" stroke-width="5.5" />
        <circle
          r="${radius}"
          class="ov-ring-progress"
          stroke-width="5.5"
          stroke-dasharray="${filled.toFixed(1)} ${circumference.toFixed(1)}"
          transform="rotate(-90)"
        />
        <text x="0" y="4" text-anchor="middle" class="ov-rank-level" data-testid="overview-rank">${encodeHTML(stats.rank.level)}</text>
        <text x="0" y="18" text-anchor="middle" class="ov-rank-caption">RANK</text>
      </g>
    </g>
  `;
};

/**
 * Renders the right pane containing the stacked language bar and 2-column legend.
 *
 * @param topLangs Fetched top languages map.
 * @param options Layout options.
 * @param options.hide Languages to exclude.
 * @param options.langsCount Maximum languages to display.
 * @param options.startX Left edge of right pane.
 * @param options.availWidth Available horizontal width.
 * @returns SVG markup fragment.
 */
const renderLanguagesPane = (
  topLangs: TopLangData,
  {
    hide,
    langsCount,
    startX,
    availWidth,
  }: {
    hide: Array<string>;
    langsCount: number;
    startX: number;
    availWidth: number;
  },
): string => {
  const { langs, totalSize } = trimTopLanguages(topLangs, hide, langsCount);

  const segments: Array<{ x: number; width: number; color: string }> = [];
  let cursorX = startX;
  if (totalSize > 0) {
    langs.forEach((lang, idx) => {
      const remaining = startX + availWidth - cursorX;
      const segW =
        idx === langs.length - 1
          ? remaining
          : Math.max(3, Math.round((lang.size / totalSize) * availWidth));
      const clampedW = Math.min(segW, remaining);
      if (clampedW > 0) {
        segments.push({
          x: cursorX,
          width: clampedW,
          color: lang.color || DEFAULT_LANG_COLOR,
        });
        cursorX += clampedW;
      }
    });
  }

  const colGap = 18;
  const colWidth = Math.floor((availWidth - colGap) / 2);
  const rowGap = langs.length > 6 ? 19 : 23;

  const legendSvg =
    langs.length > 0
      ? langs
          .map((lang, idx) => {
            const col = idx % 2;
            const row = Math.floor(idx / 2);
            const x = startX + col * (colWidth + colGap);
            const y = 55 + row * rowGap;
            const pct =
              totalSize > 0
                ? `${((lang.size / totalSize) * 100).toFixed(1)}%`
                : "0%";
            const color = lang.color || DEFAULT_LANG_COLOR;

            return `
              <g data-testid="overview-lang-${idx}">
                <circle cx="${x + 4.5}" cy="${y - 3.5}" r="4.2" fill="${color}" />
                <text x="${x + 14}" y="${y}" class="ov-lang-name">${encodeHTML(truncateText(lang.name, 13))}</text>
                <text x="${x + colWidth}" y="${y}" text-anchor="end" class="ov-lang-pct">${pct}</text>
              </g>
            `;
          })
          .join("")
      : `<text x="${startX}" y="60" class="ov-sub">No language data</text>`;

  return `
    <g data-testid="overview-langs-section">
      <text x="${startX}" y="13" class="ov-caption">Most Used Languages</text>
      ${
        langs.length > 0
          ? `<text x="${startX + availWidth}" y="13" text-anchor="end" class="ov-sub">Top ${langs.length}</text>`
          : ""
      }
      <defs>
        <clipPath id="overview-lang-bar-clip">
          <rect x="${startX}" y="22" width="${availWidth}" height="8" rx="4" />
        </clipPath>
      </defs>
      <rect x="${startX}" y="22" width="${availWidth}" height="8" rx="4" class="ov-bar-track" />
      <g clip-path="url(#overview-lang-bar-clip)">
        ${segments
          .map(
            (seg) =>
              `<rect x="${seg.x}" y="22" width="${seg.width}" height="8" fill="${seg.color}" />`,
          )
          .join("")}
      </g>
      ${legendSvg}
    </g>
  `;
};

/**
 * Renders a unified GitHub Overview card fusing Stats (left) and Top Languages (right)
 * along the exact 762px Bento spine (`dividerX = 368`) shared with ghfind and tokens cards.
 *
 * @param stats Fetched GitHub stats.
 * @param topLangs Fetched top languages.
 * @param options Card customization options.
 * @returns Rendered SVG markup.
 */
const renderOverviewCard = (
  stats: StatsData,
  topLangs: TopLangData,
  options: CardOptions<OverviewCardOptions> = {},
): string => {
  const {
    card_width,
    custom_title,
    hide_title = false,
    hide_border = false,
    hide_rank = false,
    hide = [],
    langs_count = DEFAULT_LANGS_COUNT,
    border_radius,
    disable_animations = false,
    ...colorOptions
  } = options;

  const width =
    card_width !== undefined && Number.isFinite(card_width)
      ? Math.max(MIN_WIDTH, card_width)
      : DEFAULT_WIDTH;
  const height = DEFAULT_HEIGHT;

  const dividerX = Math.round(width * 0.514); // 392 on 762px — aligned with ghfind & tokens
  const leftRightEdge = dividerX - 18;
  const rightStartX = dividerX + 20;
  const rightAvailWidth = width - 25 - rightStartX;

  const { lightColors, darkColors } = getLightDarkColors(colorOptions);
  const apostrophe = /s$/i.test(stats.name.trim()) ? "" : "s";
  const defaultTitle = `${stats.name}'${apostrophe} GitHub Overview`;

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
    title: `${card.title}, Rank: ${stats.rank.level}`,
    desc: `Stars: ${stats.totalStars}, Commits: ${stats.totalCommits}, PRs: ${stats.totalPRs}`,
  });

  const attribution = hide_title
    ? ""
    : `<text x="${width - 25}" y="-21" text-anchor="end" class="ov-attribution">github.com</text>`;

  const body = `
    ${attribution}
    ${renderStatsPane(stats, hide_rank, leftRightEdge)}
    <line x1="${dividerX}" y1="4" x2="${dividerX}" y2="108" class="ov-divider" stroke-width="1" />
    ${renderLanguagesPane(topLangs, {
      hide,
      langsCount: langs_count,
      startX: rightStartX,
      availWidth: rightAvailWidth,
    })}
  `;

  return card.render(body);
};

export { renderOverviewCard };
