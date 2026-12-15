import { getSession } from "./auth";
import type { ApiCart } from "./cart";

export type PublicUser = {
  userid: number;
  name: string | null;
};

export type UserSettings = {
  courier_arrival_sms: boolean;
  nearby_cart_alerts: boolean;
  member_direct_chat_alerts: boolean;
};

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, options);
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new Error(typeof data?.detail === "string" ? data.detail : "Could not complete the request.");
  }
  return data;
}

export function getPublicUser(id: number, signal: AbortSignal) {
  return request<PublicUser>(`/api/user/${id}`, { signal });
}

export async function getPublicUserActivity(id: number, signal: AbortSignal) {
  const activity = await request<{
    joined: number;
    contribution_count: number;
    average_contribution: number | null;
    hosted: number | null;
    ended: number | null;
    completed?: number | null;
  }>(`/api/user/${id}/activity`, { signal });
  return {
    hosted: activity.hosted ?? undefined,
    completed: activity.completed ?? undefined,
    joined: activity.joined,
    contributionCount: activity.contribution_count,
    averageContribution: activity.average_contribution,
  };
}

export function getProfileRatingCounts(id: number, signal: AbortSignal) {
  return request<number[]>(`/api/reviews/${id}/ratings`, { signal });
}

export function getCommunityReviews(id: number, page: number, signal: AbortSignal) {
  return request<{
    reviews: { reviewid: number; author_name: string; rating: number; commentbody: string | null }[];
    has_next: boolean;
  }>(`/api/reviews/${id}?page=${page}`, { signal });
}

