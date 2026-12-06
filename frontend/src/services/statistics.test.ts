import { afterEach, expect, test, vi } from "vitest";
import { getPersonalStatistics } from "./statistics";

afterEach(() => vi.unstubAllGlobals());

test("returns the backend's personal statistics response shape", async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      user_id: 4,
      total_contributions: 31,
      average_contribution: 10.33,
      average_rating: null,
    }),
  });
  vi.stubGlobal("fetch", fetchMock);

  await expect(getPersonalStatistics("token", 4)).resolves.toEqual({
    user_id: 4,
    total_contributions: 31,
    average_contribution: 10.33,
    average_rating: null,
  });
  expect(fetchMock).toHaveBeenCalledWith("/api/statistics/users/4", {
    headers: { Authorization: "Bearer token" },
    signal: undefined,
  });
});

test.each([
  [],
  null,
  { user_id: 4, total_contributions: "31", average_contribution: 10, average_rating: 4 },
  { user_id: 4, total_contributions: Number.NaN, average_contribution: 10, average_rating: 4 },
  { user_id: 5, total_contributions: 31, average_contribution: 10, average_rating: 4 },
  { user_id: 4, total_contributions: 31, average_contribution: -1, average_rating: 4 },
  { user_id: 4, total_contributions: 31, average_contribution: 10, average_rating: 6 },
])("treats malformed successful statistics responses as unavailable (%j)", async (body) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => body }));
  await expect(getPersonalStatistics("token", 4)).resolves.toBeNull();
});
