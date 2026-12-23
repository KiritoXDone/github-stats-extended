import { encodeHTML } from "../common/html.js";
import { WINDOW_DAYS } from "../fetchers/activity.js";
import type { ActivityTotals, DailyTotals } from "../fetchers/activity.js";

const FONT =
  "-apple-system, BlinkMacSystemFont, 'SF Pro Display', Inter, 'Helvetica Neue', 'Segoe UI', system-ui, sans-serif";
const colors = (dark: boolean) =>
  dark
    ? { ink: "#eeeeef", muted: "#aaaab2", rule: "#303037", fill: "#19191d" }
    : { ink: "#18181b", muted: "#55555e", rule: "#e0e0e7", fill: "#f8f8f9" };

const metrics = [
  ["stars", "Stars"],
  ["commits", "Commits"],
  ["tokens", "Agent tokens"],
] as const;

// Only the visible labels are rounded. Keep raw values for paths and titles.
const compactCount = new Intl.NumberFormat("en-US", {
  notation: "compact",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const formatCount = (n: number | undefined) => {
  if (n === undefined) {
    return "—";
  }
  return n < 1000 ? String(n) : compactCount.format(n).replace(/K$/, "k");
};

const sparkline = (
  history: Array<DailyTotals>,
  key: keyof ActivityTotals,
  compact: boolean,
  ink: string,
) => {
  const series = history.flatMap((row) => {
    const value = row[key];
    return value === undefined ? [] : [{ day: row.day, value }];
  });
  if (series.length < 2) {
    return "";
  }
  const width = compact ? 116 : 106;
  const height = compact ? 28 : 38;
  const values = series.map(({ value }) => value);
  const low = Math.min(...values);
  const range = Math.max(...values) - low;
  const points = series.map(({ day, value }) => ({
    x: Number(((day * width) / (WINDOW_DAYS - 1)).toFixed(1)),
    y: Number(
      (range ? height * (1 - (value - low) / range) : height / 2).toFixed(1),
    ),
  }));
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) {
    return "";
  }
  const path = "M" + points.map(({ x, y }) => `${x} ${y}`).join("L");
  return `<g transform="${compact ? "translate(2 86)" : "translate(151 37)"}" data-testid="trend-${key}">
      <path d="${path}V${height + 6}H${first.x}Z" fill="url(#fade)"/>
      <path d="${path}" stroke="${ink}" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${last.x}" cy="${last.y}" r="3" fill="${ink}"/>
    </g>`;
};

/** Each metric has its own scale and the same 14 UTC dates along the x-axis. */
export const renderActivityCard = (
  totals: ActivityTotals,
  history: Array<DailyTotals>,
  {
    dark,
    compact,
    fallback,
  }: { dark: boolean; compact: boolean; fallback: Array<string> },
) => {
  const { ink, muted, rule } = colors(dark);
  const width = compact ? 480 : 960;
  const height = compact ? 138 : 112;
  const title = metrics
    .map(
      ([key, label]) =>
        `${label} ${totals[key]?.toLocaleString("en-US") ?? "unavailable"}`,
    )
    .join(" · ");
  const columns = metrics
    .map(([key, label], i) => {
      const value = formatCount(totals[key]);
      const size = Math.min(
        compact ? 30 : 34,
        Math.floor((compact ? 122 : 139) / (0.61 * value.length)),
      );
      const x = (i * width) / 3 + (compact ? 19 : 28);
      return `<g transform="translate(${x} 0)">
      <text y="${compact ? 31 : 39}" font-size="${compact ? 17 : 18}" font-weight="500" fill="${muted}">${label}</text>
      <text data-testid="activity-${key}" y="${compact ? 68 : 81}" font-size="${size}" font-weight="600" letter-spacing="-1" fill="${ink}">${value}</text>
      ${sparkline(history, key, compact, ink)}
    </g>`;
    })
    .join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" role="img" aria-labelledby="title desc">
  <title id="title">${title}</title>
  <desc id="desc">Totals and independently scaled trends over the last ${WINDOW_DAYS} days.${fallback.length ? ` Last saved values used where available for ${fallback.join(" and ")}.` : ""}</desc>
  <defs>
    <linearGradient id="fade" x2="0" y2="1">
      <stop stop-color="${ink}" stop-opacity=".12"/><stop offset="1" stop-color="${ink}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="15" stroke="${rule}"/>
  <path d="M${width / 3} 23V${height - 23}M${(width * 2) / 3} 23V${height - 23}" stroke="${rule}"/>
  <g font-family="${FONT}" style="font-variant-numeric:tabular-nums">${columns}</g>
</svg>`;
};

/** Two small monochrome badges that can sit independently of the trend card. */
export const renderActivityBadges = (
  grade: string | undefined,
  score: number | undefined,
  dark: boolean,
  compact: boolean,
) => {
  const { ink, muted, rule, fill } = colors(dark);
  const rank = encodeHTML(grade ?? "—");
  const level = score === undefined ? "—" : `Lv.${score}`;
  const width = compact ? 229 : 326;
  const height = compact ? 29 : 38;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" role="img" aria-labelledby="title">
    <title id="title">GitHub rank ${rank} · ghfind ${level}</title>
    <g stroke="${rule}" fill="${fill}">
      <rect x=".5" y=".5" width="102" height="28" rx="7"/>
      <rect x="111.5" y=".5" width="117" height="28" rx="7"/>
      <path d="M66.5 7V22M173.5 7V22"/>
    </g>
    <g font-family="${FONT}" font-size="${compact ? 15 : 13.5}" font-weight="500" fill="${muted}" text-anchor="middle">
      <text x="34" y="19">GitHub</text>
      <text x="143" y="19">ghfind</text>
      <g font-weight="650" fill="${ink}">
        <text data-testid="activity-rank" x="84" y="19">${rank}</text>
        <text data-testid="activity-level" x="201" y="19">${level}</text>
      </g>
    </g>
  </svg>`;
};
