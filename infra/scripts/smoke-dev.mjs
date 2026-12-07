import {
  DescribeContinuousBackupsCommand,
  DescribeTableCommand,
  DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import { config } from "../lib/config.ts";

export async function checkTable(client, tableName) {
  const input = { TableName: tableName };
  const { Table } = await client.send(new DescribeTableCommand(input));
  const { ContinuousBackupsDescription } = await client.send(
    new DescribeContinuousBackupsCommand(input),
  );
  const status = Table?.TableStatus;
  const recovery =
    ContinuousBackupsDescription?.PointInTimeRecoveryDescription
      ?.PointInTimeRecoveryStatus;
  return {
    isHealthy: status === "ACTIVE" && recovery === "ENABLED",
    summary: `${tableName}: status ${status}, point-in-time recovery ${recovery}`,
  };
}

if (import.meta.main) {
  const client = new DynamoDBClient({ region: config.region });
  const { isHealthy, summary } = await checkTable(client, "certqr-dev-main");
  console.log(summary);
  process.exitCode = isHealthy ? 0 : 1;
}
