import { getSession } from "./auth";
import type { CartDetails } from "../types/cart";

export type CreateCartInput = {
  storeid: number;
  location: string;
  deadline: string;
  minimumamount: string;
  owneramount: string;
  notes: string | null;
  pickup_latitude?: string | null;
  pickup_longitude?: string | null;
};

export type CartParticipant = {
  cartid: number;
  userid: number;
  status: 'Active' | 'Inactive';
  amountcontributed: string | number;
  joindate: string;
  joined_at: string | null;
  paymentconfirmed?: boolean | null;
};

export type CreatedCart = Omit<CreateCartInput, "owneramount"> & {
  cartid: number;
  owneruserid: number;
  status: "Active" | "Closed" | "Completed" | "Canceled";
  currentamount: string;
  pickup_latitude?: string | null;
  pickup_longitude?: string | null;
};

export async function createCart(
  values: CreateCartInput
): Promise<CreatedCart> {
  const session = await getSession();
  if (!session?.access_token) {
    throw new Error("Please log in before creating a cart.");
  }
  const response = await fetch("/api/cart", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(values),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail.map((error) => error.msg).join("; ")
          : "Could not create the cart.";
    throw new Error(message);
  }
  return data;
}

export async function joinCart(cartId: number, amountcontributed: string): Promise<CartParticipant> {
  const session = await getSession();
  if (!session?.access_token) {
    throw new Error("Please log in before joining a cart.");
  }

  const response = await fetch(`/api/cart/${cartId}/participants`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ amountcontributed }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail.map((error) => error.msg).join("; ")
          : "Could not join the cart.";
    throw new Error(message);
  }
  return data as CartParticipant;
}


export type ApiCart = {
  cartid: number;
  storeid: number;
  owneruserid: number;
  location: string | null;
  deadline: string;
  minimumamount: string;
  currentamount: string;
  status?: "Active" | "Closed" | "Completed" | "Canceled";
}

export type MyCart = {
  cart: ApiCart;
  relationship: 'owner' | 'participant';
  my_participation: CartParticipant | null;
};

export async function getMyCarts(signal?: AbortSignal): Promise<MyCart[]> {
  const session = await getSession();
  if (!session?.access_token) return [];
  const response = await fetch('/api/cart/mine', {
    signal,
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (!response.ok) throw new Error(`Could not load your cart memberships (${response.status}).`);
  return response.json();
}

export async function getActiveCart(signal?: AbortSignal): Promise<ApiCart[]> {
  const response = await fetch("/api/cart?status=Active", { signal });

  if(!response.ok){
    throw new Error(`Could not load carts (${response.status}).`);
  }
  return response.json();
}

export function toCard(
  cart: ApiCart,
  options: { ownerName?: string; storeName?: string } = {},
): CartDetails{
  return {
  id: cart.cartid,
  owner: options.ownerName ?? `User ${cart.owneruserid}`,
  ownerId: cart.owneruserid,
  storeId: cart.storeid,
  store: options.storeName ?? `Store ${cart.storeid}`,
  pickupLocation: cart.location ?? "Pickup location pending",
  timeLeft: Math.max(
    0,
    Math.ceil((Date.parse(cart.deadline) - Date.now()) / 60_000),
  ),
  threshold: parseFloat(cart.minimumamount),
  curr: Number(cart.currentamount),
  openSpots: 0,
 };
}

export async function getPublicUserName(userId: number, signal?: AbortSignal): Promise<string | null> {
  const response = await fetch(`/api/user/${userId}`, { signal });
  if (!response.ok) return null;
  const profile = await response.json();
  return typeof profile?.name === 'string' ? profile.name : null;
}
