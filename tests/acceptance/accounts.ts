import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

const REGION = "ap-southeast-2";
const PARAMETER = "/certqr/dev/acceptance-users";
const NAMES = ["owner-a", "issuer-b", "other-c", "unverified-d"] as const;

export type AccountName = (typeof NAMES)[number];

export interface Account {
  email: string;
  password: string;
}

export type Accounts = Record<AccountName, Account>;

function isAccount(value: unknown): value is Account {
  if (typeof value !== "object" || value === null) return false;
  const { email, password } = value as Record<string, unknown>;
  return [email, password].every((text) => typeof text === "string" && text);
}

// The errors never repeat the value: it holds passwords.
export function parseAccounts(value: string | undefined): Accounts {
  let accounts: Partial<Record<AccountName, unknown>>;
  try {
    accounts = JSON.parse(value ?? "") as typeof accounts;
  } catch {
    throw new Error("The synthetic users are not valid JSON.");
  }
  if (!NAMES.every((name) => isAccount(accounts[name]))) {
    throw new Error("The synthetic users are incomplete. Create them again.");
  }
  return accounts as Accounts;
}

export async function readAccounts(): Promise<Accounts> {
  const { Parameter: parameter } = await new SSMClient({ region: REGION }).send(
    new GetParameterCommand({ Name: PARAMETER, WithDecryption: true }),
  );
  return parseAccounts(parameter?.Value);
}
