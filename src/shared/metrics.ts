// Shared data types + metric helpers used by both the popup and the on-page overlay.

import type { ChannelBaseline } from "./channelFeed";

export interface VideoData {
  videoId?: string;
  title?: string;
  channelName?: string;
  views?: string;
  subscribers?: string;
  thumbnailUrl?: string;
  date?: string;
  likes?: string;
  comments?: string; // '' / undefined = unknown, '0' = none or comments turned off
  baseline?: ChannelBaseline | null; // channel medians (RSS feed); null/undefined = not enough data
}

export interface ComputedMetrics {
  viewCount: number;
  subCount: number;
  likeCount: number;
  commentCount: number | null; // null when unknown
  daysSince: number;
  velocity: number;
  // Engagement rate = (likes + comments) ÷ views × 100. null when likes are hidden or comments are unknown.
  engagement: number | null;
  // Compared with the channel's typical video (median of its recent uploads). null = not enough data.
  viewsVsChannel: number | null; // total views ÷ median views, e.g. 2.3 = 2.3x a typical video
  velocityVsChannel: number | null; // views/day ÷ median views/day, e.g. 2.1 = 2.1x faster
  baselineSample: number | null; // how many channel videos the medians are based on
  // Engagement per 1K views: likes ÷ views × 1000 and comments ÷ views × 1000 (null when unknown).
  likesPer1K: number | null;
  commentsPer1K: number | null;
  // Virality Score = views ÷ channel subscribers. null when the subscriber count is missing.
  score: string | null;
  scoreValue: number | null;
}

export interface BenchmarkData extends ComputedMetrics {
  title: string;
  thumbnailUrl?: string;
  channelName?: string;
  savedAt: number;
}

export const BENCHMARK_KEY = "viewstat_benchmark";

// ---------- Parsing / formatting ----------

// count ÷ views × 1000, or null when either side is unknown.
const per1K = (count: number | null, views: number): number | null =>
  count !== null && views > 0 ? (count / views) * 1000 : null;

export const parseCount = (str?: string): number => {
  if (!str) return 0;
  const clean = str.replace(/,| views| subscribers| likes/g, "");
  const last = clean.slice(-1).toUpperCase();
  const num = parseFloat(clean);
  if (last === "K") return num * 1000;
  if (last === "M") return num * 1000000;
  if (last === "B") return num * 1000000000;
  return isNaN(num) ? 0 : num;
};

export const formatLarge = (num: number): string => {
  // Truncate compact values instead of rounding them. This avoids displaying
  // a higher view count than the actual count (e.g. 17,989,779 as 18.0M).
  if (num >= 1000000) return (Math.floor(num / 100000) / 10).toFixed(1) + "M";
  if (num >= 1000) return (Math.floor(num / 100) / 10).toFixed(1) + "K";
  return Math.round(num).toString();
};

export const timeAgo = (dateString?: string): string => {
  if (!dateString) return "recently";
  const d = new Date(dateString);
  if (isNaN(d.getTime())) return dateString;
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days < 0) return "recently";
  if (days < 1) return "today";
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
};

export const joinList = (items: string[]): string => {
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
};

// ---------- Core metrics ----------

