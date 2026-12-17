// Test/specs/vcast_mcp_servers.test.ts
import fs from "node:fs";
import process from "node:process";
import { type Workbench } from "wdio-vscode-service";
import {
  activateExtension,
  createInstallationWithMcpServers,
  isNotificationListed,
  mcpServerNames,
  reloadWindow,
  setInstallationLocation,
  TIMEOUT,
  updateTestID,
} from "../test_utils/vcast_utils";

const mcpUpdateHint =
  "This VectorCAST installation includes MCP servers. Update VS Code to 1.101 or newer to use them in chat automatically.";

// The e2e tests run on the oldest VS Code that the extension supports, which
// has no MCP API. There the extension cannot offer the MCP servers of the
// VectorCAST installation to the chat, it tells the user once to update
// instead. The extension decides that when it starts, so each case below
// starts it again, and the case without MCP servers comes first, before the
// hint has been shown. VectorCAST ships the MCP servers from 2027 on, so both
// cases use an installation built with or without them.
describe("vTypeCheck VS Code Extension", () => {
  let workbench: Workbench;
  let withoutServers: string;
  let withServers: string;

  before(async () => {
    workbench = await browser.getWorkbench();
    process.env.E2E_TEST_ID = "0";

    withoutServers = createInstallationWithMcpServers([]);
    withServers = createInstallationWithMcpServers(mcpServerNames);
    await setInstallationLocation(withoutServers);
  });

  after(async () => {
    // The setting cannot be removed here, setInstallationLocation needs
    // executeWorkbench, which gets no answer after a reload. The workspace is
    // made again for the next run.
    fs.rmSync(withoutServers, { recursive: true, force: true });
    fs.rmSync(withServers, { recursive: true, force: true });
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

    expect(await isNotificationListed(mcpUpdateHint)).toBe(false);
  });

  it("should suggest updating VS Code when the installation has MCP servers", async () => {
    await updateTestID();

    await setInstallationLocation(withServers);
    await reloadWindow();
    await activateExtension();

    await browser.waitUntil(async () => isNotificationListed(mcpUpdateHint), {
      timeout: TIMEOUT,
      interval: 2000,
      timeoutMsg: "The hint to update VS Code is missing",
    });
  });

  it("should not suggest updating VS Code a second time", async () => {
    await updateTestID();

    await reloadWindow();
    await activateExtension();

    expect(await isNotificationListed(mcpUpdateHint)).toBe(false);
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
