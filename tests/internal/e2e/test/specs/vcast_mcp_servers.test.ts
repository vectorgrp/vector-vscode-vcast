// Test/specs/vcast_mcp_servers.test.ts
import fs from "node:fs";
import process from "node:process";
import { type Workbench } from "wdio-vscode-service";
import { TIMEOUT, updateTestID } from "../test_utils/vcast_utils";
import {
  activateExtension,
  createInstallationWithMcpServers,
  getNotificationMessages,
  mcpUpdateHint,
  reloadWindow,
  setInstallationLocation,
} from "../test_utils/mcp_utils";

// The e2e tests run on the oldest VS Code that the extension supports, which
// has no MCP API. There the extension cannot offer the MCP servers of the
// VectorCAST installation to the chat, it tells the user to update instead.
describe("vTypeCheck VS Code Extension", () => {
  let workbench: Workbench;
  let installation: string;

  before(async () => {
    workbench = await browser.getWorkbench();
    process.env.E2E_TEST_ID = "0";

    installation = createInstallationWithMcpServers([
      "vcast-mcp-server",
      "reqs2x-mcp-server",
      "docs-mcp-server",
    ]);
    setInstallationLocation(installation);
  });

  after(async () => {
    setInstallationLocation(undefined);
    fs.rmSync(installation, { recursive: true, force: true });
  });

  it("test 1: should be able to load VS Code", async () => {
    await updateTestID();
    expect(await workbench.getTitleBar().getTitle()).toBe(
      "[Extension Development Host] vcastTutorial - Visual Studio Code"
    );
  });

  it("should suggest updating VS Code when the installation has MCP servers", async () => {
    await updateTestID();

    await activateExtension();

    await browser.waitUntil(
      async () => (await getNotificationMessages()).includes(mcpUpdateHint),
      { timeout: TIMEOUT, timeoutMsg: "The hint to update VS Code is missing" }
    );
  });

  it("should not suggest updating VS Code a second time", async () => {
    await updateTestID();

    await (await workbench.openNotificationsCenter()).clearAllNotifications();
    await reloadWindow();
    await activateExtension();

    expect(await getNotificationMessages()).not.toContain(mcpUpdateHint);
  });

  it("should still start the extension on a VS Code without the MCP API", async () => {
    await updateTestID();

    workbench = await browser.getWorkbench();
    const outputView = await workbench.getBottomBar().openOutputView();
    await browser.waitUntil(
      async () =>
        (await outputView.getChannelNames())
          .toString()
          .includes("VectorCAST Test Explorer"),
      { timeout: TIMEOUT }
    );
  });
});
