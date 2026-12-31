import { describe, expect, it } from "vitest";
import { isEmail } from "./email";

describe("isEmail", () => {
  it.each(["a@b.co", "first.last@udom.ac.tz"])("accepts %s", (value) => expect(isEmail(value)).toBe(true));
  it.each(["", "a@b", "a b@c.tz", "a@@b.tz", "a@b..tz", "a@.tz"])("rejects %s", (value) => expect(isEmail(value)).toBe(false));
  it("answers at once for a hostile value", () => {
    const started = performance.now();
    expect(isEmail(`!@${"!.".repeat(100_000)}`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(50);
  });
});
