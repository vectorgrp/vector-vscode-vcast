import process from "node:process";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const configuredInstall = "/opt/vcast-configured";

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: () => ({
      get: (_key: string, fallback?: unknown) => fallback,
    }),
  },
}));
vi.mock("../../src/vcastInstallation", () => ({
  vcastInstallationDirectory: configuredInstall,
}));
vi.mock("../../src/utilities", () => ({ showSettings: vi.fn() }));
vi.mock("../../src/requirements/requirementsLog", () => ({
  logCliError: vi.fn(),
  logCliOperation: vi.fn(),
}));

describe("createProcessEnvironment", () => {
  let savedVectorcastDirectory: string | undefined;

  beforeEach(() => {
    savedVectorcastDirectory = process.env.VECTORCAST_DIR;
    // The shell VS Code was started from selected another VectorCAST.
    process.env.VECTORCAST_DIR = "/opt/vcast-from-shell";
  });

  afterEach(() => {
    if (savedVectorcastDirectory === undefined)
      delete process.env.VECTORCAST_DIR;
    else process.env.VECTORCAST_DIR = savedVectorcastDirectory;
  });

  test("points VECTORCAST_DIR at the configured installation", async () => {
    const { createProcessEnvironment } = await import(
      "../../src/requirements/llmProvider"
    );
    const env = await createProcessEnvironment();
    // A mismatch makes VectorCAST print a warning on stdout, which breaks
    // the tools' JSON output.
    expect(env.VECTORCAST_DIR).toBe(configuredInstall);
    expect(env.VSCODE_VECTORCAST_DIR).toBe(configuredInstall);
  });
});
