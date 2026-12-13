import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as callback } from "@/app/api/auth/callback/route";
import { GET as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET, POST } from "@/app/api/backend/[...path]/route";
import {
  adminSessionBinding,
  readSession,
  seal,
  SESSION_COOKIE,
  startSession,
  type AdminSession,
  writeOAuthFlow,
  writeSession,
} from "@/lib/session";

type Jar = Map<string, string>;
const currentRequest = new AsyncLocalStorage<ReturnType<typeof cookieRequest>>();

vi.mock("next/headers", () => ({ cookies: async () => currentRequest.getStore() }));

function cookieRequest(browser: Jar) {
  const values = new Map(browser);
  const writes = new Map<string, string | null>();
  return {
    get(name: string) {
      const value = values.get(name);
      return value === undefined ? undefined : { name, value };
    },
    getAll() {
      return [...values].map(([name, value]) => ({ name, value }));
    },
    set(name: string, value: string) {
      values.set(name, value);
      writes.set(name, value);
    },
    delete(name: string) {
      values.delete(name);
      writes.set(name, null);
    },
    apply() {
      for (const [name, value] of writes) {
        if (value === null) browser.delete(name);
        else browser.set(name, value);
      }
    },
  };
}

async function request<T>(browser: Jar, handle: () => Promise<T>) {
  const cookies = cookieRequest(browser);
  const response = await currentRequest.run(cookies, handle);
  cookies.apply();
  return response;
}

function session(name: string, expired = false): AdminSession {
  return {
    user: {
      id: name,
      name,
      email: null,
      email_verified: false,
      login_phone_number: null,
      locale: "en",
      roles: ["website_admin"],
    },
    accessToken: `fixture-access-${name}`,
    refreshToken: `fixture-refresh-${name}`,
    expiresAt: Date.now() + (expired ? 0 : 60_000),
  };
}

async function signIn(browser: Jar, name: string, expired = false) {
  await request(browser, () => startSession(session(name, expired)));
  return request(browser, async () => adminSessionBinding((await readSession())!));
}

const base = "https://admin.example.test";
const context = { params: Promise.resolve({ path: ["admin", "users"] }) };
const page = (binding: string, signal?: AbortSignal) =>
  new NextRequest(`${base}/api/backend/admin/users`, {
    headers: { "x-nfv-admin-session": binding },
    signal,
  });

