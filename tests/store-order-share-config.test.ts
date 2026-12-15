import { afterEach, expect, it, vi } from "vitest";

import { publicFeOrigin } from "@/lib/config";

afterEach(() => vi.unstubAllEnvs());

it.each([
  undefined,
  "",
  "invalid",
  "ftp://store.example.test",
  "http://store.example.test",
  "https://name:password@store.example.test",
  "https://@store.example.test",
  "https://store.example.test/path",
  "https://store.example.test/path/..",
  "https://store.example.test/?",
  "https://store.example.test/?source=admin",
  "https://store.example.test/#",
  "https://store.example.test/#share",
])("disables Share for invalid production origin %s", (origin) => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("PUBLIC_FE_ORIGIN", origin);
  expect(publicFeOrigin()).toBeNull();
});

it("normalizes an HTTPS origin and reads the current server env on each call", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("PUBLIC_FE_ORIGIN", "  https://STORE.example.test:443/  ");
  expect(publicFeOrigin()).toBe("https://store.example.test");
  vi.stubEnv("PUBLIC_FE_ORIGIN", "https://preview.example.test:444");
  expect(publicFeOrigin()).toBe("https://preview.example.test:444");
});

it("accepts HTTP in development only", () => {
  vi.stubEnv("PUBLIC_FE_ORIGIN", "http://localhost:3000/");
  vi.stubEnv("NODE_ENV", "development");
  expect(publicFeOrigin()).toBe("http://localhost:3000");
  vi.stubEnv("NODE_ENV", "test");
  expect(publicFeOrigin()).toBeNull();
});
