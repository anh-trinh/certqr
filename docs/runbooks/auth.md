# Staff sign-in

Staff sign in with Google through the Cognito user pool in the `CertqrAuth` stack. The Google client secret is in Secrets Manager as `/certqr/<environment>/google-client-secret`. The commands below are for `dev` and are written for PowerShell 7.

## Rotate the Google client secret

CloudFormation reads a secret only when the resource that refers to it changes. Storing a new value alone leaves Cognito on the old one.

1. In Google Cloud Console, open Google Auth Platform, Clients, the CertQR client, and add a second client secret. Both secrets work until you remove one.
2. Store the new secret. The prompt hides what you paste, so the value stays out of the shell history. Note the `VersionId` in the result.

   ```powershell
   $s = Read-Host -MaskInput "Google client secret"; aws secretsmanager put-secret-value --secret-id /certqr/dev/google-client-secret --secret-string $s --region ap-southeast-2 --profile certqr-admin; Remove-Variable s
   ```

3. In a pull request, add that `VersionId` to the environment's entry under `config.auth` in `infra/lib/config.ts`, pass it as `versionId` to `SecretValue.secretsManager` in `infra/lib/auth-stack.ts`, and update the expected reference in `infra/test/auth-stack.test.ts`.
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
