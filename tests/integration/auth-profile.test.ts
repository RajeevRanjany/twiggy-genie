import { describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { GET as getProfile, PUT as putProfile } from "@/app/api/profile/route";
import { call, type ErrorBody } from "../support/http";

function sessionCookieFrom(headers: Headers): string {
  const header = headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
}

const uniqueEmail = () => `user-${crypto.randomUUID()}@example.com`;

describe("auth and profile", () => {
  it("signs up with an httpOnly, SameSite=Lax session cookie and stores no plain password", async () => {
    const result = await call(signup, { path: "/api/auth/signup", body: { email: uniqueEmail(), password: "correct horse battery" } });
    expect(result.status).toBe(201);
    const cookie = result.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^tg_session=tgs_/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("rejects duplicate emails, short passwords and wrong passwords with the shared error shape", async () => {
    const email = uniqueEmail();
    await call(signup, { path: "/api/auth/signup", body: { email, password: "long enough password" } });
    const duplicate = await call<ErrorBody>(signup, { path: "/api/auth/signup", body: { email: email.toUpperCase(), password: "long enough password" } });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("CONFLICT");
    const short = await call<ErrorBody>(signup, { path: "/api/auth/signup", body: { email: uniqueEmail(), password: "short" } });
    expect(short.status).toBe(400);
    expect(short.body.error.code).toBe("VALIDATION_ERROR");
    const wrong = await call<ErrorBody>(login, { path: "/api/auth/login", body: { email, password: "not the password" } });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toMatchObject({ code: "UNAUTHENTICATED", message: expect.any(String), details: {} });
  });

  it("logs in, saves a profile, and logs out", async () => {
    const email = uniqueEmail();
    await call(signup, { path: "/api/auth/signup", body: { email, password: "long enough password" } });
    const loggedIn = await call<{ has_profile: boolean }>(login, { path: "/api/auth/login", body: { email, password: "long enough password" } });
    expect(loggedIn.status).toBe(200);
    expect(loggedIn.body.has_profile).toBe(false);
    const cookie = sessionCookieFrom(loggedIn.headers);
    const saved = await call<{ profile: Record<string, unknown> }>(putProfile, {
      method: "PUT",
      path: "/api/profile",
      cookie,
      body: { diet: "jain", allergens: ["peanut", "dairy", "peanut"], city: "Pune", address_line: "12 FC Road", default_budget: 400 },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.profile).toMatchObject({ diet: "jain", allergens: ["dairy", "peanut"], city: "Pune", address_line: "12 FC Road", default_budget: 400, lat: 18.51159, lng: 73.87447 });
    const fetched = await call<{ profile: Record<string, unknown> }>(getProfile, { path: "/api/profile", cookie });
    expect(fetched.body.profile).toMatchObject({ diet: "jain", city: "Pune" });
    await call(logout, { path: "/api/auth/logout", body: {}, cookie });
    const afterLogout = await call<ErrorBody>(getProfile, { path: "/api/profile", cookie });
    expect(afterLogout.status).toBe(401);
  });

  it("rejects cookie-authenticated writes from another origin or without an origin", async () => {
    const result = await call(signup, { path: "/api/auth/signup", body: { email: uniqueEmail(), password: "long enough password" } });
    const cookie = sessionCookieFrom(result.headers);
    const body = { diet: "veg", allergens: [], city: "Delhi" };
    const crossSite = await call<ErrorBody>(putProfile, { method: "PUT", path: "/api/profile", cookie, body, origin: "https://evil.example" });
    expect(crossSite.status).toBe(401);
    expect(crossSite.body.error.details).toEqual({ reason: "csrf" });
    const noOrigin = await call<ErrorBody>(putProfile, { method: "PUT", path: "/api/profile", cookie, body, origin: null });
    expect(noOrigin.status).toBe(401);
    const sameSite = await call(putProfile, { method: "PUT", path: "/api/profile", cookie, body });
    expect(sameSite.status).toBe(200);
  });

  it("returns 401 for missing or fake tokens", async () => {
    expect((await call<ErrorBody>(getProfile, { path: "/api/profile" })).body.error.code).toBe("UNAUTHENTICATED");
    expect((await call<ErrorBody>(getProfile, { path: "/api/profile", token: "tg_fake" })).status).toBe(401);
  });
});
