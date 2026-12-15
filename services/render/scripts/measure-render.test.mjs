import { describe, expect, test } from "vitest";
import { measure, percentile, timesOf } from "./measure-render.mjs";

const report = (duration, init) =>
  `START x\nREPORT RequestId: x\tDuration: ${duration} ms\tBilled Duration: 9999 ms\tMemory Size: 2048 MB` +
  (init === undefined ? "\n" : `\tInit Duration: ${init} ms\n`);

describe("timesOf", () => {
  test("reads the duration, not the billed one, and the start-up time", () => {
    expect(timesOf(report(812.5, 1200.25))).toEqual({
      duration: 812.5,
      init: 1200.25,
    });
    expect(timesOf(report(90))).toEqual({ duration: 90, init: undefined });
  });

  test("refuses a log with no report", () => {
    expect(() => timesOf("START x\n")).toThrow("no REPORT line");
  });
});

describe("percentile", () => {
  test("takes the nearest rank, whatever the order", () => {
    const times = Array.from({ length: 20 }, (_, i) => 20 - i);

    expect(percentile(times, 50)).toBe(10);
    expect(percentile(times, 95)).toBe(19);
  });
});

// Stands in for the AWS CLI: each configuration change makes the next call cold.
function fakeAws({ failAt } = {}) {
  const variables = [];
  let isCold = true;
  let invoked = 0;
  return {
    variables,
    configuration: async () => ({ FILES_BUCKET: "bucket" }),
    configure: async (next) => {
      variables.push(next);
      isCold = true;
    },
    invoke: async () => {
      invoked += 1;
      if (invoked === failAt) throw new Error("render failed");
      const log = report(100, isCold ? 1000 : undefined);
      isCold = false;
      return log;
    },
  };
}

describe("measure", () => {
  test("times cold starts and warm renders apart", async () => {
    const aws = fakeAws();

    const { cold, warm } = await measure(aws, { cold: 10, warm: 20 });

    expect(cold).toEqual(Array(10).fill(1100));
    expect(warm).toEqual(Array(20).fill(100));
  });

  test("leaves the function's variables as it found them", async () => {
    const aws = fakeAws({ failAt: 3 });

    await expect(measure(aws, { cold: 10, warm: 20 })).rejects.toThrow(
      "render failed",
    );

    expect(aws.variables.at(-1)).toEqual({ FILES_BUCKET: "bucket" });
  });

  test("refuses a warm container counted as cold", async () => {
    const aws = { ...fakeAws(), invoke: async () => report(100) };

    await expect(measure(aws, { cold: 1, warm: 1 })).rejects.toThrow(
      "not a cold start",
    );
  });
});
