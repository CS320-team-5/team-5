export type PersonalStatistics = {
  user_id: number;
  total_contributions: number;
  average_contribution: number | null;
  average_rating: number | null;
};

function isNullableFiniteNumber(value: unknown, minimum = 0, maximum = Number.POSITIVE_INFINITY): value is number | null {
  return value === null || (
    typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum
  );
}

function isPersonalStatistics(value: unknown, expectedUserId: number): value is PersonalStatistics {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return candidate.user_id === expectedUserId
    && typeof candidate.total_contributions === "number"
    && Number.isFinite(candidate.total_contributions)
    && candidate.total_contributions >= 0
    && isNullableFiniteNumber(candidate.average_contribution)
    && isNullableFiniteNumber(candidate.average_rating, 1, 5);
}

export async function getPersonalStatistics(
  accessToken: string,
  userId: number,
  signal?: AbortSignal,
): Promise<PersonalStatistics | null> {
  const response = await fetch(`/api/statistics/users/${userId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof data?.detail === "string" ? data.detail : "Statistics are currently unavailable.");
  }
  // Treat malformed successful responses as unavailable. This keeps an API
  // shape mismatch from breaking the rest of Settings.
  return isPersonalStatistics(data, userId) ? data : null;
}
