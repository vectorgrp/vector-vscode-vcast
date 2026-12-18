import { describe, expect, test } from "vitest";
import { setVectorcastDirectory } from "../../src/requirements/toolEnvironment";

describe("setVectorcastDirectory", () => {
  test("points VECTORCAST_DIR at the configured installation", () => {
    // The shell VS Code was started from selected another VectorCAST.
    const processEnv: NodeJS.ProcessEnv = {};
    processEnv.VECTORCAST_DIR = "/opt/vcast-from-shell";

    setVectorcastDirectory(processEnv, "/opt/vcast-configured");

    // A mismatch makes VectorCAST print a warning on stdout, which breaks
    // the tools' JSON output.
    expect(processEnv.VECTORCAST_DIR).toBe("/opt/vcast-configured");
    expect(processEnv.VSCODE_VECTORCAST_DIR).toBe("/opt/vcast-configured");
  });

  test("keeps the inherited VECTORCAST_DIR when no installation is configured", () => {
    const processEnv: NodeJS.ProcessEnv = {};
    processEnv.VECTORCAST_DIR = "/opt/vcast-from-shell";

    setVectorcastDirectory(processEnv, "");

    expect(processEnv.VECTORCAST_DIR).toBe("/opt/vcast-from-shell");
    expect(processEnv.VSCODE_VECTORCAST_DIR).toBe("");
  });
});
