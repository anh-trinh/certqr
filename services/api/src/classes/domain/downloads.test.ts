import { describe, expect, test } from "vitest";
import {
  DOWNLOAD_LINK_SECONDS,
  downloadNames,
  inNameOrder,
} from "./downloads.ts";

const person = (givenName: string, familyName: string) => ({
  givenName,
  familyName,
});

test("download links live for 5 minutes", () => {
  expect(DOWNLOAD_LINK_SECONDS).toBe(300);
});

describe("file names", () => {
  test.each([
    ["Đức", "Nguyễn", "Duc-N.png"],
    ["đỗ Thị", "Đặng", "do-Thi-D.png"],
    ["Zoë", "", "Zoe.png"],
    ['A"/..\\b', "C", "A-b-C.png"],
    ["李", "王", "certificate.png"],
  ])("folds %s %s to %s", (givenName, familyName, fileName) => {
    expect(downloadNames([person(givenName, familyName)])).toEqual([fileName]);
  });

  test("numbers two children with the same name", () => {
    expect(
      downloadNames([person("Minh", "Nguyen"), person("Minh", "Ngo")]),
    ).toEqual(["Minh-N.png", "Minh-N-2.png"]);
  });
});

test("orders by given name, then family name", () => {
  const people = [person("Minh", "B"), person("An", "Z"), person("Minh", "A")];

  expect(inNameOrder(people)).toEqual([
    person("An", "Z"),
    person("Minh", "A"),
    person("Minh", "B"),
  ]);
});
