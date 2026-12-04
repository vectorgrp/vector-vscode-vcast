// Only using global-agent and GlobalDispatcher
// if running on vistr server
import path from "node:path";
import { URL } from "node:url";
import { exec, execSync, spawn } from "node:child_process";
import {
  mkdir,
  readdir,
  readFile,
  readlink,
  rm,
  writeFile,
} from "node:fs/promises";
import { request } from "node:http";
import { promisify } from "node:util";
import {
  type ProxyTypes,
  type ProxyObject,
} from "@wdio/types/build/Capabilities";
import {
  getGlobalDispatcher,
  setGlobalDispatcher,
  Dispatcher,
  ProxyAgent,
} from "undici";
import { bootstrap } from "global-agent";
import type { Options } from "@wdio/types";
import capabilitiesJson from "./capabilityConfig.json";
import { getSpecs } from "./specs_config";
import {
  checkForServerRunnability,
  getToolVersion,
} from "../../../unit/getToolversion";

const noProxyRules = (process.env.no_proxy ?? "")
  .split(",")
  .map((rule) => rule.trim());
if (
  process.env.RUNNING_ON_SERVER === "True" ||
  process.env.GITHUB_ACTIONS === "true"
) {
  bootstrap();
  const proxyAgents = Object.fromEntries(
    ["http", "https"].map((protocol) => {
      const uri = process.env[`${protocol}_proxy`];
      if (uri) {
        return [`${protocol}:`, new ProxyAgent(uri)];
      }

      return [];
    })
  );
  const defaultDispatcher = getGlobalDispatcher();

  setGlobalDispatcher(
    new (class extends Dispatcher {
      dispatch(options, handler) {
        if (options.origin) {
          const { host, protocol } =
            typeof options.origin === "string"
              ? new URL(options.origin)
              : options.origin;
          if (
            !noProxyRules.some((rule) =>
              rule.startsWith(process.env.INIT_CWD)
                ? host.endsWith(rule)
                : host === rule
            )
          ) {
            const proxyAgent = proxyAgents[protocol];
            if (proxyAgent) {
              proxyAgent.dispatch(options, handler);
            }
          }
        }

        return defaultDispatcher.dispatch(options, handler);
      }
    })()
  );
}

const proxyType: ProxyTypes = "manual";
const proxyObject: ProxyObject = {
  proxyType,
  ftpProxy: process.env.http_proxy,
  httpProxy: process.env.http_proxy,
  noProxy: noProxyRules,
};
const groupName =
  process.env.RUN_BY_GROUP === "True" ? process.env.RUN_GROUP_NAME : null;

// Every spec starts with these two tests, which only bring up VS Code and the
// extension. On the CI runners VS Code sometimes stalls there, and without a
// limit of their own the test sits until the 20 minute mocha timeout. Their
// waits are bounded by TIMEOUT (240 s) each, so 5 minutes is enough for a
// start-up that is going to finish.
const START_UP_TESTS = new Set([
  "test 1: should be able to load VS Code",
  "should activate vcastAdapter",
]);
const START_UP_TIMEOUT = 300_000;

// On the CI runners VS Code sometimes stops responding or loses its window,
// so far always while it starts up for a spec. To find out why, this prints
// what the runner looks like before each spec starts and when a test fails:
// the load of the host, the shared memory Chromium draws on (/dev/shm, small
// in a container unless it is sized), the memory, the five busiest processes
// and every process of VS Code, VectorCAST and Reqs2X (before a spec starts
// those are left over from the spec before). For the tools the whole command
// follows, which tells the call one of them is waiting in.
const TOOL_PROCESSES =
  "clicast|vpython|manage|atg|reqs2|code2reqs|tests2check|llm2check";
function printRunnerState(when: string) {
  if (process.platform === "win32") {
    return;
  }
  try {
    // The title of a test is part of `when`, so it stays out of the command:
    // a quote in it would end up as shell syntax.
    console.log(
      `Runner state ${when}: ` +
        execSync(
          'echo "load average ($(nproc) CPUs) $(cat /proc/loadavg)"; ' +
            "df -m /dev/shm | tail -n 1; free -m | sed -n 2p; " +
            "ps -eo pid,ppid,stat,etime,pcpu,pmem,comm --sort=-pcpu | " +
            `awk 'NR <= 6 || $7 ~ /^(code|chromedriver|Xvfb|python|${TOOL_PROCESSES})/'; ` +
            "ps -eo pid,args | " +
            `awk '{ n = split($2, name, "/") } name[n] ~ /^(${TOOL_PROCESSES})/' | ` +
            "cut -c1-240",
          { encoding: "utf8", timeout: 10_000 }
        ).trimEnd()
    );
  } catch (error) {
    console.log(`Could not read the state of the runner: ${error}`);
  }
}

// The WebDriver commands of the running test: how often each one was sent and
// the last ones, printed when the test fails. A test that sits until its
// timeout while VS Code is alive is going round in a loop, and this shows
// which one.
const commandCounts = new Map<string, number>();
const lastCommands: Array<{ time: string; text: string; times: number }> = [];
const LAST_COMMANDS = 40;
// Only selectors are printed. Other arguments can be text that is typed in,
// an API key for one.
const SELECTOR_COMMANDS = new Set([
  "$",
  "$$",
  "findElement",
  "findElements",
  "findElementFromElement",
  "findElementsFromElement",
]);

function recordCommand(commandName: string, args: unknown[], error?: Error) {
  commandCounts.set(commandName, (commandCounts.get(commandName) ?? 0) + 1);
  const selector = SELECTOR_COMMANDS.has(commandName)
    ? ` ${JSON.stringify(args)?.slice(0, 120)}`
    : "";
  const failure = error
    ? ` -> ${String(error.message).split("\n")[0].slice(0, 160)}`
    : "";
  const text = `${commandName}${selector}${failure}`;
  const last = lastCommands.at(-1);
  if (last?.text === text) {
    last.times++;
    return;
  }
  lastCommands.push({
    time: new Date().toISOString().slice(11, 23),
    text,
    times: 1,
  });
  if (lastCommands.length > LAST_COMMANDS) {
    lastCommands.shift();
  }
}

// What the VS Code window shows when a test fails: whether it has the focus,
// what is focused, and any quick input, dialog or notification that is open.
// Text typed into fields is not part of it.
async function printWorkbenchState() {
  try {
    const state = await browser.execute(() => {
      const text = (element: Element | null) =>
        (element?.textContent ?? "").trim().slice(0, 200);
      const shown = (selector: string) =>
        Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
          (element) => element.offsetParent !== null
        );
      const active = document.activeElement;
      return {
        title: document.title,
        hasFocus: document.hasFocus(),
        visibility: document.visibilityState,
        activeElement: active
          ? `${active.tagName} class="${active.className}" aria-label="${
              active.getAttribute("aria-label") ?? ""
            }"`.slice(0, 200)
          : "none",
        quickInput: shown(".quick-input-widget").map(text),
        dialogs: shown(".monaco-dialog-box").map(text),
        // Both the ones popping up and the ones in the notification center.
        notifications: shown(".notification-list-item").map(text),
        // An operation still under way whose notification was closed shows
        // its progress here.
        statusBar: shown(".statusbar-item")
          .map(text)
          .filter((item) => item.length > 0),
        selectBoxes: Array.from(document.querySelectorAll("select")).map(
          (select) =>
            `title="${select.title}" options=${select.options.length} shown=${
              select.offsetParent !== null
            }`
        ),
      };
    });
    console.log(`Workbench state: ${JSON.stringify(state, null, 2)}`);

    // A notification that popped up and was not answered disappears after a
    // few seconds, but stays in the notification center, and an extension that
    // asked a question with it keeps waiting. Opening the center lists those,
    // and puts them on the screenshot that is taken next.
    await browser.executeWorkbench(async (vscode) => {
      await vscode.commands.executeCommand("notifications.showList");
    });
    await browser.pause(500);
    const waiting = await browser.execute(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          ".notifications-center .notification-list-item"
        )
      ).map((item) => (item.textContent ?? "").trim().slice(0, 300))
    );
    console.log(
      `Notifications in the notification center: ${JSON.stringify(waiting, null, 2)}`
    );
  } catch (error) {
    console.log(`Could not read the workbench state: ${error}`);
  }
}

