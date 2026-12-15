import { getSession } from "./auth";
import type { CartDetails } from "../types/cart";

export type CreateCartInput = {
  title: string;
  storeid: number;
  location: string;
  deadline: string;
  minimumamount: string;
  owneramount: string;
  max_participant_count: number;
  notes: string | null;
  pickup_latitude?: number | null;
  pickup_longitude?: number | null;
};

export type CreatedCart = Omit<CreateCartInput, "owneramount"> & {
  cartid: number;
  owneruserid: number;
  status: "Active" | "Closed" | "Completed" | "Canceled";
  currentamount: string;
  pickup_latitude?: number | null;
  pickup_longitude?: number | null;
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

export async function joinCart(cartId: number, amountcontributed: string) {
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
  return data;
}


export type CartStatus = "Active" | "Closed" | "Completed" | "Canceled";

export type ApiCart = {
  cartid: number;
  storeid: number;
  owneruserid: number;
  status: CartStatus;
  location: string | null;
  notes?: string | null;
  deadline: string;
  minimumamount: string;
  currentamount: string;
  title?: string | null;
  max_participant_count: number;
  curr_participant_count: number;
  pickup_latitude?: number | string | null;
  pickup_longitude?: number | string | null;
}

export async function getActiveCart(signal?: AbortSignal, ownerId?: number): Promise<ApiCart[]> {
  const query = new URLSearchParams({ status: "Active" });
  if (ownerId !== undefined) query.set("owneruserid", String(ownerId));
  const response = await fetch(`/api/cart?${query}`, { signal });

  if(!response.ok){
    throw new Error(`Could not load carts (${response.status}).`);
  }
  return response.json();
}

export function toCard(cart: ApiCart, ownerName = "Cart owner"): CartDetails {
  return {
    id: cart.cartid,
    storeId: cart.storeid,
    notes: cart.notes ?? "",
    owner: ownerName,
    ownerId: cart.owneruserid,
    title: cart.title?.trim() || `Cart #${cart.cartid}`,
    store: `Store ${cart.storeid}`,
    pickupLocation: cart.location ?? "Pickup location pending",
    deadline: cart.deadline,
    pickupLatitude:
      cart.pickup_latitude == null
        ? null
        : Number(cart.pickup_latitude),
    pickupLongitude:
      cart.pickup_longitude == null
        ? null
        : Number(cart.pickup_longitude),
    timeLeft: Math.max(
      0,
      Math.ceil((Date.parse(cart.deadline) - Date.now()) / 60_000),
    ),
    threshold: Number(cart.minimumamount),
    curr: Number(cart.currentamount),
    openSpots: Math.max(
      0,
      cart.max_participant_count - cart.curr_participant_count,
    ),
  };
}
