import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { api } from "../public/js/core/api.js";

const originalFetch = global.fetch;

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  global.fetch = originalFetch;
});

describe("api client", () => {
  it("GET request includes credentials and content-type", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );

    await api.get("/test");

    expect(global.fetch).toHaveBeenCalledWith(
      "/api/v1/test",
      expect.objectContaining({
        credentials: "include",
        headers: expect.objectContaining({
          "content-type": "application/json",
        }),
        method: "GET",
      }),
    );
  });

  it("POST request sends JSON body", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ created: true }), { status: 201 }),
      );

    await api.post("/test", { foo: "bar" });

    expect(global.fetch).toHaveBeenCalledWith(
      "/api/v1/test",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ foo: "bar" }),
      }),
    );
  });

  it("throws on non-ok response with error details", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "validation_error",
            message: "Bad input",
            details: { field: "email" },
          },
        }),
        { status: 400 },
      ),
    );

    await expect(api.get("/bad")).rejects.toMatchObject({
      status: 400,
      code: "validation_error",
      message: "Bad input",
      details: { field: "email" },
    });
  });

  it("returns null data for empty responses", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));

    const data = await api.get("/empty");
    expect(data).toBeNull();
  });
});