beforeEach(() => {
  vi.stubEnv("ADMIN_SESSION_SECRET", "test-only-admin-session-secret-value");
  vi.stubEnv("ADMIN_ORIGIN", base);
  vi.stubEnv("AUTH_ORIGIN", "https://auth.example.test");
  vi.stubEnv("ADMIN_OAUTH_CLIENT_ID", "test-client");
  vi.stubEnv("ADMIN_OAUTH_CLIENT_SECRET", "test-client-secret");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("admin requests scoped to the rendered session", () => {
  it("lets a concurrent read use the coalesced refresh after the other client cancels", async () => {
    const browser: Jar = new Map();
    const binding = await signIn(browser, "A", true);
    const client = new AbortController();
    let finishRefresh!: (response: Response) => void;
    const refresh = new Promise<Response>((resolve) => {
      finishRefresh = resolve;
    });
    const upstream = vi.fn(async (url: string | URL, init: RequestInit) => {
      if (String(url).endsWith("/oauth/token")) return refresh;
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer rotated-access");
      return Response.json({ data: [] });
    });
    vi.stubGlobal("fetch", upstream);

    const obsolete = request(browser, () => GET(page(binding, client.signal), context));
    const current = request(browser, () => GET(page(binding), context));
    await vi.waitFor(() => expect(upstream).toHaveBeenCalledOnce());
    const refreshSignal = upstream.mock.calls[0][1].signal;
    client.abort();
    expect(refreshSignal?.aborted).toBe(false);
    finishRefresh(
      Response.json({
        access_token: "rotated-access",
        refresh_token: "rotated-refresh",
        expires_in: 120,
        token_type: "Bearer",
      }),
    );
    const [canceled, finished] = await Promise.all([obsolete, current]);
    expect(canceled.status).toBe(499);
    expect(finished.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
    expect((await request(browser, readSession))?.accessToken).toBe("rotated-access");
  });

  it("keeps a legacy page binding when its tokens refresh", async () => {
    const browser = new Map([[SESSION_COOKIE, seal(session("Legacy", true))]]);
    const binding = await request(browser, async () => adminSessionBinding((await readSession())!));
    const upstream = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          access_token: "rotated-legacy-fixture",
          refresh_token: "rotated-legacy-refresh",
          expires_in: 120,
          token_type: "Bearer",
        }),
      )
      .mockResolvedValueOnce(Response.json({ data: [] }));
    vi.stubGlobal("fetch", upstream);
    expect((await request(browser, () => GET(page(binding), context))).status).toBe(200);
    await request(browser, async () => {
      const current = (await readSession())!;
      expect(current.accessToken).toBe("rotated-legacy-fixture");
      expect(adminSessionBinding(current)).toBe(binding);
    });
  });

  it("keeps the active session when the OAuth refresh rejects an upstream redirect", async () => {
    const browser: Jar = new Map();
    const binding = await signIn(browser, "A", true);
    const cookiesBefore = new Map(browser);
    const upstream = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", upstream);

    const response = await request(browser, () => GET(page(binding), context));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "upstream_unavailable" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("location")).toBeNull();
    expect(browser).toEqual(cookiesBefore);
    expect(upstream).toHaveBeenCalledExactlyOnceWith(
      "https://auth.example.test/oauth/token",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it.each([400, 401])(
    "retires a revoked refresh credential returning HTTP %s and rejects a late family write",
    async (status) => {
      const browser: Jar = new Map();
      const binding = await signIn(browser, "A", true);
      const original = (await request(browser, readSession))!;
      const upstream = vi
        .fn()
        .mockResolvedValue(Response.json({ error: "invalid_grant" }, { status }));
      vi.stubGlobal("fetch", upstream);

      const response = await request(browser, () => GET(page(binding), context));

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "session_expired" });
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(upstream).toHaveBeenCalledExactlyOnceWith(
        "https://auth.example.test/oauth/token",
        expect.objectContaining({ method: "POST" }),
      );
      expect(await request(browser, readSession)).toBeNull();

      await request(browser, () =>
        writeSession({ ...original, accessToken: "late-access", expiresAt: Date.now() + 60_000 }),
      );
      expect(await request(browser, readSession)).toBeNull();
      const retry = await request(browser, () => GET(page(binding), context));
      expect(retry.status).toBe(401);
      expect(await retry.json()).toEqual({ error: "unauthorized" });
      expect(upstream).toHaveBeenCalledOnce();
    },
  );

  it("rejects an outdated page before sending any admin POST upstream", async () => {
    const browser: Jar = new Map();
    const a = await signIn(browser, "A");
    await signIn(browser, "B");
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const response = await request(browser, () =>
      POST(
        new NextRequest(`${base}/api/backend/admin/users`, {
          method: "POST",
          headers: {
            origin: base,
            "x-nfv-admin-request": "1",
            "x-nfv-admin-session": a,
          },
          body: "{}",
        }),
        context,
      ),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "session_changed" });
    expect(upstream).not.toHaveBeenCalled();
    expect((await request(browser, readSession))?.user.name).toBe("B");
  });

  it.each([
    [
      "a successful refresh response",
      true,
      () =>
        Response.json({
          access_token: "rotated-fixture-token",
          refresh_token: "rotated-fixture-refresh",
          expires_in: 120,
          token_type: "Bearer",
        }),
      200,
    ],
    ["an upstream 401", false, () => Response.json({}, { status: 401 }), 401],
    [
      "an invalid refresh credential",
      true,
      () => Response.json({ error: "invalid_grant" }, { status: 400 }),
      401,
    ],
  ] as const)("keeps the replacement session after %s", async (_, expired, result, status) => {
    const browser: Jar = new Map();
    const a = await signIn(browser, "A", expired);
    let resolveResponse!: (response: Response) => void;
    let requestStarted!: () => void;
    const waiting = new Promise<Response>((resolve) => {
      resolveResponse = resolve;
    });
    const started = new Promise<void>((resolve) => {
      requestStarted = resolve;
    });
    const upstream = vi
      .fn()
      .mockImplementationOnce(() => {
        requestStarted();
        return waiting;
      })
      .mockResolvedValue(Response.json({ data: [] }));
    vi.stubGlobal("fetch", upstream);

    const oldRequest = request(browser, () => GET(page(a), context));
    await started;
    const b = await signIn(browser, "B");
    resolveResponse(result());
    expect((await oldRequest).status).toBe(status);
    await request(browser, async () => {
      const current = (await readSession())!;
      expect(adminSessionBinding(current)).toBe(b);
      expect(current.accessToken).toBe("fixture-access-B");
    });
  });

  it("keeps the active session and another pending flow when an old callback fails", async () => {
    const browser: Jar = new Map();
    const oldState = "a".repeat(43);
    const nextState = "b".repeat(43);
    await request(browser, () =>
      writeOAuthFlow({ returnTo: "/store-orders", verifier: "fixture", state: oldState }),
    );
    const b = await signIn(browser, "B");
    await request(browser, () =>
      writeOAuthFlow({ returnTo: "/store-orders", verifier: "fixture", state: nextState }),
    );
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const cookiesBefore = new Map(browser);
    const response = await request(browser, () =>
      callback(new NextRequest(`${base}/api/auth/callback?state=${oldState}&error=access_denied`)),
    );
    expect(response.headers.get("location")).toBe(
      `${base}/login?error=oauth&returnTo=%2Fstore-orders`,
    );
    expect(upstream).not.toHaveBeenCalled();
    const current = await request(browser, readSession);
    expect(current && adminSessionBinding(current)).toBe(b);
    expect(browser.get(`nfv_admin_oauth_flow_${nextState}`)).toBe(
      cookiesBefore.get(`nfv_admin_oauth_flow_${nextState}`),
    );
    expect(browser.has(`nfv_admin_oauth_flow_${nextState}`)).toBe(true);
  });

  it.each([
    ["/dashboard", ""],
    ["/dashboard", "?returnTo=%2F%2Fevil.example"],
    ["/store-orders?status=shipping", "?returnTo=%2Fstore-orders%3Fstatus%3Dshipping"],
    ["/users", "?returnTo=%2Fusers"],
  ])("redirects through Core authorization and returns to %s", async (returnTo, query) => {
    const browser: Jar = new Map();
    const user = session("A").user;
    const upstream = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          access_token: "issued-access",
          refresh_token: "issued-refresh",
          expires_in: 120,
          token_type: "Bearer",
        }),
      )
      .mockResolvedValueOnce(Response.json({ data: user }));
    vi.stubGlobal("fetch", upstream);

    const authorize = await request(browser, () =>
      login(new NextRequest(`${base}/api/auth/login${query}`)),
    );
    expect(authorize.status).toBe(307);
    const destination = new URL(authorize.headers.get("location")!);
    const state = destination.searchParams.get("state");
    expect(destination.origin + destination.pathname).toBe(
      "https://auth.example.test/oauth/authorize",
    );
    expect(destination.searchParams.get("response_type")).toBe("code");
    expect(destination.searchParams.get("redirect_uri")).toBe(`${base}/api/auth/callback`);
    expect(destination.searchParams.get("code_challenge_method")).toBe("S256");
    expect(state).toBeTruthy();
    expect(upstream).not.toHaveBeenCalled();

    const signedIn = await request(browser, () =>
      callback(new NextRequest(`${base}/api/auth/callback?state=${state}&code=code`)),
    );
    const tokenForm = upstream.mock.calls[0][1].body as URLSearchParams;
    expect(destination.searchParams.get("code_challenge")).toBe(
      createHash("sha256").update(tokenForm.get("code_verifier")!).digest("base64url"),
    );
    expect(signedIn.status).toBe(307);
    expect(signedIn.headers.get("location")).toBe(`${base}${returnTo}`);
    expect((await request(browser, readSession))?.accessToken).toBe("issued-access");
  });

  it("requires the login that rendered the sign-out form", async () => {
    const browser: Jar = new Map();
    const a = await signIn(browser, "A");
    const b = await signIn(browser, "B");
    const signOut = (binding: string) =>
      request(browser, () =>
        logout(
          new NextRequest(`${base}/api/auth/logout`, {
            method: "POST",
            headers: { origin: base, "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ sessionBinding: binding }).toString(),
          }),
        ),
      );
    expect((await signOut(a)).status).toBe(409);
    expect((await request(browser, readSession))?.user.name).toBe("B");
    expect((await signOut(b)).status).toBe(303);
    expect(await request(browser, readSession)).toBeNull();
  });
});

