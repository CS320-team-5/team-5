import { getSession } from "./auth";

export type StoreInput = {
  enterprisename: string;
  storetype: "restaurant" | "groceries" | "electronics" | "etc";
  address: string | null;
  minimumorderamount: string;
  latitude?: string | null;
  longitude?: string | null;
};

export type Store = StoreInput & {
  storeid: number;
};

export async function createStore(values: StoreInput): Promise<Store> {
  const session = await getSession();
  if (!session?.access_token) {
    throw new Error("Please log in before adding a store.");
  }
  const response = await fetch("/api/store", {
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
    const message = typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail.map((error) => error.msg).join("; ")
          : "Could not add the store.";
    throw new Error(message);
  }
  return data;
}

export type StoreTag = {
  storeid: number;
  enterprisename: string;
  active_cart_count: number;
};

export async function getStoreTags(
  signal?: AbortSignal,
): Promise<StoreTag[]> {
  const response = await fetch("/api/store/tags", { signal });
  if (!response.ok) {
    throw new Error("Could not load store tags.");
  }
  return response.json();
}

export async function createStoreTag(name: string): Promise<StoreTag> {
  const session = await getSession();
  if (!session?.access_token) {
    throw new Error("Please log in before adding a store tag.");
  }
  const response = await fetch("/api/store/tags", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ enterprisename: name }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail.map((error: { msg: string }) => error.msg).join("; ")
          : "Could not add the store tag.";
    throw new Error(message);
  }
  return data;
}