export async function getAccountApi() {
  const session = await getSession();
  if (!session) return null;

  const user = session.user;

  async function accountRequest<T>(path: string, options: RequestInit = {}) {
    const currentSession = await getSession();
    if (!currentSession || currentSession.user.id !== user.id) {
      throw new Error("Your session changed. Reopen Settings.");
    }
    const headers = new Headers(options.headers);
    headers.set("Authorization", `Bearer ${currentSession.access_token}`);
    if (options.body) headers.set("Content-Type", "application/json");
    return request<T>(path, { ...options, headers });
  }

  return {
    user,
    submitProfileReview: (targetUserId: number, rating: number, comment: string) =>
      accountRequest<void>(`/api/reviews/${targetUserId}`, {
        method: "POST",
        body: JSON.stringify({ rating, commentbody: comment.trim() || null }),
      }),
    profile: (signal: AbortSignal) => accountRequest<UserProfile>("/api/user/me", { signal }),
    async profileActivity(userId: number, signal: AbortSignal): Promise<ProfileActivity> {
      const [activityResult, cartResult, storeResult, reputationResult] = await Promise.allSettled([
        accountRequest<AccountActivityRow[]>("/api/user/me/activity", { signal }),
        accountRequest<AccountCart[]>("/api/message/carts", { signal }),
        request<{ storeid: number; enterprisename: string }[]>("/api/store", { signal }),
        accountRequest<number[]>("/api/user/me/reputation", { signal }),
      ]);
      if (activityResult.status === "rejected") throw activityResult.reason;
      const activityByCart = new Map<number, AccountActivityRow>();
      for (const row of activityResult.value) {
        const existing = activityByCart.get(row.cartid);
        if (!existing || row.participant_status != null || existing.participant_status == null) {
          activityByCart.set(row.cartid, row);
        }
      }
      const rows = [...activityByCart.values()];
      const carts = cartResult.status === "fulfilled" ? cartResult.value : undefined;
      const stores = new Map(storeResult.status === "fulfilled"
        ? storeResult.value.map(store => [store.storeid, store.enterprisename])
        : []);
      const now = Date.now();
      const isOpen = (cart: Pick<AccountActivityRow, "status" | "deadline">) =>
        cart.status === "Active" && Date.parse(cart.deadline) > now;
      const hosted = rows.filter(cart => cart.owneruserid === userId);
      const details: ProfileActivity["details"] = new Map();
      const contributions: Contribution[] = [];
      for (const row of rows) {
        const amount = Number(row.amountcontributed);
        const qualifies = row.status === "Completed" && row.paymentconfirmed === true && amount > 0 && Number.isFinite(amount);
        const contribution = qualifies ? {
          cartId: row.cartid,
          store: stores.get(row.storeid) ?? `Store ${row.storeid}`,
          amount,
          date: row.joindate ?? "",
          open: false,
          ended: true,
        } : undefined;
        if (contribution) contributions.push(contribution);
        details.set(row.cartid, {
          participants: carts?.find(cart => cart.cartid === row.cartid)?.curr_participant_count,
          contribution,
        });
      }

      // Discard data if the signed-in account changed while the requests were in flight.
      const currentSession = await getSession();
      if (currentSession?.user.id !== user.id) throw new Error("Your session changed. Reopen your profile.");

      return {
        reviewCounts: reputationResult.status === "fulfilled" ? reputationResult.value : undefined,
        openCarts: carts?.filter(cart => isOpen(cart)),
        hosted: hosted.length,
        openHosted: hosted.filter(isOpen).length,
        joined: rows.filter(row => row.owneruserid !== userId && row.participant_status != null).length,
        completed: rows.filter(row => row.status === "Completed").length,
        stores,
        details,
        contributions,
        contributionsComplete: true,
      };
    },
    settings: (signal: AbortSignal) => accountRequest<UserSettings>("/api/user/me/settings", { signal }),
    history: (signal: AbortSignal) => accountRequest<ApiCart[]>("/api/cart/history", { signal }),
    updateProfile: (changes: Partial<Pick<UserProfile, "name" | "location">>) =>
      accountRequest<UserProfile>("/api/user/me", { method: "PATCH", body: JSON.stringify(changes) }),
    updateSettings: (changes: Partial<UserSettings>) =>
      accountRequest<UserSettings>("/api/user/me/settings", { method: "PATCH", body: JSON.stringify(changes) }),
    deleteAccount: () => accountRequest<void>("/api/user/me", { method: "DELETE" }),
  };
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export type UserProfile = PublicUser & {
  location: string | null;
};

async function userRequest(
  accessToken: string,
  path: string,
  options: RequestInit = {},
  signal?: AbortSignal,
) {
  const response = await fetch(path, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    const message = typeof detail === "string"
      ? detail
      : Array.isArray(detail)
        ? detail.map((item) => item.msg).join("; ")
        : "Could not update your account profile.";
    throw new Error(message);
  }
  return data;
}

export async function getCurrentUser(
  accessToken: string,
  signal?: AbortSignal
): Promise<UserProfile> {
  return userRequest(accessToken, "/api/user/me", {}, signal);
}

export async function updateCurrentUser(
  accessToken: string,
  changes: Pick<UserProfile, "name" | "location">,
): Promise<UserProfile> {
  return userRequest(accessToken, "/api/user/me", {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

export async function deleteCurrentUser(accessToken: string): Promise<void> {
  await userRequest(accessToken, "/api/user/me", { method: "DELETE" });
}

export type Contribution = {
  cartId: number;
  store: string;
  amount: number;
  date: string;
  open: boolean;
  ended: boolean;
};

type AccountCart = ApiCart;
type AccountActivityRow = {
  cartid: number;
  status: ApiCart["status"];
  deadline: string;
  owneruserid: number;
  storeid: number;
  participant_status: "Active" | "Inactive" | null;
  amountcontributed: string | number | null;
  paymentconfirmed: boolean | null;
  joindate: string | null;
};

export type ProfileActivity = {
  reviewCounts?: number[];
  openCarts?: AccountCart[];
  hosted?: number;
  openHosted?: number;
  joined?: number;
  completed?: number;
  stores: Map<number, string>;
  details: Map<number, { participants?: number; contribution?: Contribution }>;
  contributions: Contribution[];
  contributionsComplete: boolean;
};
