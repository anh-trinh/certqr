import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EmptyGivenNameError, publicDisplayName } from "./display-name.js";

describe("publicDisplayName", () => {
  it("shortens the family name to an initial", () => {
    expect(publicDisplayName({ givenName: "Minh", familyName: "Nguyễn" })).toBe(
      "Minh N.",
    );
  });

  it("trims and collapses spaces", () => {
    expect(
      publicDisplayName({
        givenName: "  Minh   Anh ",
        familyName: "  Nguyễn  ",
      }),
    ).toBe("Minh Anh N.");
  });

  it("normalises to NFC", () => {
    const decomposed = "Nguye\u0302\u0303n";
    const result = publicDisplayName({
      givenName: "Mi\u0300nh",
      familyName: decomposed,
    });
    expect(result).toBe("Mình N.");
    expect(result).toBe(result.normalize("NFC"));
  });

  it("returns the given name alone when the family name is empty", () => {
    expect(publicDisplayName({ givenName: "Minh", familyName: "   " })).toBe(
      "Minh",
    );
  });

  it("throws a typed error for an empty given name", () => {
    expect(() =>
      publicDisplayName({ givenName: "  ", familyName: "Nguyễn" }),
    ).toThrow(EmptyGivenNameError);
  });

  it("never contains a family name of 2 or more characters", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z]{1,10}$/),
        fc.stringMatching(/^[A-Z]{2,12}$/),
        (givenName, familyName) => {
          const given = givenName.trim();
          expect(
            publicDisplayName({ givenName: given, familyName }),
          ).not.toContain(familyName);
        },
      ),
    );
  });
});