// What the extension did before a test failed. VS Code keeps every output
// channel of an extension as a file in its log folder. The extension's own
// channel lists each command it ran (verbose logging is on for the tests), and
// the Reqs2X channel holds what the Reqs2X tools printed. The output view is
// not read for this: it only shows the channel that is selected. The log of
// the extension host is in the same folder, and the log of the data server,
// when it runs, is in the workspace.
const OUTPUT_CHANNEL_LINES = 80;
const lastLines = (text: string, secrets: string[]) => {
  let shownText = text;
  for (const secret of secrets) {
    shownText = shownText.split(secret).join("***");
  }
  const lines = shownText.trimEnd().split("\n");
  return (
    `${lines.length} lines, the last ones:\n` +
    lines
      .slice(-OUTPUT_CHANNEL_LINES)
      .map((line) => line.slice(0, 300))
      .join("\n")
  );
};
async function printOutputChannels() {
  // The credentials of the LLM provider must not get into the log.
  const secrets = [
    process.env.OPENAI_API_KEY,
    process.env.AZURE_BASE_URL,
  ].filter((secret) => secret && secret.length > 4);
  try {
    const serverLog = await readFile(
      path.join(__dirname, "vcastTutorial", "vcastDataServer.log"),
      "utf8"
    );
    console.log(`Log of the data server, ${lastLines(serverLog, secrets)}`);
  } catch {
    // The data server did not run.
  }
  try {
    const chromeOptions = (
      browser.requestedCapabilities as Record<string, { args?: string[] }>
    )["goog:chromeOptions"];
    const userDataDirOption = "--user-data-dir=";
    const userDataDir = chromeOptions?.args
      ?.find((argument) => argument.startsWith(userDataDirOption))
      ?.slice(userDataDirOption.length);
    if (!userDataDir) {
      console.log("Could not find the log folder of VS Code");
      return;
    }
    const logDir = path.join(userDataDir, "logs");
    const sessions = await readdir(logDir);
    // Everything is read first and printed afterwards, in a fixed order.
    const logs = await Promise.all(
      sessions.map(async (session) => {
        const extensionHostDir = path.join(
          logDir,
          session,
          "window1",
          "exthost"
        );
        // An error that an extension did not handle is written here.
        const hostLog = await readFile(
          path.join(extensionHostDir, "exthost.log"),
          "utf8"
        ).catch(() => "");
        const folders = await readdir(extensionHostDir);
        const channels = await Promise.all(
          folders
            .filter((folder) => folder.startsWith("output_logging_"))
            .map(async (folder) => {
              const files = await readdir(path.join(extensionHostDir, folder));
              return Promise.all(
                files
                  .filter((file) => file.includes("VectorCAST"))
                  .map(async (file) => ({
                    file,
                    text: await readFile(
                      path.join(extensionHostDir, folder, file),
                      "utf8"
                    ),
                  }))
              );
            })
        );
        return { hostLog, channels: channels.flat() };
      })
    );
    for (const { hostLog, channels } of logs) {
      // The indented lines are a list of the built-in extensions.
      const shownLog = hostLog
        .split("\n")
        .filter((line) => !line.startsWith("\t"))
        .join("\n");
      console.log(`Log of the extension host, ${lastLines(shownLog, secrets)}`);
      for (const { file, text } of channels) {
        console.log(`Output channel "${file}", ${lastLines(text, secrets)}`);
      }
    }
  } catch (error) {
    console.log(`Could not read the output channels: ${error}`);
  }
}

// What the extension is waiting for when a test fails. The extension runs in
// VS Code's extension host, a Node process, and so does a function given to
// executeWorkbench. It lists what that process has open: a request to the
// data server that got no answer is a socket to the server's port, a tool
// that did not return is a child process. A data server that is stuck in a
// request does not answer a ping either, and on Linux the connections of its
// port tell whether one waits to be accepted or to be read, and who holds it.
const TCP_STATES = [
  "",
  "established",
  "connecting",
  "connecting",
  "closing",
  "closing",
  "closed",
  "closed",
  "closed by the other side",
  "closing",
  "listening",
  "closing",
];

async function printWaitingState() {
  // The credentials of the LLM provider must not get into the log.
  const secrets = [
    process.env.OPENAI_API_KEY,
    process.env.AZURE_BASE_URL,
  ].filter((secret) => secret && secret.length > 4);
  try {
    const host = await browser.executeWorkbench((vscode) => {
      type Handle = {
        constructor?: { name?: string };
        remoteAddress?: string;
        remotePort?: number;
        localPort?: number;
        bytesWritten?: number;
        bytesRead?: number;
        pid?: number;
        spawnargs?: string[];
      };
      const node = process as unknown as {
        _getActiveHandles(): Handle[];
        getActiveResourcesInfo?(): string[];
      };
      const describe = (handle: Handle) => {
        const kind = handle?.constructor?.name ?? typeof handle;
        if (handle?.remotePort) {
          return (
            `${kind} to ${handle.remoteAddress}:${handle.remotePort} ` +
            `from port ${handle.localPort}, ${handle.bytesWritten} bytes ` +
            `sent, ${handle.bytesRead} received`
          );
        }
        if (handle?.spawnargs) {
          return `${kind} ${handle.pid}: ${handle.spawnargs.join(" ")}`.slice(
            0,
            240
          );
        }
        return kind;
      };
      return {
        activeEditor:
          vscode.window.activeTextEditor?.document.uri.toString() ?? "none",
        handles: node._getActiveHandles().map(describe),
        // Everything that keeps the process busy, timers and file and
        // network requests under way included.
        resources: node.getActiveResourcesInfo?.() ?? [],
      };
    });
    const counted = (items: string[]) =>
      [...new Set(items)].map(
        (item) => `${items.filter((other) => other === item).length} x ${item}`
      );
    let handles = counted(host.handles).join("\n  ");
    for (const secret of secrets) {
      handles = handles.split(secret).join("***");
    }
    console.log(
      `Extension host: active editor ${host.activeEditor}, active ` +
        `resources: ${counted(host.resources).join(", ")}, open handles:\n` +
        `  ${handles}`
    );
  } catch (error) {
    console.log(`Could not read the state of the extension host: ${error}`);
  }

  let port: number;
  try {
    const serverLog = await readFile(
      path.join(__dirname, "vcastTutorial", "vcastDataServer.log"),
      "utf8"
    );
    port = Number(/port: (\d+)/.exec(serverLog)?.[1]);
  } catch {
    // The data server did not run.
    return;
  }
  if (!port) {
    return;
  }
  const started = Date.now();
  const answer = await new Promise<string>((resolve) => {
    const ping = request(
      { host: "127.0.0.1", port, path: "/ping", method: "POST", timeout: 5000 },
      (response) => {
        response.resume();
        response.on("end", () =>
          resolve(`answered a ping after ${Date.now() - started} ms`)
        );
      }
    );
    ping.on("timeout", () => {
      ping.destroy();
      resolve("did not answer a ping within 5 seconds");
    });
    ping.on("error", (error) => resolve(`could not be reached: ${error}`));
    ping.end();
  });
  console.log(`Data server on port ${port} ${answer}`);

  if (process.platform !== "linux") {
    return;
  }
  try {
    const pids = (await readdir("/proc")).filter((name) => /^\d+$/.test(name));
    // The sockets each process holds, as [socket, "pid name"].
    const sockets = await Promise.all(
      pids.map(async (pid): Promise<Array<[string, string]>> => {
        try {
          const command = await readFile(`/proc/${pid}/cmdline`, "utf8");
          const owner = `${pid} ${path.basename(command.split("\0")[0])}`;
          const descriptors = await readdir(`/proc/${pid}/fd`);
          const targets = await Promise.all(
            descriptors.map((descriptor) =>
              readlink(`/proc/${pid}/fd/${descriptor}`).catch(() => "")
            )
          );
          return targets
            .filter((target) => target.startsWith("socket:"))
            .map((target) => [target, owner]);
        } catch {
          // The process has ended, or it is not ours to look into.
          return [];
        }
      })
    );
    const socketOwners = new Map<string, string>(sockets.flat());
    const portInHex = port.toString(16).toUpperCase().padStart(4, "0");
    const portOf = (address: string) =>
      Number.parseInt(address.split(":")[1], 16);
    const tables = await Promise.all(
      ["/proc/net/tcp", "/proc/net/tcp6"].map((table) =>
        readFile(table, "utf8").catch(() => "")
      )
    );
    for (const row of tables.flatMap((table) => table.split("\n").slice(1))) {
      const [, local, remote, state, queues, , , , , inode] = row
        .trim()
        .split(/\s+/);
      const stateName = TCP_STATES[Number.parseInt(state, 16)] ?? state;
      if (
        stateName === "closed" ||
        !(local?.endsWith(`:${portInHex}`) || remote?.endsWith(`:${portInHex}`))
      ) {
        continue;
      }
      // The receive queue of the listening one counts the connections that
      // wait to be accepted, the one of the others the bytes not read yet.
      const holder = socketOwners.get(`socket:[${inode}]`) ?? "no process";
      console.log(
        `Connection of port ${portOf(local)} with port ${portOf(remote)}: ` +
          `${stateName}, send and receive queue ${queues}, held by ${holder}`
      );
    }
  } catch (error) {
    console.log(`Could not read the state of the data server: ${error}`);
  }
}

