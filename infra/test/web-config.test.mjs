import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

const script = fileURLToPath(
  new URL("../scripts/web-config.mjs", import.meta.url),
);

// The shape of `cdk deploy --outputs-file`: one object per stack.
const deployed = {
  FakeEdgeStack: {
    BucketName: "fake-bucket",
    DistributionId: "FAKEDISTRIBUTION",
    AppUrl: "https://app.example.test",
  },
  FakeAuthStack: {
    IssuerUrl: "https://issuer.example.test/pool",
    UserPoolClientId: "fake-client-id",
  },
};

let folder;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "certqr-web-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function run(outputs) {
  const outputsFile = join(folder, "outputs.json");
  const configFile = join(folder, "config.json");
  writeFileSync(outputsFile, JSON.stringify(outputs));
  const result = spawnSync(
    process.execPath,
    [script, outputsFile, configFile],
    { encoding: "utf8" },
  );
  return { ...result, configFile };
}

describe("the step between cdk deploy and the upload", () => {
  test("writes config.json and names the upload targets", () => {
    const result = run(deployed);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      "bucket=fake-bucket\ndistribution=FAKEDISTRIBUTION\nurl=https://app.example.test\n",
    );
    expect(JSON.parse(readFileSync(result.configFile, "utf8"))).toEqual({
      authority: "https://issuer.example.test/pool",
      clientId: "fake-client-id",
    });
  });

  test.each([
    ["FakeEdgeStack", "BucketName", undefined],
    ["FakeEdgeStack", "DistributionId", "two\nlines"],
    ["FakeAuthStack", "IssuerUrl", ""],
    ["FakeAuthStack", "UserPoolClientId", undefined],
  ])("stops when %s gives an unusable %s", (stack, name, value) => {
    const result = run({
      ...deployed,
      [stack]: { ...deployed[stack], [name]: value },
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(`no usable ${name}`);
    expect(result.stdout).toBe("");
    expect(existsSync(result.configFile)).toBe(false);
  });
});
