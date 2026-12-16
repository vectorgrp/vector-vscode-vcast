import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { Key } from "webdriverio";
import { TIMEOUT } from "./vcast_utils";

export const mcpUpdateHint =
  "This VectorCAST installation includes MCP servers. Update VS Code to 1.101 or newer to use them in chat automatically.";

const workspaceSettingsPath = path.join(
  __dirname,
  "..",
  "vcastTutorial",
  ".vscode",
  "settings.json"
);
const installationSetting =
  "vectorcastTestExplorer.vectorcastInstallationLocation";

/**
 * The VectorCAST releases we test with do not ship the MCP servers, so we
 * build an installation that has them: a folder that links to everything in
 * the real installation and adds the given server executables next to clicast.
 * @param serverNames Names of the MCP server executables to add.
 * @returns Path to the installation folder.
 */
export function createInstallationWithMcpServers(
  serverNames: string[]
): string {
  const realInstallation = process.env.VECTORCAST_DIR;
  if (!realInstallation) {
    throw new Error("VECTORCAST_DIR is not set");
  }

  const installation = fs.mkdtempSync(path.join(os.tmpdir(), "vcast-mcp-"));
  for (const entry of fs.readdirSync(realInstallation)) {
    fs.symlinkSync(
      path.join(realInstallation, entry),
      path.join(installation, entry)
    );
  }

  const extension = process.platform === "win32" ? ".exe" : "";
  for (const serverName of serverNames) {
    fs.writeFileSync(
      path.join(installation, serverName + extension),
      "#!/bin/sh\nexit 0\n",
      { mode: 0o755 }
    );
  }

  return installation;
}

/**
 * Points the extension to the given VectorCAST installation, by setting the
 * installation location in the settings of the test workspace.
 * @param installation Path to the installation, undefined removes the setting.
 */
export function setInstallationLocation(installation: string | undefined) {
  const settings = JSON.parse(fs.readFileSync(workspaceSettingsPath, "utf8"));
  if (installation) {
    settings[installationSetting] = installation;
  } else {
    delete settings[installationSetting];
  }

  fs.writeFileSync(workspaceSettingsPath, JSON.stringify(settings));
}

/**
 * Activates the extension with the "VectorCAST Test Explorer: Configure"
 * command and waits until it has set up the test explorer.
 *
 * The extension looks for the MCP servers at the very start of its activation,
 * so everything it has to say about them is on screen once this returns.
 */
export async function activateExtension() {
  await browser.keys([Key.Control, Key.Shift, "p"]);
  // Typing "vector" brings up the Configure command, Enter runs it
  for (const character of "vector") {
    await browser.keys(character);
  }

  await browser.keys(Key.Enter);

  const workbench = await browser.getWorkbench();
  const activityBar = workbench.getActivityBar();
  await browser.waitUntil(
    async () => (await activityBar.getViewControl("Testing")) !== undefined,
    {
      timeout: TIMEOUT,
      timeoutMsg: "The extension did not set up the test explorer",
    }
  );
}

/**
 * Reloads the VS Code window, which starts the extension host again. The
 * extension is not active afterwards.
 */
export async function reloadWindow() {
  await browser.executeWorkbench((vscode) => {
    void vscode.commands.executeCommand("workbench.action.reloadWindow");
  });
  // The reload replaces the whole page, so there is no element to wait for
  await browser.pause(5000);
}

/**
 * Returns the messages of the notifications that VS Code currently shows.
 */
export async function getNotificationMessages(): Promise<string[]> {
  const workbench = await browser.getWorkbench();
  const messages: string[] = [];
  for (const notification of await workbench.getNotifications()) {
    messages.push(await notification.getMessage());
  }

  return messages;
}
