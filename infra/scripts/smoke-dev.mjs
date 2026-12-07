// No "run only when main" guard: a guard that is wrong exits 0 unchecked.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { config } from "../lib/config.ts";
import { checkTable } from "./check-table.mjs";

const client = new DynamoDBClient({ region: config.region });
const { isHealthy, summary } = await checkTable(client, "certqr-dev-main");
console.log(summary);
process.exitCode = isHealthy ? 0 : 1;
