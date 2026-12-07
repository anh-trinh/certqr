import {
  DescribeContinuousBackupsCommand,
  DescribeTableCommand,
} from "@aws-sdk/client-dynamodb";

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
