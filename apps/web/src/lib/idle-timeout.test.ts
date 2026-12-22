import { describe, expect, it } from "vitest";
import { IDLE_TIMEOUT_SECONDS, isIdle, sessionCookieSeconds, shouldKeepAlive } from "./idle-timeout";

describe("idle timeout", () => {
  it("is ten minutes", () => expect(IDLE_TIMEOUT_SECONDS).toBe(600));
  it("is idle only after the full limit", () => {
    expect(isIdle(599_000, 0)).toBe(false);
    expect(isIdle(600_000, 0)).toBe(true);
  });
  it("caps the cookie life at the idle limit", () => {
    expect(sessionCookieSeconds(3600)).toBe(600);
    expect(sessionCookieSeconds(120)).toBe(120);
    expect(sessionCookieSeconds(undefined)).toBe(600);
  });
  it("renews only after real activity and not too often", () => {
    expect(shouldKeepAlive(200_000, 0, 0)).toBe(false);
    expect(shouldKeepAlive(60_000, 0, 50_000)).toBe(false);
    expect(shouldKeepAlive(130_000, 0, 50_000)).toBe(true);
  });
});
