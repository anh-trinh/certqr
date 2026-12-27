# Staff sign-in

Staff sign in with Google through the Cognito user pool in the `CertqrAuth` stack. The Google client secret is in Secrets Manager as `/certqr/<environment>/google-client-secret`. The commands below are for `dev` and are written for PowerShell 7.

## Set up an environment

Do steps 1 to 3 before the first deployment, which fails without the secret.

1. In Google Cloud Console, open Google Auth Platform, Clients, and create a client of type Web application. Add this authorised redirect URI, with the `domainPrefix` from `infra/lib/config.ts` (`certqr-dev-7k2m` for `dev`):

   ```text
   https://<domain-prefix>.auth.ap-southeast-2.amazoncognito.com/oauth2/idpresponse
   ```

2. Put the client ID in `googleClientId` under `config.auth` in `infra/lib/config.ts`.
3. Store the client secret.

   ```powershell
   $s = Read-Host -MaskInput "Google client secret"; aws secretsmanager create-secret --name /certqr/dev/google-client-secret --secret-string $s --region ap-southeast-2 --profile certqr-admin; Remove-Variable s
   ```

4. Merge. The dev deployment creates the stack.
5. Find the user pool ID and client ID.

   ```powershell
   aws cloudformation describe-stacks --stack-name Dev-CertqrAuth --query "Stacks[0].Outputs" --region ap-southeast-2 --profile certqr-admin
   ```

6. Check the web client. `ExplicitAuthFlows` must be empty or absent, and `RefreshTokenRotation` must be `ENABLED`. If a sign-in flow such as `ALLOW_USER_SRP_AUTH` is listed, Cognito has applied its defaults: fix the stack.

   ```powershell
   aws cognito-idp describe-user-pool-client --user-pool-id <pool-id> --client-id <client-id> --query "UserPoolClient.{ExplicitAuthFlows:ExplicitAuthFlows,RefreshTokenRotation:RefreshTokenRotation}" --region ap-southeast-2 --profile certqr-admin
   ```

Each refresh returns a new refresh token, so the web app must replace the one it holds.

## Rotate the Google client secret

CloudFormation reads a secret only when the resource that refers to it changes. Storing a new value alone leaves Cognito on the old one.

1. In Google Cloud Console, open Google Auth Platform, Clients, the CertQR client, and add a second client secret. Both secrets work until you remove one.
2. Store the new secret. The prompt hides what you paste, so the value stays out of the shell history. Note the `VersionId` in the result.

   ```powershell
   $s = Read-Host -MaskInput "Google client secret"; aws secretsmanager put-secret-value --secret-id /certqr/dev/google-client-secret --secret-string $s --region ap-southeast-2 --profile certqr-admin; Remove-Variable s
   ```

3. In a pull request, add a `googleSecretVersionId` key to both entries under `config.auth` in `infra/lib/config.ts`: that `VersionId` for the environment you are rotating, and `""` for one that is not pinned. A key in only one entry fails the type check. Pass it as `versionId` to `SecretValue.secretsManager` in `infra/lib/auth-stack.ts`, and update the expected reference in `infra/test/auth-stack.test.ts`. Later rotations change only the value.
4. Merge. The dev deployment updates the identity provider.
5. Sign in once with Google, then delete the old secret in Google Cloud Console.

If the secret has leaked, delete the old one in Google Cloud Console first. Sign-in fails until step 4 finishes.

## Disable a user

A first Google sign-in creates a user, even though self sign-up is off. Disabling the user blocks later sign-ins; deleting it does not, because the next Google sign-in creates it again.

1. Find the user pool ID.

   ```powershell
   aws cloudformation describe-stacks --stack-name Dev-CertqrAuth --query "Stacks[0].Outputs" --region ap-southeast-2 --profile certqr-admin
   ```

2. Find the username, which starts with `google_`.

   ```powershell
   aws cognito-idp list-users --user-pool-id <pool-id> --filter 'email = "someone@example.com"' --query "Users[].Username" --region ap-southeast-2 --profile certqr-admin
   ```

3. Disable the user.

   ```powershell
   aws cognito-idp admin-disable-user --user-pool-id <pool-id> --username <username> --region ap-southeast-2 --profile certqr-admin
   ```

4. Revoke the refresh tokens.

   ```powershell
   aws cognito-idp admin-user-global-sign-out --user-pool-id <pool-id> --username <username> --region ap-southeast-2 --profile certqr-admin
   ```

Access and ID tokens already issued stay valid for anything that only checks their signature, until they expire (60 minutes by default).

## Reset the synthetic users

The acceptance tests sign in on `dev` as four accounts at `example.test`: `owner-a`, `issuer-b`, `other-c` and `unverified-d`, whose email is not verified. No email is sent to them. Their random passwords are in the Parameter Store SecureString `/certqr/dev/acceptance-users`, and the script never prints one. Production accepts Google only, and the script refuses a pool whose name does not contain `dev`.

Deleting a user does not delete the workspaces it owns. The new user has a new ID, so it does not see them.

1. Delete the users and the stored passwords. On the first run there is nothing to delete, so go to step 2.

   ```powershell
   $env:AWS_PROFILE = "certqr-admin"; node infra/scripts/test-users.mjs delete
   ```

2. Create them again. If this stops half-way, start again from step 1.

   ```powershell
   $env:AWS_PROFILE = "certqr-admin"; node infra/scripts/test-users.mjs create
   ```

3. Check that four users exist and that only `unverified-d` has `email_verified` set to `false`. Do not read the parameter.

   ```powershell
   aws cognito-idp list-users --user-pool-id <pool-id> --query "Users[].Attributes[?Name=='email' || Name=='email_verified'].Value" --region ap-southeast-2 --profile certqr-admin
   ```
