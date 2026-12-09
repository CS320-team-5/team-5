export type UserProfile = {
  userid: number;
  name: string | null;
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

export type PublicUser = {
  userid: number;
  name: string | null;
};

export async function getPublicUser(
  userId: number,
  signal?: AbortSignal,
): Promise<PublicUser> {
  const response = await fetch(`/api/user/${userId}`, { signal });
  if (!response.ok) {
    throw new Error(`Could not load public profile (${response.status}).`);
  }
  return response.json();
}