function printCommands() {
  const counts = [...commandCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => `${name}: ${count}`)
    .join(", ");
  console.log(`WebDriver commands of the failed test: ${counts}`);
  console.log(
    `The last ones:\n${lastCommands
      .map(
        ({ time, text, times }) =>
          `${time} ${text}${times > 1 ? ` (x${times})` : ""}`
      )
      .join("\n")}`
  );
}

// Fixes a defect of webdriverio 8.21.0 in the installed package, before the
// first spec starts. It does nothing when the fix is already in place.
//
// The defect: all elements that one `$$` call returns share the object that
// holds their commands, and creating an element wraps every command in it once
// more. The n-th element of a list so ends up with n retry layers around each
// command. When such an element has gone stale (VS Code rebuilt the list), each
// layer looks the element up again and retries, and the retry of the protocol
// command still carries the old element id. Reading one attribute then takes
// 2^n look-ups: 30 ms for the first element of a list, 30 s for the tenth and
// hours for the seventeenth.
//
// That is what stalled e2e jobs at random: wdio-vscode-service reads the output
// channels and the rows of a tree through `$$`, and VS Code rebuilds those
// lists whenever a channel is added or the tree is refreshed. A test that was
// reading the list at that moment sat until its timeout, most often in "should
// activate vcastAdapter" of a spec that starts with an environment in the
// workspace, where the extension adds its channels while the test reads them.
//
// The fix gives every element of a list its own copy of the command
// descriptors, so each command is wrapped once, as for an element from `$`.
async function fixStaleElementRetries() {
  const packageDir = path.join(__dirname, "..", "node_modules", "webdriverio");
  const file = path.join(packageDir, "build", "utils", "getElementObject.js");
  const marker = "// fixed by fixStaleElementRetries in wdio.conf.ts";
  const original = /^ {8}\}, propertiesObject\);$/m;
  const fixed =
    "        }, Object.fromEntries(Object.entries(propertiesObject).map(" +
    `([name, descriptor]) => [name, { ...descriptor }]))); ${marker}`;

  // Without the fix the tests stall at random again, so the run is stopped
  // here. An error thrown from onPrepare would only be written to
  // trace/wdio.log and the tests would start anyway.
  const stopRun = (reason: string): never => {
    console.error(`fixStaleElementRetries: ${reason}`);
    process.exit(1);
  };

  let source: string;
  let version: string;
  try {
    source = await readFile(file, "utf8");
    version = JSON.parse(
      await readFile(path.join(packageDir, "package.json"), "utf8")
    ).version;
  } catch (error) {
    return stopRun(`cannot read the installed webdriverio: ${error}`);
  }
  if (source.includes(marker)) {
    return;
  }
  if (!original.test(source)) {
    return stopRun(
      `webdriverio ${version} does not have the code this fix is written for ` +
        "(8.21.0). Check whether the elements of a `$$` result still share " +
        "their command descriptors (getElements in " +
        "build/utils/getElementObject.js) and adapt or remove the fix."
    );
  }
  await writeFile(file, source.replace(original, fixed));
  console.log(`Fixed the stale element retries of webdriverio ${version}`);
}

