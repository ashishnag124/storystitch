import { describe, expect, it } from "vitest";
import { arrangementFor } from "./arrangement";

describe("arrangementFor", () => {
  it.each([
    ["iPhone SE", 375, 667],
    ["iPhone 18 Pro", 402, 874],
    ["iPhone 18 Pro Max", 440, 956],
    ["iPhone Duo, open and upright", 669, 951],
  ])("AC-IOS-20 stacks the editor on %s", (_, width, height) => {
    expect(arrangementFor({ width, height })).toBe("stacked");
  });

  it.each([
    ["closed", 466, 678],
    ["open, sharing the screen with another app", 475, 669],
  ])("AC-IOS-20 moves the tabs to the side on iPhone Duo %s", (_, width, height) => {
    expect(arrangementFor({ width, height })).toBe("rail");
  });

  it("AC-IOS-20 puts the collage and tools on either side of the fold on iPhone Duo open", () => {
    expect(arrangementFor({ width: 951, height: 669 })).toBe("halves");
  });
});
