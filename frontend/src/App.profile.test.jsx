// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import App from "./App";
import { AuthProvider } from "./auth/AuthContext";
import { getSession } from "./services/auth";
import { isVerifiedUser } from "./components/profilePage/profileFormatting";

vi.mock("./services/auth", () => ({
  getSession: vi.fn(),
  authErrorMessage: vi.fn(),
  signIn: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("./lib/supabase", () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function openPage(path) {
  render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
}

test("a signed-out visitor sees public community activity without private account data", async () => {
  getSession.mockResolvedValue(null);
  const api = vi.fn(path => Promise.resolve(Response.json(
    path === "/api/user/42"
      ? { userid: 42, name: "Avery Tran", location: "Amherst" }
      : path === "/api/reviews/42/ratings" ? [0, 0, 0, 3, 4]
      : path === "/api/reviews/42?page=1" ? { reviews: [], has_next: false }
      : { hosted: 2, ended: 3, completed: 1, joined: 6, contribution_count: 8, average_contribution: 24.21 },
  )));
  vi.stubGlobal("fetch", api);

  openPage("/profile/42");

  expect(await screen.findByRole("heading", { name: "Avery Tran" })).toBeTruthy();
  expect(await screen.findByRole("img", { name: "Verified user" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Community activity" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Reviews" })).toBeTruthy();
  expect((await screen.findByText("2")).closest("div").querySelector("dt").textContent).toContain("Total Carts Hosted");
  expect(screen.getByText("1").closest("div").querySelector("dt").textContent).toContain("Completed Carts");
  expect(await screen.findByText("7 reviews received")).toBeTruthy();
  expect(await screen.findByText("$24.21")).toBeTruthy();
  expect(screen.getByText("6").closest("div").querySelector("dt").textContent).toContain("Total Carts Joined");
  expect(screen.getByText("8").closest("div").querySelector("dt").textContent).toContain("Total Contributions");
  expect(screen.queryByRole("button", { name: "Submit review" })).toBeNull();
  expect(screen.queryByText("Campus center")).toBeNull();
  expect(screen.queryByRole("heading", { name: "Recent contributions" })).toBeNull();
  expect(screen.queryByText("Amherst")).toBeNull();
  expect(api.mock.calls.map(([path]) => path).sort()).toEqual([
    "/api/reviews/42/ratings",
    "/api/reviews/42?page=1",
    "/api/user/42",
    "/api/user/42/activity",
  ]);
});

test.each([
  [5, 5, false],
  [6, 2.99, false],
  [6, 3, true],
])("verification requires more than five contributions and a 3-star rating", (contributionCount, rating, expected) => {
  expect(isVerifiedUser(contributionCount, rating)).toBe(expected);
});

test.each([42, 7])("public profile uses the same activity for signed-in viewers (%s)", async accountUserId => {
  getSession.mockResolvedValue({ access_token: "test-token", user: { id: "account-id" } });
  const fixtures = {
    "/api/user/42": { userid: 42, name: "Avery Tran" },
    "/api/user/me": { userid: accountUserId, name: "Signed in", location: "Private address" },
    "/api/reviews/42/ratings": [0, 0, 0, 3, 4],
    "/api/reviews/42?page=1": { reviews: [], has_next: false },
    "/api/user/42/activity": { hosted: 4, ended: 2, completed: 0, joined: 0, contribution_count: 1, average_contribution: 34.68 },
  };
  const api = vi.fn(async path => Response.json(fixtures[path]));
  vi.stubGlobal("fetch", api);

  openPage("/profile/42");

  expect(await screen.findByRole("heading", { name: "Avery Tran" })).toBeTruthy();
  expect(await screen.findByText("$34.68")).toBeTruthy();
  expect(api.mock.calls.some(([path]) => path === "/api/message/carts" || path.endsWith("/participants"))).toBe(false);
  if (accountUserId === 42) {
    expect(await screen.findByText("7 reviews received")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit review" })).toBeNull();
  } else {
    expect(await screen.findByRole("button", { name: "Submit review" })).toBeTruthy();
  }
  expect(screen.queryByText("Private address")).toBeNull();
});

test("a signed-in visitor can submit multiple reviews and see the refreshed ratings", async () => {
  getSession.mockResolvedValue({ access_token: "test-token", user: { id: "account-id" } });
  const counts = [0, 0, 0, 0, 0];
  const reviews = [];
  const api = vi.fn(async (path, options) => {
    if (path === "/api/user/42") return Response.json({ userid: 42, name: "Avery Tran" });
    if (path === "/api/user/me") return Response.json({ userid: 7, name: "Sam" });
    if (path === "/api/user/42/activity") return Response.json({ joined: 0, contribution_count: 0, average_contribution: null });
    if (path === "/api/reviews/42/ratings") return Response.json(counts);
    if (path === "/api/reviews/42?page=1") return Response.json({ reviews, has_next: true });
    if (path === "/api/reviews/42?page=2") return Response.json({
      reviews: [{ reviewid: 1, author_name: "Jordan", rating: 4, commentbody: "Easy pickup" }],
      has_next: false,
    });
    if (path === "/api/reviews/42") {
      const { rating, commentbody } = JSON.parse(options.body);
      counts[rating - 1] += 1;
      reviews.unshift({ reviewid: reviews.length + 2, author_name: "Sam", rating, commentbody });
      return new Response(null, { status: 204 });
    }
    return Response.json([]);
  });
  vi.stubGlobal("fetch", api);
  const user = userEvent.setup();

  openPage("/profile/42");

  await user.click(await screen.findByRole("radio", { name: "5 stars" }));
  await user.type(screen.getByLabelText("Your review (optional)"), "Great experience");
  await user.click(screen.getByRole("button", { name: "Submit review" }));

  expect(await screen.findByText("Your review was submitted.")).toBeTruthy();
  expect(await screen.findByText("1 review received")).toBeTruthy();
  expect(await screen.findByText("Great experience")).toBeTruthy();
  const [, request] = api.mock.calls.find(([path]) => path === "/api/reviews/42");
  expect(request.method).toBe("POST");
  expect(new Headers(request.headers).get("Authorization")).toBe("Bearer test-token");
  expect(JSON.parse(request.body)).toEqual({ rating: 5, commentbody: "Great experience" });
  expect(api.mock.calls.filter(([path]) => path === "/api/reviews/42/ratings")).toHaveLength(2);
  expect(screen.getByLabelText("Your review (optional)").value).toBe("");

  await user.click(screen.getByRole("radio", { name: "3 stars" }));
  await user.click(screen.getByRole("button", { name: "Submit review" }));

  expect(await screen.findByText("2 reviews received")).toBeTruthy();
  expect(screen.getByText("4.0/5", { selector: "dd" })).toBeTruthy();
  expect(api.mock.calls.filter(([path]) => path === "/api/reviews/42")).toHaveLength(2);
  await user.click(await screen.findByRole("button", { name: "Next page" }));
  expect(await screen.findByText("Easy pickup")).toBeTruthy();
  expect(screen.getByRole("img", { name: "4 out of 5 stars" })).toBeTruthy();
  expect(screen.queryByText("Great experience")).toBeNull();
});

test("settings loads and updates only the signed-in account", async () => {
  getSession.mockResolvedValue({
    access_token: "test-token",
    user: { id: "account-id", email: "sam@example.test", created_at: "2025-01-01" },
  });
  const profile = { userid: 7, name: "Sam", location: null };
  const api = vi.fn(async (path, options) => {
    if (path === "/api/user/me") return Response.json({
      ...profile,
      ...(options.method === "PATCH" ? JSON.parse(options.body) : {}),
    });
    return Response.json([]);
  });
  vi.stubGlobal("fetch", api);
  const user = userEvent.setup();

  openPage("/settings");

  const name = await screen.findByLabelText("Full name");
  expect(name.value).toBe("Sam");
  expect(screen.getByLabelText("Email address").value).toBe("sam@example.test");
  expect(document.querySelector(".settings-page .profile-avatar")).toBeNull();
  expect(screen.queryByRole("heading", { name: "Cart Alerts" })).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("heading", { name: "Personal information" })).toBeTruthy();
  await user.clear(name);
  await user.type(name, "Sam Lee");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("Profile changes saved.")).toBeTruthy();

  const writes = api.mock.calls.filter(([, options]) => options.method === "PATCH");
  expect(writes.map(([path, options]) => [path, JSON.parse(options.body)])).toEqual([
    ["/api/user/me", { name: "Sam Lee", location: null }],
  ]);
  expect(writes.every(([, options]) => new Headers(options.headers).get("Authorization") === "Bearer test-token")).toBe(true);
});


test("browse carts uses the owner's public name in the profile link", async () => {
  getSession.mockResolvedValue(null);
  const cart = {
    cartid: 19,
    owneruserid: 42,
    storeid: 3,
    deadline: "2099-01-01T12:00:00Z",
    minimumamount: "20.00",
    currentamount: "5.00",
    max_participant_count: 3,
    curr_participant_count: 1,
  };
  const api = vi.fn(async path => {
    if (path === "/api/user/42") {
      return Response.json({
        userid: 42,
        name: "Avery Tran",
      });
    }
    if (path === "/api/store/tags") {
      return Response.json([
        {
          storeid: 3,
          enterprisename: "Target",
          active_cart_count: 2,
        },
      ]);
    }
    return Response.json([cart, { ...cart, cartid: 20 }]);
  });
  vi.stubGlobal("fetch", api);

  openPage("/dashboard");

  const links = await screen.findAllByRole("link", { name: "Avery Tran" });
  expect(links.map(link => link.getAttribute("href"))).toEqual(["/profile/42", "/profile/42"]);
  expect(api.mock.calls.filter(([path]) => path === "/api/user/42")).toHaveLength(1);
});

test("the private profile shows signed-in activity and changes the chart period", async () => {
  getSession.mockResolvedValue({ access_token: "test-token", user: { id: "account-id" } });
  const cart = { cartid: 12, storeid: 3, owneruserid: 7, status: "Active", deadline: "2099-12-17T12:00:00Z" };
  const fixtures = {
    "/api/user/me": { userid: 7, name: "RobertB", location: "Springfield" },
    "/api/message/carts": [cart],
    "/api/user/me/activity": [
      { cartid: 12, storeid: 3, owneruserid: 7, status: "Active", deadline: cart.deadline, participant_status: "Active", amountcontributed: "1.00", paymentconfirmed: true, joindate: "2026-12-03" },
      { cartid: 13, storeid: 3, owneruserid: 42, status: "Completed", deadline: "2099-12-18T12:00:00Z", participant_status: "Inactive", amountcontributed: "42.50", paymentconfirmed: true, joindate: "2026-12-03" },
    ],
    "/api/store": [{ storeid: 3, enterprisename: "Market" }],
    "/api/user/me/reputation": [0, 0, 0, 1, 4],
  };
  const api = vi.fn(async path => Response.json(fixtures[path]));
  vi.stubGlobal("fetch", api);
  const user = userEvent.setup();

  openPage("/profile");

  expect(await screen.findByRole("heading", { name: "RobertB" })).toBeTruthy();
  expect(screen.queryByRole("img", { name: "Verified user" })).toBeNull();
  expect((await screen.findByRole("link", { name: "View Cart #12" })).getAttribute("href")).toBe("/messages/12");
  expect(screen.getByRole("row", { name: /Market #13 \$42\.50/ })).toBeTruthy();
  expect(screen.getByText("5 reviews received")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Weekly" }));
  expect(screen.getByRole("button", { name: "Weekly" }).getAttribute("aria-pressed")).toBe("true");
  expect(api.mock.calls.filter(([path]) => path !== "/api/store").every(([, options]) =>
    new Headers(options.headers).get("Authorization") === "Bearer test-token")).toBe(true);
});

test("the private profile shows the verified badge after six qualifying contributions", async () => {
  getSession.mockResolvedValue({ access_token: "test-token", user: { id: "account-id" } });
  const carts = Array.from({ length: 6 }, (_, index) => ({
    cartid: index + 1,
    storeid: 3,
    owneruserid: 42,
    status: "Completed",
    deadline: "2099-12-17T12:00:00Z",
    participant_status: "Inactive",
    amountcontributed: "10.00",
    paymentconfirmed: true,
    joindate: "2026-12-03",
  }));
  const fixtures = {
    "/api/user/me": { userid: 7, name: "RobertB", location: "Springfield" },
    "/api/message/carts": carts,
    "/api/user/me/activity": carts,
    "/api/store": [{ storeid: 3, enterprisename: "Market" }],
    "/api/user/me/reputation": [0, 0, 1, 0, 0],
  };
  const api = vi.fn(async path => Response.json(fixtures[path]));
  vi.stubGlobal("fetch", api);

  openPage("/profile");

  expect(await screen.findByText("RobertB", { selector: "h1" })).toBeTruthy();
  expect(await screen.findByRole("img", { name: "Verified user" })).toBeTruthy();
});

test("the private profile counts future-deadline completed carts and ignores unconfirmed spending", async () => {
  getSession.mockResolvedValue({ access_token: "test-token", user: { id: "account-id" } });
  const fixtures = {
    "/api/user/me": { userid: 2, name: "Vince Test", location: null },
    "/api/message/carts": [],
    "/api/user/me/activity": [{
      cartid: 81, storeid: 3, owneruserid: 2, status: "Completed",
      deadline: "2099-12-17T12:00:00Z", participant_status: "Inactive",
      amountcontributed: "1.00", paymentconfirmed: false, joindate: "2026-12-03",
    }],
    "/api/store": [{ storeid: 3, enterprisename: "Market" }],
    "/api/user/me/reputation": [],
  };
  vi.stubGlobal("fetch", vi.fn(async path => Response.json(fixtures[path])));

  openPage("/profile");

  expect(await screen.findByText("Vince Test", { selector: "h1" })).toBeTruthy();
  const stat = (label) => screen.getByText(label).parentElement.querySelector("dd").textContent;
  expect(stat("Total Spending")).toBe("$0.00");
  expect(stat("Total Contributions")).toBe("0");
  expect(stat("Total Carts Joined")).toBe("0");
  expect(stat("Total Carts Hosted")).toBe("1");
  expect(stat("Open Carts Hosted")).toBe("0");
  expect(stat("Completed Carts")).toBe("1");
});

test("the private profile stops loading and shows an activity error when history cannot load", async () => {
  getSession.mockResolvedValue({ access_token: "test-token", user: { id: "account-id" } });
  const fixtures = {
    "/api/user/me": { userid: 7, name: "RobertB", location: null },
    "/api/user/me/activity": { detail: "Could not load cart history." },
  };
  vi.stubGlobal("fetch", vi.fn(async path => {
    if (path === "/api/user/me/activity") {
      return Response.json(fixtures[path], { status: 503 });
    }
    return Response.json(fixtures[path] ?? []);
  }));

  openPage("/profile");

  expect(await screen.findByRole("heading", { name: "RobertB" })).toBeTruthy();
  expect((await screen.findByRole("alert")).textContent).toContain("Could not load cart history.");
  expect(screen.queryByText("Loading your activity…")).toBeNull();
});

test("the private profile asks guests to log in before fetching activity", async () => {
  getSession.mockResolvedValue(null);
  const api = vi.fn();
  vi.stubGlobal("fetch", api);

  openPage("/profile");

  expect(await screen.findByRole("heading", { name: /log in|sign in|welcome back/i })).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
});
