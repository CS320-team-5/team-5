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

export class StoreRequestError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'StoreRequestError';
  }
}

export async function getStores(signal?: AbortSignal): Promise<Store[]> {
  const response = await fetch('/api/store', { signal });
  if (!response.ok) throw new Error(`Could not load stores (${response.status}).`);
  return response.json();
}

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
    throw new StoreRequestError(message, response.status);
  }
  return data;
}
