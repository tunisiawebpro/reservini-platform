import { describe, it, expect, vi, beforeEach } from "vitest";
import { api } from "../public/js/core/api.js";

const reply = (status, body) =>
  vi.fn().mockResolvedValue({
    status,
    ok: status < 400,
    text: async () => JSON.stringify(body),
  });

describe("401 handling", () => {
  beforeEach(() => {
    vi.stubGlobal("location", { href: "/login.html" });
  });

  it("wrong credentials show the server message and do not redirect", async () => {
    vi.stubGlobal(
      "fetch",
      reply(401, {
        error: {
          code: "invalid_credentials",
          message: "Invalid email or password",
        },
      }),
    );
    await expect(
      api.post("/auth/login", { email: "a@b.c", password: "x" }),
    ).rejects.toMatchObject({
      message: "Invalid email or password",
      status: 401,
    });
    expect(location.href).toBe("/login.html");
  });

  it("an unauthenticated session check returns 401 without redirecting", async () => {
    vi.stubGlobal("location", { href: "/dashboard.html" });
    vi.stubGlobal(
      "fetch",
      reply(401, {
        error: {
          code: "unauthenticated",
          message: "Authentication required",
        },
      }),
    );

    await expect(api.get("/auth/me")).rejects.toMatchObject({
      message: "Authentication required",
      status: 401,
    });
    expect(location.href).toBe("/dashboard.html");
  });

  it("an expired session elsewhere redirects to the login page", async () => {
    vi.stubGlobal("location", { href: "/kitchen.html" });
    vi.stubGlobal(
      "fetch",
      reply(401, {
        error: { code: "unauthenticated", message: "Authentication required" },
      }),
    );
    await expect(api.get("/restaurants")).rejects.toThrow("unauthenticated");
    expect(location.href).toBe("/login.html");
  });
});
