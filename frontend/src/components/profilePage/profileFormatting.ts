import type { ProfileActivity } from "../../services/user";

export const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function profileRating(counts?: number[]) {
  if (!counts) return undefined;
  const total = counts.reduce((sum, count) => sum + count, 0);
  return total ? counts.reduce((sum, count, index) => sum + count * (index + 1), 0) / total : null;
}

export function formatProfileRating(rating?: number | null) {
  return rating == null ? undefined : `${rating.toFixed(1)}/5`;
}

export function isVerifiedUser(contributionCount?: number, rating?: number | null) {
  return contributionCount != null && contributionCount > 5 && rating != null && rating >= 3;
}

export function contributionTotals(data?: ProfileActivity) {
  if (!data?.contributionsComplete) return {};
  const count = data.contributions.length;
  const total = data.contributions.reduce((sum, row) => sum + row.amount, 0);
  return { count, total, average: count ? total / count : null };
}