export const computeMetrics = (d: VideoData): ComputedMetrics => {
  const viewCount = parseCount(d.views);
  const subCount = parseCount(d.subscribers);
  const likeCount = parseCount(d.likes);
  const commentCount = d.comments ? parseCount(d.comments) : null;

  const now = new Date();
  let date = new Date(d.date || "");
  if (isNaN(date.getTime()) && d.date) date = new Date(Date.parse(d.date));
  if (isNaN(date.getTime())) date = now;

  const daysSince = Math.max(
    1,
    Math.floor((now.getTime() - date.getTime()) / 86400000),
  );
  const velocity = Math.round(viewCount / daysSince);
  // Likes of 0 means hidden/unavailable (the scraper defaults missing likes to '0').
  const engagement =
    viewCount > 0 && likeCount > 0 && commentCount !== null
      ? ((likeCount + commentCount) / viewCount) * 100
      : null;

  const scoreValue = subCount > 0 ? viewCount / subCount : null;
  const baseline = d.baseline ?? null;

  return {
    viewCount,
    subCount,
    likeCount,
    commentCount,
    daysSince,
    velocity,
    engagement,
    viewsVsChannel:
      baseline && baseline.medianViews > 0
        ? viewCount / baseline.medianViews
        : null,
    velocityVsChannel:
      baseline && baseline.medianViewsPerDay > 0
        ? viewCount / daysSince / baseline.medianViewsPerDay
        : null,
    baselineSample: baseline ? baseline.sampleSize : null,
    likesPer1K: per1K(likeCount > 0 ? likeCount : null, viewCount), // 0 likes = hidden/unavailable
    commentsPer1K: per1K(commentCount, viewCount),
    score: scoreValue !== null ? scoreValue.toFixed(1) : null,
    scoreValue,
  };
};

// Short reason / detail line for the engagement card.
export const engagementNote = (m: ComputedMetrics): string => {
  if (m.viewCount <= 0) return "No views yet";
  if (m.likeCount <= 0) return "Likes hidden or unavailable";
  if (m.commentCount === null) return "Comment count unavailable";
  return `${formatLarge(m.likeCount)} likes · ${formatLarge(m.commentCount)} comments`;
};

export const NO_BASELINE_TEXT = "Not enough channel data available";

export const NO_SCORE_TEXT = "Not enough data available";

// Re-derive the score fields for metrics saved earlier: older saves used a 1000-subscriber
// fallback for virality and a likes-only engagement rate (no comment count stored).
export const withCurrentScore = <T extends ComputedMetrics>(m: T): T => {
  const scoreValue = m.subCount > 0 ? m.viewCount / m.subCount : null;
  const stored = m as {
    commentCount?: number | null;
    viewsVsChannel?: number | null;
    velocityVsChannel?: number | null;
    baselineSample?: number | null;
  };
  const commentCount = stored.commentCount ?? null;
  const engagement =
    m.viewCount > 0 && m.likeCount > 0 && commentCount !== null
      ? ((m.likeCount + commentCount) / m.viewCount) * 100
      : null;
  return {
    ...m,
    scoreValue,
    score: scoreValue !== null ? scoreValue.toFixed(1) : null,
    commentCount,
    engagement,
    viewsVsChannel: stored.viewsVsChannel ?? null,
    velocityVsChannel: stored.velocityVsChannel ?? null,
    baselineSample: stored.baselineSample ?? null,
    likesPer1K: per1K(m.likeCount > 0 ? m.likeCount : null, m.viewCount),
    commentsPer1K: per1K(commentCount, m.viewCount),
  };
};

export interface Tier {
  name: string;
  note: string;
  color: string;
  label: string;
}

export const getRankTier = (m: ComputedMetrics): Tier | null => {
  const s = m.scoreValue;
  if (s === null) return null; // no subscriber count -> no tier
  const make = (name: string, note: string, color: string): Tier => ({
    name,
    note,
    color,
    label: `${name} Tier (${note})`,
  });
  if (s > 5.0) return make("Diamond", "Top 1%", "#b9f2ff");
  if (s > 2.0) return make("Gold", "Top 5%", "#ffd24a");
  if (s > 0.5) return make("Silver", "Top 20%", "#c8ccd4");
  return make("Bronze", "Below Top 20%", "#cd7f32");
};

