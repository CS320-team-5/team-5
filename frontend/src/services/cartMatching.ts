import { getSession } from './auth';

export type CartMatch = {
  cartid: number;
  storeid: number;
  store_name?: string;
  location: string | null;
  deadline: string;
  minimumamount: string | number;
  currentamount: string | number;
  owner_name?: string;
  participant_count?: number;
  membership?: 'owner' | 'active' | 'inactive' | null;
  match_reasons: string[];
};

export async function getCartMatches(input: {
  store_id: number;
  pickup_latitude?: number | null;
  pickup_longitude?: number | null;
  deadline: string;
}, signal?: AbortSignal): Promise<CartMatch[]> {
  const session = await getSession();
  if (!session?.access_token) throw new Error('Please log in before checking for matching carts.');
  const params = new URLSearchParams({ store_id: String(input.store_id), deadline: input.deadline });
  if (input.pickup_latitude != null && input.pickup_longitude != null) {
    params.set('pickup_latitude', String(input.pickup_latitude));
    params.set('pickup_longitude', String(input.pickup_longitude));
  }
  const response = await fetch(`/api/cart/matches?${params}`, {
    signal,
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    throw new Error(typeof detail === 'string' ? detail : 'Could not check for matching carts.');
  }
  return Array.isArray(data?.items) ? data.items : [];
}
