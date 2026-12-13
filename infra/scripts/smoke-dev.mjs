// No "run only when main" guard: a guard that is wrong exits 0 unchecked.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { config } from "../lib/config.ts";
import { checkHeaders } from "./check-headers.mjs";
import { checkTable } from "./check-table.mjs";

const client = new DynamoDBClient({ region: config.region });
const results = [
  await checkTable(client, "certqr-dev-main"),
  // An unset APP_URL makes fetch throw, so the step still fails.
  await checkHeaders(globalThis.fetch, process.env.APP_URL),
];
for (const { summary } of results) console.log(summary);
process.exitCode = results.every((result) => result.isHealthy) ? 0 : 1;
