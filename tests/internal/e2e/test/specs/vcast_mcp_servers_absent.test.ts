// Test/specs/vcast_mcp_servers_absent.test.ts
import process from "node:process";
import { type Workbench } from "wdio-vscode-service";
import { updateTestID } from "../test_utils/vcast_utils";
import {
  activateExtension,
  getNotificationMessages,
  mcpUpdateHint,
} from "../test_utils/mcp_utils";

// The VectorCAST releases we test with do not ship MCP servers, so the
// extension has nothing to offer and must not ask the user to update VS Code.
describe("vTypeCheck VS Code Extension", () => {
  let workbench: Workbench;

  before(async () => {
    workbench = await browser.getWorkbench();
    process.env.E2E_TEST_ID = "0";
  });

  it("test 1: should be able to load VS Code", async () => {
    await updateTestID();
    expect(await workbench.getTitleBar().getTitle()).toBe(
      "[Extension Development Host] vcastTutorial - Visual Studio Code"
    );
  });

  it("should not suggest updating VS Code when the installation has no MCP servers", async () => {
    await updateTestID();

    await activateExtension();

    expect(await getNotificationMessages()).not.toContain(mcpUpdateHint);
  });
});
