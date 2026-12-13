// Writes the web app's config.json from the outputs of cdk deploy, and prints
// the upload targets and app URL in the form $GITHUB_OUTPUT takes.
import { readFileSync, writeFileSync } from "node:fs";

const [outputsFile, configFile] = process.argv.slice(2);
// Output names are unique across the stacks, so the stack level can go.
const outputs = Object.assign(
  {},
  ...Object.values(JSON.parse(readFileSync(outputsFile, "utf8"))),
);

function required(name) {
  const value = outputs[name];
  // A line break would add a second entry to $GITHUB_OUTPUT.
  if (typeof value !== "string" || !/^\S+$/.test(value)) {
    throw new Error(`cdk deploy gave no usable ${name}`);
  }
  return value;
}

const config = {
  authority: required("IssuerUrl"),
  clientId: required("UserPoolClientId"),
};
const targets = `bucket=${required("BucketName")}\ndistribution=${required("DistributionId")}\nurl=${required("AppUrl")}\n`;

writeFileSync(configFile, `${JSON.stringify(config)}\n`);
process.stdout.write(targets);
