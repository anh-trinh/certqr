import type {
  FullResult,
  Reporter,
  TestCase,
  TestError,
  TestResult,
} from "@playwright/test/reporter";
import { stripVTControlCharacters } from "node:util";

// Playwright's call log repeats what a test typed, so only the first line of an
// error is safe to print.
const firstLine = (error: TestError | undefined): string =>
  stripVTControlCharacters(error?.message ?? "no error message").split(
    "\n",
  )[0]!;

export function lineFor(
  test: Pick<TestCase, "title" | "expectedStatus" | "location">,
  result: Pick<TestResult, "status" | "error" | "duration">,
  project: string,
): string {
  const name = `[${project}] ${test.title}`;
  if (result.status === "skipped") return `SKIP ${name}`;
  if (result.status === test.expectedStatus) {
    return `PASS ${name} (${(result.duration / 1000).toFixed(1)} s)`;
  }
  const line = result.error?.location?.line ?? test.location.line;
  return `FAIL ${name} (line ${line}): ${firstLine(result.error)}`;
}

export default class AcceptanceReporter implements Reporter {
  onTestEnd(test: TestCase, result: TestResult): void {
    const project = test.parent.project()?.name ?? "";
    console.log(lineFor(test, result, project));
    for (const { type, description } of result.annotations) {
      if (type === "measured") console.log(`     ${description ?? ""}`);
    }
  }

  // Errors outside a test, such as an address that is not set.
  onError(error: TestError): void {
    console.log(`FAIL ${firstLine(error)}`);
  }

  onEnd(result: FullResult): void {
    console.log(`Run ${result.status}`);
  }

  printsToStdio(): boolean {
    return true;
  }
}
