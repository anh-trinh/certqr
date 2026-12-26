// The accounts that acceptance tests sign in with. `aws` is passed in as
// (service, operation, input) => output, and rejects with the AWS error `code`.
import { randomBytes } from "node:crypto";

export const PARAMETER_NAME = "/certqr/dev/acceptance-users";
const AUTH_STACK = "Dev-CertqrAuth";
const USERS = [
  { name: "owner-a", isVerified: true },
  { name: "issuer-b", isVerified: true },
  { name: "other-c", isVerified: true },
  { name: "unverified-d", isVerified: false },
].map((user) => ({ ...user, email: `${user.name}@example.test` }));

async function devPoolId(aws) {
  const { Stacks } = await aws("cloudformation", "describe-stacks", {
    StackName: AUTH_STACK,
  });
  const poolId = Stacks[0].Outputs.find(
    (output) => output.OutputKey === "UserPoolId",
  )?.OutputValue;
  if (!poolId) throw new Error(`${AUTH_STACK} has no UserPoolId output`);

  const { UserPool } = await aws("cognito-idp", "describe-user-pool", {
    UserPoolId: poolId,
  });
  if (!UserPool.Name.includes("dev")) {
    throw new Error(`${UserPool.Name} is not a dev user pool`);
  }
  return poolId;
}

// 192 random bits; the suffix meets the pool's rule for each character class.
const newPassword = () => `${randomBytes(24).toString("base64url")}aA1!`;

async function createUser(aws, poolId, { email, isVerified }) {
  const { User } = await aws("cognito-idp", "admin-create-user", {
    UserPoolId: poolId,
    Username: email,
    MessageAction: "SUPPRESS",
    UserAttributes: [
      { Name: "email", Value: email },
      { Name: "email_verified", Value: String(isVerified) },
    ],
  }).catch((error) => {
    if (error.code !== "UsernameExistsException") throw error;
    throw new Error(`${email} exists already: run delete first`, {
      cause: error,
    });
  });
  const password = newPassword();
  await aws("cognito-idp", "admin-set-user-password", {
    UserPoolId: poolId,
    Username: User.Username,
    Password: password,
    Permanent: true,
  });
  return { email, password };
}

export async function createUsers(aws) {
  const poolId = await devPoolId(aws);
  const stored = {};
  for (const user of USERS) {
    stored[user.name] = await createUser(aws, poolId, user);
  }
  await aws("ssm", "put-parameter", {
    Name: PARAMETER_NAME,
    Type: "SecureString",
    Value: JSON.stringify(stored),
    Overwrite: true,
  });
  return `created ${String(USERS.length)} users; passwords are in ${PARAMETER_NAME}`;
}

export async function deleteUsers(aws) {
  const poolId = await devPoolId(aws);
  let deleted = 0;
  for (const { email } of USERS) {
    const { Users } = await aws("cognito-idp", "list-users", {
      UserPoolId: poolId,
      Filter: `email = "${email}"`,
    });
    for (const { Username } of Users) {
      await aws("cognito-idp", "admin-delete-user", {
        UserPoolId: poolId,
        Username,
      });
      deleted += 1;
    }
  }
  await aws("ssm", "delete-parameter", { Name: PARAMETER_NAME }).catch(
    (error) => {
      if (error.code !== "ParameterNotFound") throw error;
    },
  );
  return `deleted ${String(deleted)} users and ${PARAMETER_NAME}`;
}