const filtered = "/store-orders?status=shipping&search=An+Nguy%E1%BB%85n%2F%25&page=2";
const tokenResponse = () =>
  Response.json({ access_token: "fixture", expires_in: 120, token_type: "Bearer" });
async function begin(browser: Jar, returnTo: string) {
  const response = await request(browser, () =>
    login(new NextRequest(base + "/api/auth/login?" + new URLSearchParams({ returnTo }))),
  );
  return new URL(response.headers.get("location")!).searchParams.get("state")!;
}
async function complete(browser: Jar, state: string, query: string) {
  const response = await request(browser, () =>
    callback(
      new NextRequest(base + "/api/auth/callback?state=" + state + "&returnTo=/users&" + query),
    ),
  );
  return new URL(response.headers.get("location")!);
}
it.each(["error", "missing", "exchange", "forbidden"])(
  "retries OAuth after %s with only the verified destination",
  async (mode) => {
    const browser: Jar = new Map();
    const state = await begin(browser, filtered);
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    if (mode === "exchange") upstream.mockResolvedValueOnce(new Response(null, { status: 400 }));
    if (mode === "forbidden")
      upstream
        .mockResolvedValueOnce(tokenResponse())
        .mockResolvedValueOnce(new Response(null, { status: 403 }));
    const failed = await complete(
      browser,
      state,
      mode === "error" ? "error=access_denied" : mode === "missing" ? "" : "code=fixture",
    );
    expect(failed.origin + failed.pathname).toBe(base + "/login");
    expect(failed.searchParams.get("error")).toBe(mode === "forbidden" ? "forbidden" : "oauth");
    expect(failed.searchParams.get("returnTo")).toBe(filtered);
    expect((await complete(browser, state, "code=replayed")).href).toBe(
      base + "/login?error=oauth",
    );
    const retry = await begin(browser, failed.searchParams.get("returnTo")!);
    expect(retry).not.toBe(state);
    upstream
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(Response.json({ data: session("A").user }));
    expect((await complete(browser, retry, "code=new")).href).toBe(base + filtered);
  },
);
it("drops destinations from missing, mismatched and expired OAuth flows", async () => {
  const browser: Jar = new Map();
  const upstream = vi.fn();
  vi.stubGlobal("fetch", upstream);
  const state = await begin(browser, filtered);
  for (const invalid of ["", "x".repeat(43)])
    expect((await complete(browser, invalid, "code=test")).href).toBe(base + "/login?error=oauth");
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.now() + 601000);
    expect((await complete(browser, state, "code=test")).href).toBe(base + "/login?error=oauth");
    expect(upstream).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
it.each([
  ["/users", "/users"],
  ["/api/auth/logout", "/dashboard"],
  ["/login", "/dashboard"],
  ["/users/..//example.org", "/dashboard"],
  ["//example.org", "/dashboard"],
  [filtered, filtered],
])("checks signed-in login redirect %s", async (returnTo, target) => {
  const browser: Jar = new Map();
  await signIn(browser, "A");
  const { default: Login } = await import("@/app/(auth)/login/page");
  await expect(
    request(browser, () => Login({ searchParams: Promise.resolve({ returnTo }) })),
  ).rejects.toMatchObject({ digest: expect.stringContaining(";" + target + ";") });
});

it.each([
  "/api/auth/logout",
  "/api/auth/callback",
  "/api/backend/admin/dashboard",
  "/login?returnTo=/login",
  "/_next/static/chunk.js",
  "/favicon.ico",
  "/users/%2e%2e/api/auth/logout",
  "/users/../dashboard",
  "/users/%5Cbad",
  "/users/%252f",
  "/bad%",
  "/users/abc/unsupported",
  "/users//bad",
  "/settings.json",
])("rejects non-page destination %s through OAuth", async (path) => {
  const browser: Jar = new Map();
  const state = await begin(browser, path);
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(Response.json({ data: session("A").user })),
  );
  expect((await complete(browser, state, "code=fixture")).href).toBe(base + "/dashboard");
});

it.each([
  "/users/one",
  "/stock/products/one",
  "/csa-rounds/configurations/one/edit",
  "/store-catalog",
  "/points/one",
  "/memberships/assign",
  "/farms/one/products/two",
  "/csa-customers?membership_status=active",
])("retains the admin page %s on OAuth retry", async (path) => {
  const browser: Jar = new Map();
  const state = await begin(browser, path);
  expect((await complete(browser, state, "error=access_denied")).searchParams.get("returnTo")).toBe(
    path,
  );
});
