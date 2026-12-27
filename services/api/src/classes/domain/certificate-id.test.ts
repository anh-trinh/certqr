import { describe, expect, test } from "vitest";
import { CERTIFICATE_ID, certificateId } from "./certificate-id.ts";

describe("certificateId", () => {
  test("writes bytes as unpadded base32 (RFC 4648)", () => {
    expect(certificateId(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
  });

  test("turns 16 bytes into 26 characters that match the ID shape", () => {
    const id = certificateId(new Uint8Array(16).fill(255));

    expect(id).toHaveLength(26);
    expect(id).toMatch(CERTIFICATE_ID);
  });
});
