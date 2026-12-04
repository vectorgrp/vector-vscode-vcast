/* eslint-disable unicorn/filename-case */
import { exec } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const promisifiedExec = promisify(exec);

/**
 * Function to get the clicast executable path and check the tool version
 */
export async function getToolVersion(givenClicastPath?: string) {
  let toolVersionPath = "";
  // For the E2E, we provide a given path.
  if (givenClicastPath) {
    toolVersionPath = path.join(
      givenClicastPath,
      "..",
      "DATA",
      "tool_version.txt"
    );
  } else {
    // For unit tests we need to find the clicast path first.
    let clicastExecutablePath = "";
    const checkClicast =
      process.platform === "win32" ? "where clicast" : "which clicast";

    try {
      // Execute the command to find clicast
      const { stdout, stderr } = await promisifiedExec(checkClicast);

      if (stderr) {
        throw new Error(
          `Error when running ${checkClicast}, make sure clicast is on PATH`
        );
      }

      clicastExecutablePath = stdout.trim();
      console.log(`clicast found in ${clicastExecutablePath}`);
    } catch (error: unknown) {
      if (error instanceof Error) {
        console.error(`Error: ${error.message}`);
      } else {
        console.error(`Unexpected error: ${String(error)}`);
      }

      throw new Error(
        `Error when running "${checkClicast}", make sure clicast is on PATH`
      );
    }

    toolVersionPath = path.join(
      clicastExecutablePath,
      "..",
      "DATA",
      "tool_version.txt"
    );
  }

  try {
    const toolVersion: string = fs
      .readFileSync(toolVersionPath)
      .toString()
      .trim();

    const match = /\d+/.exec(toolVersion);
    const versionNumber = match ? Number(match[0]) : Number.NaN;

    if (Number.isNaN(versionNumber)) {
      console.error(
        `Error: could not parse a version number from "${toolVersion}"`
      );
      return Number.NaN;
    }

    return versionNumber;
  } catch (error: unknown) {
    if (error instanceof Error) {
      console.error(`Error reading tool version: ${error.message}`);
    } else {
      console.error(`Unexpected error: ${String(error)}`);
    }

    return Number.NaN;
  }
}

/**
 * Function to get the clicast executable path and check if the tool version supports server runnability
 */
export async function checkForServerRunnability(
  givenClicastPath?: string
): Promise<boolean> {
  let toolVersionPath = "";

  // Set toolVersionPath based on given path or locate clicast executable
  if (givenClicastPath) {
    toolVersionPath = path.join(
      givenClicastPath,
      "..",
      "DATA",
      "tool_version.txt"
    );
  } else {
    const checkClicast =
      process.platform === "win32" ? "where clicast" : "which clicast";
    try {
      const { stdout, stderr } = await promisifiedExec(checkClicast);
      if (stderr) throw new Error(`Error: make sure clicast is on PATH`);

      const clicastExecutablePath = stdout.trim();
      toolVersionPath = path.join(
        clicastExecutablePath,
        "..",
        "DATA",
        "tool_version.txt"
      );
    } catch (error) {
      console.error(
        `Error locating clicast: ${error instanceof Error ? error.message : String(error)}`
      );
      return false;
    }
  }

  // Read and validate tool version from toolVersionPath
  try {
    const toolVersion: string = fs.readFileSync(toolVersionPath, "utf8").trim();

    // "24.sp7 (02/06/25)". The first release of a year has no service pack
    // part ("25 (02/24/25)"), and neither has a development build
    // ("27 revision a924d84 (11/24/26)"): those count as service pack 0.
    const match = /^(\d+)(?:\.sp(\d+))?/.exec(toolVersion);
    if (!match) {
      console.error(
        `Error: could not parse a version number from "${toolVersion}"`
      );
      return false;
    }

    const majorVersion = Number(match[1]);
    const spVersion = Number(match[2] ?? 0);

    console.log(`Version: ${majorVersion}`);
    console.log(`Sub-Version: ${spVersion}`);

    // Check if major version and sp version meet the criteria
    if (majorVersion < 24 || (majorVersion === 24 && spVersion < 5)) {
      console.log(
        `Version ${toolVersion} does not meet the minimum requirement to run the clicast server (24sp5).`
      );
      return false;
    }

    return true;
  } catch (error) {
    console.error(
      `Error reading tool version: ${error instanceof Error ? error.message : String(error)}`
    );

    return false;
  }
}
