import { spawnSync } from "node:child_process";

const SECRET_FILE_PATTERN = /(^|\/)\.env(\.[^/]+)?$|(^|\/)\.dev\.vars$|(^|\/)\.npmrc$/;
const ALLOWED_EXAMPLE_PATTERN = /(^|\/)\.env\.example$/;

function main() {
  const result = spawnSync("git", ["ls-files"], { encoding: "utf8" });
  if (result.status !== 0) {
    const detail = (result.stderr ?? result.error?.message ?? "").trim();
    console.error(`ERROR: Failed to list tracked files via git ls-files. ${detail}`.trim());
    process.exit(1);
  }

  const trackedFiles = (result.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const trackedSecrets = trackedFiles.filter(
    (file) => SECRET_FILE_PATTERN.test(file) && !ALLOWED_EXAMPLE_PATTERN.test(file),
  );

  if (trackedSecrets.length > 0) {
    console.error("ERROR: Tracked secret file(s) detected:");
    for (const secretFile of trackedSecrets) {
      console.error(`  - ${secretFile}`);
    }
    process.exit(1);
  }

  console.log(`Tracked secrets check passed (${trackedFiles.length} tracked files checked).`);
}

main();
