import {
  DescribeContinuousBackupsCommand,
  DescribeTableCommand,
} from "@aws-sdk/client-dynamodb";
import { expect, test } from "vitest";
import { checkTable } from "../scripts/check-table.mjs";

function fakeClient(tableStatus, recoveryStatus) {
  const responses = new Map([
    [DescribeTableCommand, { Table: { TableStatus: tableStatus } }],
    [
      DescribeContinuousBackupsCommand,
      {
        ContinuousBackupsDescription: {
          PointInTimeRecoveryDescription: {
            PointInTimeRecoveryStatus: recoveryStatus,
          },
        },
      },
    ],
  ]);
  return {
    send: async (command) => {
      expect(command.input).toEqual({ TableName: "certqr-dev-main" });
      return responses.get(command.constructor);
    },
  };
}

test.each([
  ["ACTIVE", "ENABLED", true],
  ["CREATING", "ENABLED", false],
  ["ACTIVE", "DISABLED", false],
  [undefined, undefined, false],
])(
  "a table that is %s with recovery %s is healthy: %s",
  async (tableStatus, recoveryStatus, isHealthy) => {
    const result = await checkTable(
      fakeClient(tableStatus, recoveryStatus),
      "certqr-dev-main",
    );

    expect(result).toEqual({
      isHealthy,
      summary: `certqr-dev-main: status ${tableStatus}, point-in-time recovery ${recoveryStatus}`,
    });
  },
);
