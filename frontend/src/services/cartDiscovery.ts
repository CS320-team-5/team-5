import { getSession } from './auth';

export type CartDiscoveryQuery = {
  q?: string;
  store_type?: string;
  minimum_reached?: boolean;
  min_owner_rating?: number;
  latitude?: number;
  longitude?: number;
  radius_km?: number;
  sort?: 'deadline' | 'newest' | 'remaining' | 'distance';
};

/** The backend may return partially populated legacy rows; consumers normalize defensively. */
export type CartDiscoveryRecord = {
  cartid?: unknown;
  storeid?: unknown;
  store_name?: unknown;
  store_address?: unknown;
  store_type?: unknown;
  owneruserid?: unknown;
  owner_name?: unknown;
  owner_average_rating?: unknown;
  owner_review_count?: unknown;
  participant_count?: unknown;
  minimumamount?: unknown;
  currentamount?: unknown;
  remaining_amount?: unknown;
  deadline?: unknown;
  status?: unknown;
  pickup_location?: unknown;
  notes?: unknown;
  created_at?: unknown;
  distance_km?: unknown;
  membership?: unknown;
};

export async function discoverCarts(
  query: CartDiscoveryQuery = {},
  signal?: AbortSignal,
): Promise<CartDiscoveryRecord[]> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }

  const session = await getSession();
  const headers: HeadersInit = {};
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  const suffix = params.size ? `?${params.toString()}` : '';
  const response = await fetch(`/api/cart/discover${suffix}`, { signal, headers });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data && typeof data === 'object' && 'detail' in data
      ? (data as { detail?: unknown }).detail
      : null;
    throw new Error(typeof detail === 'string' ? detail : `Could not load carts (${response.status}).`);
  }
  if (Array.isArray(data)) return data as CartDiscoveryRecord[];
  if (data && typeof data === 'object' && 'items' in data && Array.isArray((data as { items?: unknown }).items)) {
    return (data as { items: CartDiscoveryRecord[] }).items;
  }
  return [];
}