export const config: Options.Testrunner = {
  //
  // ====================
  // Runner Configuration
  // ====================
  //
  //
  // =====================
  // ts-node Configurations
  // =====================
  //
  // You can write tests using TypeScript to get autocompletion and type safety.
  // You will need typescript and ts-node installed as devDependencies.
  // WebdriverIO will automatically detect if these dependencies are installed
  // and will compile your config and tests for you.
  // If you need to configure how ts-node runs please use the
  // environment variables for ts-node or use wdio config"s autoCompileOpts section.
  //
  automationProtocol: "webdriver",
  headless: true,
  autoCompileOpts: {
    autoCompile: true,
    // See https://github.com/TypeStrong/ts-node#cli-and-programmatic-options
    // for all available options
    tsNodeOpts: {
      transpileOnly: true,
      project: "test/tsconfig.json",
    },
    // Tsconfig-paths is only used if "tsConfigPathsOpts" are provided, if you
    // do please make sure "tsconfig-paths" is installed as dependency
    // tsConfigPathsOpts: {
    //     baseUrl: "./"
    // }
  },
  //
  // ==================
  // Specify Test Files
  // ==================
  // Define which test specs should run. The pattern is relative to the directory
  // from which `wdio` was called.
  //
  // The specs are defined as an array of spec files (optionally using wildcards
  // that will be expanded). The test for each spec file will be run in a separate
  // worker process. In order to have a group of spec files run in the same worker
  // process simply enclose them in an array within the specs array.
  //
  // If you are calling `wdio` from an NPM script (see https://docs.npmjs.com/cli/run-script),
  // then the current working directory is where your `package.json` resides, so `wdio`
  // will be called from there.
  //
  specs: getSpecs(
    process.env.USE_VCAST_24 === "True",
    groupName,
    process.env.USE_VCAST_25 === "True",
    process.env.USE_VCAST_27 === "True"
  ),
  // Patterns to exclude.
  // exclude:
  //
  // ============
  // Capabilities
  // ============
  // Define your capabilities here. WebdriverIO can run multiple capabilities at the same
  // time. Depending on the number of capabilities, WebdriverIO launches several test
  // sessions. Within your capabilities you can overwrite the spec and exclude options in
  // order to group specific specs to a specific capability.
  //
  // First, you can define how many instances should be started at the same time. Let"s
  // say you have 3 different capabilities (Chrome, Firefox, and Safari) and you have
  // set maxInstances to 1; wdio will spawn 3 processes. Therefore, if you have 10 spec
  // files and you set maxInstances to 10, all spec files will get tested at the same time
  // and 30 processes will get spawned. The property handles how many capabilities
  // from the same test should run tests.
  //

  maxInstances: 1,
  outputDir: "./trace",
  //
  // If you have trouble getting all important capabilities together, check out the
  // Sauce Labs platform configurator - a great tool to configure your capabilities:
  // https://saucelabs.com/platform/platform-configurator
  //
  capabilities: [
    {
      // MaxInstances can get overwritten per capability. So if you have an in-house Selenium
      // grid with only 5 firefox instances available you can make sure that not more than
      // 5 instances get started at a time.
      maxInstances: capabilitiesJson.maxInstances,
      browserName: capabilitiesJson.browserName,
      proxy: proxyObject,
      browserVersion: capabilitiesJson.browserVersion,
      acceptInsecureCerts: capabilitiesJson.acceptInsecureCerts,
      "wdio:vscodeOptions": {
        extensionPath: path.join(__dirname, "extension"),
        workspacePath: path.join(__dirname, "vcastTutorial"),
        vscodeArgs: {
          disableExtensions: true,
          "local-history.enabled":
            capabilitiesJson["wdio:vscodeOptions"].vscodeArgs[
              "local-history.enabled"
            ],
        },
        verboseLogging: capabilitiesJson["wdio:vscodeOptions"].verboseLogging,
        userSettings: {
          "editor.fontSize":
            capabilitiesJson["wdio:vscodeOptions"].userSettings[
              "editor.fontSize"
            ],
          "terminal.integrated.fontSize":
            capabilitiesJson["wdio:vscodeOptions"].userSettings[
              "terminal.integrated.fontSize"
            ],
          "window.zoomLevel":
            capabilitiesJson["wdio:vscodeOptions"].userSettings[
              "window.zoomLevel"
            ],
        },
        vscodeProxyOptions: {
          enable:
            capabilitiesJson["wdio:vscodeOptions"].vscodeProxyOptions.enable,
          port: capabilitiesJson["wdio:vscodeOptions"].vscodeProxyOptions.port,
          connectionTimeout:
            capabilitiesJson["wdio:vscodeOptions"].vscodeProxyOptions
              .connectionTimeout,
          commandTimeout:
            capabilitiesJson["wdio:vscodeOptions"].vscodeProxyOptions
              .commandTimeout,
        },
      },
    },
  ],
  //
  // ===================
  // Test Configurations
  // ===================
  // Define all options that are relevant for the WebdriverIO instance here
  //
  // Level of logging verbosity: trace | debug | info | warn | error | silent
  logLevel: "error",
  //
  // Set specific log levels per logger
  // loggers:
  // - webdriver, webdriverio
  // - @wdio/browserstack-service, @wdio/devtools-service, @wdio/sauce-service
  // - @wdio/mocha-framework, @wdio/jasmine-framework
  // - @wdio/local-runner
  // - @wdio/sumologic-reporter
  // - @wdio/cli, @wdio/config, @wdio/utils
  // Level of logging verbosity: trace | debug | info | warn | error | silent
  // logLevels: {
  //     webdriver: "info",
  //     "@wdio/appium-service": "info"
  // },
  //
  // If you only want to run your tests until a specific amount of tests have failed use
  // bail (default is 0 - don"t bail, run all tests).
  bail: 1,
  //
  // Set a base URL in order to shorten url command calls. If your `url` parameter starts
  // with `/`, the base url gets prepended, not including the path portion of your baseUrl.
  // If your `url` parameter starts without a scheme or `/` (like `some/path`), the base url
  // gets prepended directly.
  baseUrl: "http://localhost",
  //
  // Default timeout for all waitFor* commands.
  waitforTimeout: 30_000,
  //
  // Default timeout in milliseconds for request
  // if browser driver or grid doesn"t send response
  connectionRetryTimeout: 40_000,
  //
  // Default request retries count
  connectionRetryCount: 2,
  //
  // Test runner services
  // Services take over a specific job you don"t want to take care of. They enhance
  // your test setup with almost no effort. Unlike plugins, they don"t add new
  // commands. Instead, they hook themselves up into the test process.
  services: ["vscode"],
  // Framework you want to run your specs with.
  // The following are supported: Mocha, Jasmine, and Cucumber
  // see also: https://webdriver.io/docs/frameworks
  //
  // Make sure you have the wdio adapter package for the specific framework installed
  // before running any tests.
  framework: "mocha",
  //
  // The number of times to retry the entire specfile when it fails as a whole
  // specFileRetries: 1,
  //
  // Delay in seconds between the spec file retry attempts
  // specFileRetriesDelay: 0,
  //
  // Whether or not retried specfiles should be retried immediately or deferred to the end of the queue
  // specFileRetriesDeferred: false,
  //
  // Test reporter for stdout.
  // The only one supported by default is "dot"
  // see also: https://webdriver.io/docs/dot-reporter
  reporters: [
    "spec",
    [
      "junit",
      {
        outputDir: "test_results",
        outputFileFormat(options) {
          // Optional
          return `results-${options.cid}.xml`;
        },
      },
    ],
  ],

  //
  // Options to be passed to Mocha.
  // See the full list at http://mochajs.org/
  mochaOpts: {
    ui: "bdd",
    timeout: 1_200_000,
    bail: true,
  },
  //
  // =====
  // Hooks
  // =====
  // WebdriverIO provides several hooks you can use to interfere with the test process in order to enhance
  // it and to build services around it. You can either apply a single function or an array of
  // methods to it. If one of them returns with a promise, WebdriverIO will wait until that promise got
  // resolved to continue.
  /**
   * Gets executed once before all workers get launched.
   * @param {Object} config wdio configuration object
   * @param {Array.<Object>} capabilities list of capabilities details
   */
  async onPrepare(config, capabilities) {
    await fixStaleElementRetries();

    let vectorcastDir: string;
    let clicastExecutablePath: string;
    let groupUsesDataServer = false;
    let testInputEnvPath: string;
    let codedTestsPath: string;
    // Populated with the Ada tutorial sources (manager.adb, database.adb, ...)
    // so the Ada e2e spec can create an environment from them.
    let testInputAdaPath: string;

    const promisifiedExec = promisify(exec);

    const initialWorkdir = process.env.INIT_CWD;
    await setupTestEnvironment(initialWorkdir);

    // Lookup table for our environment variables and corresponding actions.
    // Each ENV flags a different test because it needs to be build differently.
    const envActions = new Map([
      ["BUILD_MULTIPLE_ENVS", async () => await setupMultipleEnvironments()],
      [
        "SWITCH_ENV_AT_THE_END",
        async () => await buildEnvsWithSpecificReleases(initialWorkdir),
      ],
      [
        "IMPORT_CODED_TEST_IN_TST",
        async () => await buildEnvsWithSpecificReleases(initialWorkdir),
      ],
      ["MANAGE_TEST", async () => await testManage(initialWorkdir)],
    ]);

    // Determine the environment key
    const envKey = Array.from(envActions.keys()).find(
      (env) => process.env[env]
    );

    if (envKey) {
      // Execute the corresponding function if an environment variable is found
      await envActions.get(envKey)();
    } else {
      // Default case if no matching environment variable is found
      await setupSingleEnvironment(initialWorkdir);
    }

    const extensionUnderTest = path.join(initialWorkdir, "test", "extension");
    await mkdir(extensionUnderTest, { recursive: true });

    const repoRoot = path.join(".", "..", "..", "..");
    const foldersToCopy = [
      "images",
      "out",
      "python",
      "resources",
      "supportFiles",
      "syntax",
    ];

    if (process.platform == "win32") {
      foldersToCopy.forEach(async (folderName) => {
        const folderPath = path.join(repoRoot, folderName);
        await executeCommand(
          `xcopy /s /i /y ${folderPath} ${path.join(
            extensionUnderTest,
            folderName
          )} > NUL 2> NUL`
        );
        await executeCommand(
          `copy /y ${path.join(repoRoot, "package.json")} ${extensionUnderTest}`
        );
      });
    } else {
      foldersToCopy.forEach(async (folderName) => {
        const folderPath = path.join(repoRoot, folderName);
        await executeCommand(`cp -r ${folderPath} ${extensionUnderTest}`);
      });
      await executeCommand(
        `cp ${path.join(repoRoot, "package.json")} ${extensionUnderTest}`
      );
    }

    /**
     * ================================================================================================
     *                           INDIVIDUAL ENVIRONMENT SETUPS
     * ================================================================================================
     */

    async function testManage(initialWorkdir: string) {
      const testInputManage = path.join(initialWorkdir, "test", "manage");
      const build_demo = `cd ${testInputManage} && ./demo_build.sh`;
      await executeCommand(build_demo);
      await checkVPython();
      clicastExecutablePath = await checkClicast();
      process.env.CLICAST_PATH = clicastExecutablePath;

      await prepareConfig(initialWorkdir, clicastExecutablePath);
      await executeRGWCommands(testInputManage);
      const destFolder = path.join(initialWorkdir, "test", "vcastTutorial");
      if (process.platform === "win32") {
        await executeCommand(
          `xcopy /s /i /y ${testInputManage} ${destFolder} > NUL 2> NUL`
        );
      } else {
        await executeCommand(
          `cp -r ${path.join(testInputManage, "*")} ${destFolder}`
        );
      }

      // Whether the group runs with the data server is a setting, and a
      // setting has to be in the workspace to take effect. prepareConfig writes
      // the settings next to the inputs of the other groups, which are not
      // copied here. Verbose logging is left out on purpose: the manage specs
      // wait for lines in the output view, which only holds the lines it
      // shows, and the additional lines scroll those out before a test looks.
      const settingsFolder = path.join(destFolder, ".vscode");
      await mkdir(settingsFolder, { recursive: true });
      await writeFile(
        path.join(settingsFolder, "settings.json"),
        JSON.stringify({
          "vectorcastTestExplorer.useDataServer": groupUsesDataServer,
        })
      );
    }

    /**
     * Builds one env based on VECTORCAST_DIR.
     * Standard env build and used by most Spec groups.
     */
    async function setupSingleEnvironment(initialWorkdir: string) {
      const testInputVcastTutorial = path.join(
        initialWorkdir,
        "test",
        "test_input",
        "vcastTutorial"
      );

      // Standard setup when VECTORCAST_DIR is available
      if (process.env.VECTORCAST_DIR) {
        await checkVPython();
        clicastExecutablePath = await checkClicast();
        process.env.CLICAST_PATH = clicastExecutablePath;

        await prepareConfig(initialWorkdir, clicastExecutablePath);
        const createCFG = `cd ${testInputVcastTutorial} && clicast -lc template GNU_CPP_X`;
        await executeCommand(createCFG);
      } else {
        // Alternative setup for VECTORCAST_DIR_TEST_DUPLICATE
        const currentPath = process.env.PATH || "";
        const newPath = path.join(
          process.env.VECTORCAST_DIR_TEST_DUPLICATE || "",
          "vpython"
        );

        process.env.PATH = `${newPath}${path.delimiter}${currentPath}`;
        clicastExecutablePath = `${process.env.VECTORCAST_DIR_TEST_DUPLICATE}/clicast`;
        process.env.CLICAST_PATH = clicastExecutablePath;

        await prepareConfig(initialWorkdir, clicastExecutablePath);
        const createCFG = `cd ${testInputVcastTutorial} && ${process.env.VECTORCAST_DIR_TEST_DUPLICATE}/clicast -lc template GNU_CPP_X`;
        await executeCommand(createCFG);
      }

      // Execute RGW commands and copy necessary files
      if (!process.env.REQS2X_PCT_RELEASE) {
        await executeRGWCommands(testInputVcastTutorial);
      }
      await copyPathsToTestLocation(testInputVcastTutorial);

      const toolVersion = await getToolVersion(clicastExecutablePath.trimEnd());

      // Coded tests support only for >= vc24
      if (toolVersion >= 24) {
        const setCoded = `cd ${testInputVcastTutorial} && ${clicastExecutablePath.trimEnd()} -lc option VCAST_CODED_TESTS_SUPPORT TRUE`;
        await executeCommand(setCoded);
      }
    }

    /**
     * Builds VectorCAST environments using specific releases, then switches to the latest release.
     * Tests behavior when environments created with various releases are opened
     * using the newest release.
     * TARGET SPEC GROUP: coded_mock_different_env && import_coded_test
     */
    async function buildEnvsWithSpecificReleases(initialWorkdir: string) {
      // Setup environment with clicast and vpython
      await checkVPython();
      let clicastExecutablePath: string;

      const workspacePath = path.join(__dirname, "vcastTutorial");
      const testInputVcastTutorial = path.join(
        initialWorkdir,
        "test",
        "test_input",
        "vcastTutorial"
      );

      let vcastRoot = await getVcastRoot();
      const toolVersion = await getToolVersion();
      // Per major version: the release that builds the environment for
      // coded_mock_different_env, and the release that opens it in the end.
      // A major version without an entry (27 has a single release so far)
      // stays on the release under test; opening its environment with an
      // older major version fails.
      const releasesByVersion: Record<
        number,
        { buildWith: string; switchTo: string }
      > = {
        24: { buildWith: "2024sp1", switchTo: "2024sp4" },
        25: { buildWith: "2025sp0", switchTo: "2025sp1" },
        26: { buildWith: "2026sp1", switchTo: "2026sp1" },
      };
      const releases = releasesByVersion[toolVersion];

      // Look up what testing group called this function (coded_mock_different_env or import_coded_test) and
      // and set the required releases accordingly
      if (process.env.SWITCH_ENV_AT_THE_END && releases) {
        process.env.VECTORCAST_DIR = path.join(vcastRoot, releases.buildWith);

        // Because we remove release from path in the setup --> Add the old version to PATH
        const currentPath = process.env.PATH || "";
        const newPath = path.join(process.env.VECTORCAST_DIR || "", "vpython");
        process.env.PATH = `${newPath}${path.delimiter}${currentPath}`;
        clicastExecutablePath = `${process.env.VECTORCAST_DIR}/clicast`;
        process.env.CLICAST_PATH = clicastExecutablePath;
      } else {
        clicastExecutablePath = await checkClicast();
        process.env.CLICAST_PATH = clicastExecutablePath;
      }

      await prepareConfig(initialWorkdir, clicastExecutablePath);

      // Execute environment configuration and run RGW commands
      const createCFG = `cd ${testInputVcastTutorial} && ${process.env.VECTORCAST_DIR}/clicast -lc template GNU_CPP_X`;
      await executeCommand(createCFG);

      await executeRGWCommands(testInputVcastTutorial);
      await copyPathsToTestLocation(testInputVcastTutorial);

      // Define paths and content for the necessary test files
      const unitFileContent = `void foo (void){}`;
      const unitFile = path.join(workspacePath, "moo.cpp");
      const testsFile = path.join(workspacePath, "tests.cpp");
      const testENVFile = path.join(workspacePath, "TEST.env");
      const templateFile = path.join(workspacePath, "template.tst");

      const testENVContent = `ENVIRO.NEW
ENVIRO.NAME: TEST
ENVIRO.BASE_DIRECTORY: VCAST_SourceRoot=.
ENVIRO.STUB_BY_FUNCTION: moo
ENVIRO.WHITE_BOX: NO
ENVIRO.VCDB_FILENAME: 
ENVIRO.VCDB_CMD_VERB: 
ENVIRO.COVERAGE_TYPE: Statement+Branch
ENVIRO.INDUSTRY_MODE: Default
ENVIRO.ADDITIONAL_STUB: VCAST_ATG_FP_0
ENVIRO.ADDITIONAL_STUB: VCAST_ATG_FP_1
ENVIRO.LIBRARY_STUBS:  
ENVIRO.STUB: ALL_BY_PROTOTYPE
ENVIRO.NOT_SUPPORTED_TYPE: asdsadsa
ENVIRO.COMPILER: CC
ENVIRO.TYPE_HANDLED_DIRS_ALLOWED: 
ENVIRO.UNIT_APPENDIX_USER_CODE:
ENVIRO.UNIT_APPENDIX_USER_CODE_FILE:fp_update
int VCAST_ATG_FP_1(int);
ENVIRO.END_UNIT_APPENDIX_USER_CODE_FILE:
ENVIRO.END_UNIT_APPENDIX_USER_CODE:

ENVIRO.SEARCH_LIST: $(VCAST_SourceRoot)/
ENVIRO.END`;

      const testsCPP = `#include <vunit/vunit.h>
namespace {
class mooFixture : public ::vunit::Fixture {
protected:
void SetUp(void) override {
  // Set up code goes here.
}

void TearDown(void) override {
  // Tear down code goes here.
}
};
} // namespace

VTEST(mooTests, ExampleTestCase) {
VASSERT(true);
}`;

      const templateContent = `-- Test Case: tests
TEST.UNIT:moo
TEST.SUBPROGRAM:coded_tests_driver
TEST.NEW
TEST.NAME:tests
TEST.CODED_TESTS_FILE:./tests.cpp
TEST.END`;

      // Write template and test files to disk
      await writeFile(templateFile, templateContent.trim());
      await writeFile(unitFile, unitFileContent);
      await writeFile(testsFile, testsCPP);
      await writeFile(testENVFile, testENVContent);

      const deleteTESTEnv = `cd ${workspacePath} && rm -rf TEST`;
      const setCoded = `cd ${workspacePath} && ${process.env.VECTORCAST_DIR}/clicast -lc option VCAST_CODED_TESTS_SUPPORT TRUE`;
      const setEnviro = `cd ${workspacePath} && ${process.env.VECTORCAST_DIR}/enviroedg TEST.env`;
      const runTest = `cd ${workspacePath} && ${process.env.VECTORCAST_DIR}/clicast -e TEST test script run template.tst`;

      await executeCommand(deleteTESTEnv);
      await executeCommand(setCoded);
      await executeCommand(setEnviro);
      await executeCommand(runTest);

      if (releases) {
        process.env.VECTORCAST_DIR = path.join(vcastRoot, releases.switchTo);
      }
    }

    /**
     * Builds multiple envs for release 23 and release 24
     * TARGET SPEC GROUP: build_different_envs
     */
    async function setupMultipleEnvironments() {
      const vcastRoot = await getVcastRoot();

      const oldVersion = "2023sp0";

      // Total amount of envs to be build
      const totalEnvCount = 4;

      const placeholder = "%%REPLACE%%";
      const unit = "unit";

      const workspacePath = path.join(__dirname, "vcastTutorial");
      const envTemplate = path.join(workspacePath, "TEST.template");
      const unitFile = path.join(workspacePath, "unit.cpp");

      const envTemplateContent = `
ENVIRO.NEW
ENVIRO.NAME: ${placeholder}
ENVIRO.STUB_BY_FUNCTION: ${unit}
ENVIRO.WHITE_BOX: NO
ENVIRO.VCDB_FILENAME:
ENVIRO.COVERAGE_TYPE: NONE
ENVIRO.LIBRARY_STUBS:
ENVIRO.STUB: ALL_BY_PROTOTYPE
ENVIRO.COMPILER: CC
ENVIRO.SEARCH_LIST: .
ENVIRO.END
`;

      // Write template and cpp to file
      await writeFile(envTemplate, envTemplateContent.trim());
      const unitFileContent = "void foo(void) {}";
      await writeFile(unitFile, unitFileContent);

      // Create correct dir for the tests
      await mkdir(workspacePath, { recursive: true });
      let envName: string;

      // Create envs and copy them to workspacePath
      for (let i = 1; i <= totalEnvCount; i++) {
        // Env for release 24
        if (i % 2 === 0) {
          envName = `ENV_24_${i.toString().padStart(2, "0")}`;
        } else {
          // Env for release 23
          envName = `ENV_23_${i.toString().padStart(2, "0")}`;
        }

        const envFile = path.join(workspacePath, `${envName}.env`);
        const envContent = (await readFile(envTemplate))
          .toString()
          .replace(placeholder, envName);
        await writeFile(envFile, envContent);
      }

      // Initial build with the old version
      process.env.VCAST_FORCE_OVERWRITE_ENV_DIR = "1";
      process.env.VECTORCAST_DIR = path.join(vcastRoot, oldVersion);

      const createCFG = `cd ${workspacePath} && ${process.env.VECTORCAST_DIR}/clicast -lc template GNU_CPP_X`;
      await executeCommand(createCFG);

      // Build environments based on the iteration index
      for (let i = 1; i <= totalEnvCount; i++) {
        let envName: string;
        // Switch VectorCAST version based on iteration (build 1,3 --> release 23, 2,4 --> release 24)
        if (i % 2 === 0) {
          process.env.VECTORCAST_DIR = path.join(vcastRoot, "2024sp4");
          envName = `ENV_24_${i.toString().padStart(2, "0")}`;
          console.log(`Building ${envName} with ${process.env.VECTORCAST_DIR}`);
        } else {
          process.env.VECTORCAST_DIR = path.join(vcastRoot, oldVersion);
          envName = `ENV_23_${i.toString().padStart(2, "0")}`;
          console.log(`Building ${envName} with ${process.env.VECTORCAST_DIR}`);
        }

        const envFile = path.join(workspacePath, `${envName}.env`);
        const buildEnv = `cd ${workspacePath} && ${process.env.VECTORCAST_DIR}/clicast -lc environment script run ${envFile}`;

        await executeCommand(buildEnv);
      }

      process.env.VECTORCAST_DIR = path.join(vcastRoot, oldVersion);

      // Clean up VSCode settings
      const vscodeDir = path.join(workspacePath, ".vscode");
      await rm(vscodeDir, { recursive: true, force: true });
      await mkdir(vscodeDir, { recursive: true });
    }

    /**
     * ================================================================================================
     *                              ENVIRONMENT SETUP HELPERS
     * ================================================================================================
     */

    /**
     * Cleans up and sets up the test environment directories.
     *
     * @param {string} initialWorkdir - The base directory path where test directories are located.
     * @returns {Promise<void>} - A promise that resolves when all directory operations are complete.
     */
    async function setupTestEnvironment(initialWorkdir: string): Promise<void> {
      const testInputManage = path.join(initialWorkdir, "test", "manage");
      // In case the tests failed onWorkerEnd is not called and we need to delete the Manage folders and files here
      if (process.env.MANAGE_TEST) {
        if (process.platform == "win32") {
          // Delete folders Test and input
          await promisifiedExec(
            `rmdir /s /q "${path.join(testInputManage, "Test")}"`
          );
          await promisifiedExec(
            `rmdir /s /q "${path.join(testInputManage, "input")}"`
          );
          // Delete files Test.vcm and CCAST_.CFG
          await promisifiedExec(
            `del /q "${path.join(testInputManage, "Test.vcm")}"`
          );
          await promisifiedExec(
            `del /q "${path.join(testInputManage, "CCAST_.CFG")}"`
          );
          await promisifiedExec("taskkill -f -im code* > NUL 2> NUL");
        } else {
          // Delete folders Test and input
          await promisifiedExec(
            `rm -rf "${path.join(testInputManage, "Test")}"`
          );
          await promisifiedExec(
            `rm -rf "${path.join(testInputManage, "input")}"`
          );
          // Delete files Test.vcm and CCAST_.CFG
          await promisifiedExec(
            `rm -f "${path.join(testInputManage, "Test.vcm")}"`
          );
          await promisifiedExec(
            `rm -f "${path.join(testInputManage, "CCAST_.CFG")}"`
          );
        }
      }
      const vcastTutorialPath = path.join(
        initialWorkdir,
        "test",
        "vcastTutorial"
      );
      await rm(vcastTutorialPath, { recursive: true, force: true });

      const logPath = path.join(initialWorkdir, "test", "log");
      await rm(logPath, { recursive: true, force: true });
      await mkdir(logPath, { recursive: true });

      await mkdir(vcastTutorialPath);
      const extensionPath = path.join(initialWorkdir, "test", "extension");
      await rm(extensionPath, { recursive: true, force: true });

      const testResultsPath = path.join(initialWorkdir, "test_results");
      await rm(testResultsPath, { recursive: true, force: true });

      process.env.WORKSPACE_FOLDER = "vcastTutorial";
    }

    /**
     * Prepares the execution of clicast and the creation of the CFG config file.
     *
     * @param initialWorkdir - Path of the initial work dir.
     * @returns {Promise<void>} - A promise that resolves when all preparation operations are complete.
     */
    async function prepareConfig(
      initialWorkdir: string,
      clicastExecutablePath: string
    ): Promise<void> {
      // Set vectorcast directory based on CLICAST_PATH
      vectorcastDir = path.dirname(process.env.CLICAST_PATH);
      process.env.VC_DIR = vectorcastDir;

      // Clear any existing screenshots
      const clearScreenshots =
        process.platform == "win32" ? "del /s /q *.png" : "rm -rf *.png";
      await executeCommand(clearScreenshots);

      // Define paths for test input and directories
      const testInputVcastTutorial = path.join(
        initialWorkdir,
        "test",
        "test_input",
        "vcastTutorial"
      );

      testInputEnvPath = path.join(testInputVcastTutorial, "cpp");
      await mkdir(testInputEnvPath, { recursive: true });

      codedTestsPath = path.join(testInputVcastTutorial, "cpp", "TestFiles");
      await mkdir(codedTestsPath, { recursive: true });

      // Ada tutorial sources live in their own "ada" subfolder of the workspace.
      testInputAdaPath = path.join(testInputVcastTutorial, "ada");
      await mkdir(testInputAdaPath, { recursive: true });

      const vscodeSettingsPath = path.join(testInputVcastTutorial, ".vscode");
      await mkdir(vscodeSettingsPath, { recursive: true });

      // Create a launch.json file for VSCode
      const launchJsonPath = path.join(vscodeSettingsPath, "launch.json");
      const createLaunchJson =
        process.platform == "win32"
          ? `copy /b NUL ${launchJsonPath}`
          : `touch ${launchJsonPath}`;
      await executeCommand(createLaunchJson);

      // Create settings.json
      await createVscodeSettings(vscodeSettingsPath, clicastExecutablePath);

      const pathTovUnitInclude = path.join(vectorcastDir, "vunit", "include");
      const c_cpp_properties = {
        configurations: [
          {
            name: "Linux",
            includePath: ["${workspaceFolder}/**", `${pathTovUnitInclude}`],
            defines: [],
            compilerPath: "/usr/bin/clang",
            cStandard: "c17",
            cppStandard: "c++14",
            intelliSenseMode: "linux-clang-x64",
          },
        ],
        version: 4,
      };

      // Write IntelliSense configuration to c_cpp_properties.json
      const c_cpp_properties_JSON = JSON.stringify(c_cpp_properties, null, 4);
      const c_cpp_properties_JSONPath = path.join(
        vscodeSettingsPath,
        "c_cpp_properties.json"
      );
      await writeFile(c_cpp_properties_JSONPath, c_cpp_properties_JSON);

      const envFile = `ENVIRO.NEW
ENVIRO.NAME: DATABASE-MANAGER-test
ENVIRO.COVERAGE_TYPE: Statement
ENVIRO.WHITE_BOX: YES
ENVIRO.COMPILER: CC
ENVIRO.STUB: ALL_BY_PROTOTYPE
ENVIRO.SEARCH_LIST: cpp
ENVIRO.STUB_BY_FUNCTION: database
ENVIRO.STUB_BY_FUNCTION: manager
ENVIRO.END
      `;
      await writeFile(
        path.join(testInputVcastTutorial, "DATABASE-MANAGER-test.env"),
        envFile
      );
    }

    /**
     * Executes a given command and logs any errors that occur during execution.
     *
     * @param {string} command - The command to be executed.
     * @returns {Promise<void>} - A promise that resolves when the command has been executed or rejects if an error occurs.
     */
    async function executeCommand(command: string): Promise<void> {
      try {
        await promisifiedExec(command);
      } catch (error) {
        console.error(`Error executing command "${command}":`, error);
      }
    }

    /**
     * Creates a settings.json for the vscode extension based on our needs for the tests
     * @param vscodeSettingsPath Path to settings.json
     */
    async function createVscodeSettings(
      vscodeSettingsPath: string,
      clicastExecutablePath: string
    ) {
      // Create a settings.json file for VSCode with "vectorcastTestExplorer.verboseLogging" set to true
      const settingsJsonPath = path.join(vscodeSettingsPath, "settings.json");

      const isServerRunnable = await checkForServerRunnability(
        clicastExecutablePath
      );

      // Check if VCAST_USE_PYTHON is defined and if the server is runnable
      // If the version is < 24sp4 ... we set the useDataServer false either way.
      groupUsesDataServer = isServerRunnable && !process.env.VCAST_USE_PYTHON;
      const useDataServer = `"vectorcastTestExplorer.useDataServer": ${groupUsesDataServer}`;

      // Build the content of settings.json based on the environment
      let settingsContent = `{ "vectorcastTestExplorer.verboseLogging": true, ${useDataServer} }`;

      console.log("Vscode extension settings content:");
      console.log(settingsContent);

      // Create the settings.json file
      const createSettingsJson =
        process.platform == "win32"
          ? `echo ${JSON.stringify(settingsContent)} > ${settingsJsonPath}`
          : `echo '${settingsContent}' > ${settingsJsonPath}`;

      await executeCommand(createSettingsJson);
    }

    /**
     * Copies various files and directories to a specified test location.
     *
     * @param testInputVcastTutorial - The path to the tutorial files that need to be copied to the test directory.
     * @returns {Promise<void>} - A promise that resolves when all copy operations are complete.
     */
    async function copyPathsToTestLocation(testInputVcastTutorial: string) {
      const pathToTutorial = path.join(vectorcastDir, "tutorial", "cpp");
      await mkdir(pathToTutorial, { recursive: true });
      const cppFilesToCopy = path.join(pathToTutorial, "*.cpp");
      const headerFilesToCopy = path.join(pathToTutorial, "*.h");

      const examplesDir = path.join(initialWorkdir, "test", "examples");
      const examplesToCopy = path.join(examplesDir, "*.cpp");
      const codedTestsExamplesToCopy = path.join(
        examplesDir,
        "coded_tests",
        "*.cpp"
      );

      // Ada tutorial sources (bodies + specs) for the Ada e2e spec.
      const pathToAdaTutorial = path.join(vectorcastDir, "tutorial", "ada");
      const adaBodyFilesToCopy = path.join(pathToAdaTutorial, "*.adb");
      const adaSpecFilesToCopy = path.join(pathToAdaTutorial, "*.ads");

      // Copying didn't work with cp from fs
      if (process.platform == "win32") {
        await executeCommand(
          `xcopy /s /i /y ${examplesToCopy} ${testInputEnvPath} > NUL 2> NUL`
        );
        await executeCommand(
          `xcopy /s /i /y ${cppFilesToCopy} ${testInputEnvPath} > NUL 2> NUL`
        );
        await executeCommand(
          `xcopy /s /i /y ${headerFilesToCopy} ${testInputEnvPath} > NUL 2> NUL`
        );
        await executeCommand(
          `xcopy /s /i /y ${codedTestsExamplesToCopy} ${codedTestsPath} > NUL 2> NUL`
        );
        // Ada sources (best-effort: the tutorial/ada folder exists on all
        // supported releases, but tolerate its absence).
        await executeCommand(
          `xcopy /s /i /y ${adaBodyFilesToCopy} ${testInputAdaPath} > NUL 2> NUL`
        ).catch(() => {});
        await executeCommand(
          `xcopy /s /i /y ${adaSpecFilesToCopy} ${testInputAdaPath} > NUL 2> NUL`
        ).catch(() => {});
        await executeCommand(
          `xcopy /s /i /y ${testInputVcastTutorial} ${path.join(
            initialWorkdir,
            "test",
            "vcastTutorial"
          )}`
        );
      } else {
        await executeCommand(`cp ${examplesToCopy} ${testInputEnvPath}`);
        await executeCommand(`cp ${cppFilesToCopy} ${testInputEnvPath}`);
        await executeCommand(`cp ${headerFilesToCopy} ${testInputEnvPath}`);
        await executeCommand(
          `cp ${codedTestsExamplesToCopy} ${codedTestsPath}`
        );
        await executeCommand(
          `cp ${adaBodyFilesToCopy} ${testInputAdaPath}`
        ).catch(() => {});
        await executeCommand(
          `cp ${adaSpecFilesToCopy} ${testInputAdaPath}`
        ).catch(() => {});
        await executeCommand(
          `cp -r ${testInputVcastTutorial} ${path.join(initialWorkdir, "test")}`
        );
      }
    }

    /**
     * Executes a series of RGW commands for initializing and configuring the RGW environment.
     *
     * @param testInputVcastTutorial - The path to the directory where the RGW commands will be executed.
     * @returns {Promise<void>} - A promise that resolves when all RGW commands have been executed successfully.
     * @throws {Error} - Throws an error if any of the commands fail during execution.
     */
    async function executeRGWCommands(testInputVcastTutorial: string) {
      const requestTutorialPath = path.join(
        vectorcastDir,
        "examples",
        "RequirementsGW",
        "CSV_Requirements_For_Tutorial.csv"
      );
      const commandPrefix = `cd ${testInputVcastTutorial} && ${process.env.CLICAST_PATH.trimEnd()} -lc`;

      const rgwPrepCommands = [
        `${commandPrefix} option VCAST_REPOSITORY ${path.join(
          initialWorkdir,
          "test",
          "vcastTutorial"
        )}`,
        `${commandPrefix} RGw INitialize`,
        `${commandPrefix} Rgw Set Gateway CSV`,
        `${commandPrefix} RGw Configure Set CSV csv_path ${requestTutorialPath}`,
        `${commandPrefix} RGw Configure Set CSV use_attribute_filter 0`,
        `${commandPrefix} RGw Configure Set CSV filter_attribute`,
        `${commandPrefix} RGw Configure Set CSV filter_attribute_value `,
        `${commandPrefix} RGw Configure Set CSV id_attribute ID`,
        `${commandPrefix} RGw Configure Set CSV key_attribute Key`,
        `${commandPrefix} RGw Configure Set CSV title_attribute Title `,
        `${commandPrefix} RGw Configure Set CSV description_attribute Description `,
        `${commandPrefix} RGw Import`,
      ];
      for (const rgwPrepCommand of rgwPrepCommands) {
        await executeCommand(rgwPrepCommand);
      }
    }

    /**
     * Checks if the `vpython` executable is available in the system's PATH.
     *
     * @throws {Error} - If `vpython` is not found or there is a command error.
     */
    async function checkVPython(): Promise<void> {
      const checkVPython =
        process.platform == "win32" ? "where vpython" : "which vpython";

      {
        const { stdout, stderr } = await promisifiedExec(checkVPython);
        if (stderr) {
          console.log(stderr);
          throw `Error when running ${checkVPython}`;
        } else {
          console.log(`vpython found in ${stdout}`);
        }
      }
    }

    /**
     * Checks if the `clicast` executable is available in the system's PATH.
     *
     * @returns {Promise<string>} - Path to the `clicast` executable.
     * @throws {Error} - If `clicast` is not found or there is a command error.
     */
    async function checkClicast(): Promise<string> {
      const checkClicast =
        process.platform == "win32" ? "where clicast" : "which clicast";

      {
        const { stdout, stderr } = await promisifiedExec(checkClicast);
        if (stderr) {
          console.log(stderr);
          throw `Error when running ${checkClicast}`;
        } else {
          console.log(`clicast found in ${stdout}`);
          return stdout;
        }
      }
    }

    /**
     * Checks the root dir of the vcast release.
     * Assuming that the root folder is locally on $HOME/vcast.
     *
     * @returns - Root dir of the vcast release, based on if the tests are executed on the CI or locally
     */
    async function getVcastRoot(): Promise<string> {
      let vcastRoot: string;

      // Check if we are on CI
      if (process.env.HOME.startsWith("/github")) {
        vcastRoot = "/vcast";
      } else {
        // Assuming that locally release is on this path.
        vcastRoot = path.join(process.env.HOME, "vcast");
      }

      return vcastRoot;
    }
  },
  /**
   * Gets executed before a worker process is spawned and can be used to initialise specific service
   * for that worker as well as modify runtime environments in an async fashion.
   * @param  {String} cid      capability id (e.g 0-0)
   * @param  {[type]} caps     object containing capabilities for session that will be spawn in the worker
   * @param  {[type]} specs    specs to be run in the worker process
   * @param  {[type]} args     object that will be merged with the main configuration once worker is initialized
   * @param  {[type]} execArgv list of string arguments passed to the worker process
   */
  async onWorkerStart(cid, caps, specs, arguments_, execArgv) {},
  /**
   * Gets executed just after a worker process has exited.
   * @param  {String} cid      capability id (e.g 0-0)
   * @param  {Number} exitCode 0 - success, 1 - fail
   * @param  {[type]} specs    specs to be run in the worker process
   * @param  {Number} retries  number of retries used
   */
  async onWorkerEnd(cid, exitCode, specs, retries) {
    const path = require("node:path");
    const { promisify } = require("node:util");
    const { exec } = require("node:child_process");

    const promisifiedExec = promisify(exec);
    const initialWorkdir = process.env.INIT_CWD;
    const logDir = path.join(initialWorkdir, "test", "log");
    const testInputManage = path.join(initialWorkdir, "test", "manage");

    if (process.platform == "win32") {
      await promisifiedExec(
        `xcopy /s /i /y ${path.join(
          initialWorkdir,
          "test",
          "vcastTutorial"
        )} ${path.join(logDir, "vcastTutorial")} > NUL 2> NUL`
      );
      if (process.env.MANAGE_TEST) {
        // Delete folders Test and input
        await promisifiedExec(
          `rmdir /s /q "${path.join(testInputManage, "Test")}"`
        );
        await promisifiedExec(
          `rmdir /s /q "${path.join(testInputManage, "input")}"`
        );
        // Delete files Test.vcm and CCAST_.CFG
        await promisifiedExec(
          `del /q "${path.join(testInputManage, "Test.vcm")}"`
        );
        await promisifiedExec(
          `del /q "${path.join(testInputManage, "CCAST_.CFG")}"`
        );
      }
      await promisifiedExec("taskkill -f -im code* > NUL 2> NUL");
    } else {
      await promisifiedExec(
        `cp -r ${path.join(initialWorkdir, "test", "vcastTutorial")} ${logDir}`
      );
      if (process.env.MANAGE_TEST) {
        // Delete folders Test and input
        await promisifiedExec(`rm -rf "${path.join(testInputManage, "Test")}"`);
        await promisifiedExec(
          `rm -rf "${path.join(testInputManage, "input")}"`
        );
        // Delete files Test.vcm and CCAST_.CFG
        await promisifiedExec(
          `rm -f "${path.join(testInputManage, "Test.vcm")}"`
        );
        await promisifiedExec(
          `rm -f "${path.join(testInputManage, "CCAST_.CFG")}"`
        );
      }
      await promisifiedExec("pkill code");
    }
  },

  /**
   * Gets executed just before initialising the webdriver session and test framework. It allows you
   * to manipulate configurations depending on the capability or spec.
   * @param {Object} config wdio configuration object
   * @param {Array.<Object>} capabilities list of capabilities details
   * @param {Array.<String>} specs List of spec file paths that are to be run
   * @param {String} cid worker id (e.g. 0-0)
   */
  beforeSession(config, capabilities, specs, cid) {
    printRunnerState("before the spec starts");
  },
  /**
   * Gets executed before test execution begins. At this point you can access to all global
   * variables like `browser`. It is the perfect place to define custom commands.
   * @param {Array.<Object>} capabilities list of capabilities details
   * @param {Array.<String>} specs        List of spec file paths that are to be run
   * @param {Object}         browser      instance of created browser/device session
   */
  // before: function (capabilities, specs, browser) {

  //   },
  /**
   * Runs before a WebdriverIO command gets executed.
   * @param {String} commandName hook command name
   * @param {Array} args arguments that command would receive
   */
  // beforeCommand: function (commandName, args) {
  // },
  /**
   * Hook that gets executed before the suite starts
   * @param {Object} suite suite details
   */
  // beforeSuite: function (suite) {
  // },
  /**
   * Function to be executed before a test (in Mocha/Jasmine) starts.
   */
  beforeTest(test, context) {
    commandCounts.clear();
    lastCommands.length = 0;
    if (START_UP_TESTS.has(test.title)) {
      context.timeout(START_UP_TIMEOUT);
    }
  },
  /**
   * Hook that gets executed _before_ a hook within the suite starts (e.g. runs before calling
   * beforeEach in Mocha)
   */
  // beforeHook: function (test, context) {
  // },
  /**
   * Hook that gets executed _after_ a hook within the suite starts (e.g. runs after calling
   * afterEach in Mocha)
   */
  // afterHook: function (test, context, { error, result, duration, passed, retries }) {
  // },
  /**
   * Function to be executed after a test (in Mocha/Jasmine only)
   * @param {Object}  test             test object
   * @param {Object}  context          scope object the test was executed with
   * @param {Error}   result.error     error object in case the test fails, otherwise `undefined`
   * @param {Any}     result.result    return object of test function
   * @param {Number}  result.duration  duration of test
   * @param {Boolean} result.passed    true if test has passed, otherwise false
   * @param {Object}  result.retries   informations to spec related retries, e.g. `{ attempts: 0, limit: 0 }`
   */
  async afterTest(test, context, { error, result, duration, passed, retries }) {
    // In some cases, a delay of a few seconds is needed; otherwise, VSCode closes too quickly.
    // In server mode, if there is no active communication, the server gets terminated.
    if (process.env.WAIT_AFTER_TESTS_FINISHED) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    // Take a screenshot anytime a test fails and throws an error
    if (error) {
      printRunnerState(`when "${test.title}" failed`);
      printCommands();
      await printWorkbenchState();
      await printWaitingState();
      await printOutputChannels();
      browser.takeScreenshot();
      const testID = process.env.E2E_TEST_ID;
      const filename = `error in test ${testID} ${test.title}.png`;
      browser.saveScreenshot(filename);
    }
  },

  /**
   * Hook that gets executed after the suite has ended
   * @param {Object} suite suite details
   */
  // afterSuite: function (suite) {
  // },
  /**
   * Runs after a WebdriverIO command gets executed
   * @param {String} commandName hook command name
   * @param {Array} args arguments that command would receive
   * @param {Number} result 0 - command success, 1 - command error
   * @param {Object} error error object if any
   */
  afterCommand(commandName, args, result, error) {
    recordCommand(commandName, args, error);
  },
  /**
   * Gets executed after all tests are done. You still have access to all global variables from
   * the test.
   * @param {Number} result 0 - test pass, 1 - test fail
   * @param {Array.<Object>} capabilities list of capabilities details
   * @param {Array.<String>} specs List of spec file paths that ran
   */
  // after: function (result, capabilities, specs) {
  // },
  /**
   * Gets executed right after terminating the webdriver session.
   * @param {Object} config wdio configuration object
   * @param {Array.<Object>} capabilities list of capabilities details
   * @param {Array.<String>} specs List of spec file paths that ran
   */
  // afterSession: function (config, capabilities, specs) {
  // },
  /**
   * Gets executed after all workers got shut down and the process is about to exit. An error
   * thrown in the onComplete hook will result in the test run failing.
   * @param {Object} exitCode 0 - success, 1 - fail
   * @param {Object} config wdio configuration object
   * @param {Array.<Object>} capabilities list of capabilities details
   * @param {<Object>} results object containing test results
   */
  // onComplete: function(exitCode, config, capabilities, results) {
  // },
  /**
   * Gets executed when a refresh happens.
   * @param {String} oldSessionId session ID of the old session
   * @param {String} newSessionId session ID of the new session
   */
  // onReload: function(oldSessionId, newSessionId) {
  // }
};