export const getGrowthStatus = (
  m: ComputedMetrics,
): { label: string; color: string } => {
  const { velocity, subCount, daysSince } = m;
  const viralThreshold = Math.max(subCount * 0.05, 500);
  if (velocity > viralThreshold * 5)
    return { label: "🔥 Viral", color: "#ff4d4d" };
  if (velocity > viralThreshold)
    return { label: "🚀 Trending", color: "#34d16f" };
  if (daysSince < 7 && velocity > 100)
    return { label: "✨ New & Rising", color: "#f5b83d" };
  if (m.engagement !== null && m.engagement > 8)
    return { label: "💎 High Engagement", color: "#a56bff" };
  return { label: "● Stable Growth", color: "#8b93a3" };
};

export const explainPerformance = (
  m: ComputedMetrics,
): { good: boolean; title: string; text: string } => {
  const growth = getGrowthStatus(m).label;
  const parts: string[] = [];
  if (m.scoreValue !== null && m.scoreValue >= 2)
    parts.push(
      `it has reached ${m.score}x the channel's subscriber count in views`,
    );
  if (m.velocityVsChannel !== null && m.velocityVsChannel >= 1.5) {
    parts.push(
      `it is gaining views ${m.velocityVsChannel.toFixed(1)}x faster than this channel's typical video`,
    );
  } else if (/Viral|Trending|Rising/.test(growth)) {
    parts.push(`it is gaining about ${formatLarge(m.velocity)} views per day`);
  }
  if (m.engagement !== null && m.engagement >= 4)
    parts.push(
      `viewers are engaging strongly (${m.engagement.toFixed(1)}% engagement rate)`,
    );
  if (parts.length) {
    return {
      good: true,
      title: "Why is this video performing well?",
      text: `This video is doing well because ${joinList(parts)}.`,
    };
  }
  return {
    good: false,
    title: "How is this video performing?",
    text: `This video is averaging ${formatLarge(m.velocity)} views per day${m.engagement !== null ? ` with a ${m.engagement.toFixed(1)}% engagement rate` : ""}. No standout growth signals yet.`,
  };
};

// ---------- Trend chart helpers (estimated curve; real daily history is not scraped) ----------

export type Range = "24H" | "1W" | "28D" | "90D" | "Max";
export const RANGES: { key: Range; label: string }[] = [
  { key: "24H", label: "Last 24 hours" },
  { key: "1W", label: "Last 7 days" },
  { key: "28D", label: "Last 28 days" },
  { key: "90D", label: "Last 90 days" },
  { key: "Max", label: "Since published" },
];

export const rangeDays = (range: Range, daysSince: number): number => {
  switch (range) {
    case "24H":
      return 1;
    case "1W":
      return 7;
    case "28D":
      return 28;
    case "90D":
      return 90;
    default:
      return Math.max(2, daysSince);
  }
};

export const buildTrend = (
  range: Range,
  viewCount: number,
  daysSince: number,
): number[] => {
  const segments = 20;
  const seed = (viewCount % 100) / 100;
  const out: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const progress = i / segments;
    let y: number;
    if (range === "24H" || range === "1W") {
      y = progress * 0.4 + 0.3;
    } else if (range === "28D" || range === "90D") {
      const ageFactor = Math.min(1, daysSince / 30);
      y = Math.pow(progress, 2) * 0.8 * ageFactor + 0.1;
    } else {
      y = (1 / (1 + Math.exp(-10 * (progress - 0.5)))) * 0.8 + 0.1;
    }
    if (i > 0 && i < segments) y += Math.sin(progress * 10 + seed * 10) * 0.02;
    out.push(Math.max(0, Math.min(1, y)));
  }
  return out;
};

export const shortDate = (d: Date): string =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

export const xLabelsFor = (days: number): string[] => {
  if (days <= 1) return ["24h ago", "18h", "12h", "6h", "Now"];
  const now = Date.now();
  return [0, 1, 2, 3, 4].map((i) =>
    shortDate(new Date(now - days * 86400000 * (1 - i / 4))),
  );
};

export const pctDiff = (a: number, b: number): number | null =>
  b > 0 ? ((a - b) / b) * 100 : null;
