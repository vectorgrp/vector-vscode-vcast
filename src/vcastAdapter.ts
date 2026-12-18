// This module contains all interactions with a VectorCAST environment via clicast or vcastqt

import * as vscode from "vscode";
import { TruthValue } from "./atgLineLogic";

import { execSync, spawn } from "child_process";

import {
  buildEnvironmentCallback,
  deleteEnvironmentCallback,
  incrementalRebuildEnvironmentCallback,
} from "./callbacks";

import { updateProjectData } from "./manage/manageSrc/manageCommands";

import { openMessagePane, vectorMessage } from "./messagePane";

import {
  environmentDataCache,
  getClicastArgsFromTestNode,
  getClicastArgsFromTestNodeAsList,
  getEnviroNameFromID,
  getEnviroPathFromID,
  getTestNode,
  testNodeType,
} from "./testData";

import {
  commandStatusType,
  convertServerResponseToCommandStatus,
  executeClicastCommandUsingServer,
  executeCommandWithProgress,
  executeCommandSync,
  executeVPythonScript,
  executeWithRealTimeEcho,
  getJsonDataFromTestInterface,
  executeWithRealTimeEchoWithProgress,
  executeATGLineForScript,
} from "./vcastCommandRunner";

import {
  atgCommandToUse,
  clicastCommandToUse,
  manageCommandToUse,
  vcastCommandToUse,
} from "./vcastInstallation";

import {
  getATGLineTestCommand,
  getClientRequestObject,
  getMCDCLineCoverageCommand,
  getRebuildOptionsString,
  getVcastInterfaceCommand,
  getVcastInterfaceCommandForMCDC,
} from "./vcastUtilities";

import {
  clientRequestType,
  closeConnection,
  globalEnviroDataServerActive,
  mcdcClientRequestType,
  transmitCommand,
  transmitResponseType,
  vcastCommandType,
} from "../src-common/vcastServer";
import { cleanVectorcastOutput } from "../src-common/commonUtilities";
import { refreshAllExtensionData, removeNodeFromTestPane } from "./testPane";

const path = require("path");

// ------------------------------------------------------------------------------------
// Direct clicast Calls
// ------------------------------------------------------------------------------------

// Check License - no server logic needed --------------------------------------------
export function vcastLicenseOK(): boolean {
  const commandToRun = `${clicastCommandToUse} tools has_license`;
  let commandStatus: commandStatusType = executeCommandSync(
    commandToRun,
    process.cwd(),
    false
  );
  return commandStatus.errorCode == 0;
}

// Build Environment - no server logic needed ----------------------------------------
export async function buildEnvironmentFromScript(
  unitTestLocation: string,
  enviroName: string,
  isAda: boolean = false
) {
  // this function is separate and exported because it's used when we
  // create environments from source files and from .env files

  // this call runs clicast in the background
  const enviroPath = path.join(unitTestLocation, enviroName);

  // The outer language flag drives the build; an Ada env built with "-lc"
  // fails ("No preprocessor command specified"), so use "-lada" for Ada.
  const clicastArgs = [
    isAda ? "-lada" : "-lc",
    "env",
    "build",
    enviroName + ".env",
  ];
  // This is long running commands so we open the message pane to give the user a sense of what is going on.
  openMessagePane();
  executeWithRealTimeEcho(
    clicastCommandToUse,
    clicastArgs,
    unitTestLocation,
    buildEnvironmentCallback,
    enviroPath
  );
}

// Delete Environment - server logic included -----------------------------------------
export async function deleteEnvironment(
  enviroPath: string,
  enviroNodeID: string
) {
  const enclosingDirectory = path.dirname(enviroPath);

  // if we are in server mode, close any existing connection to the environment
  if (globalEnviroDataServerActive) await closeConnection(enviroPath);

  // this returns the environment directory name without any nesting
  let vcastArgs: string[] = ["-e" + getEnviroNameFromID(enviroNodeID)];
  vcastArgs.push("enviro"); // Generate Basis Path Tests Script and Load into Environment (via callback)

  vcastArgs.push("delete");
  executeWithRealTimeEcho(
    clicastCommandToUse,
    vcastArgs,
    enclosingDirectory,
    deleteEnvironmentCallback,
    enviroNodeID
  );
}

export async function deleteLevel(projectPath: string, level: string) {
  const projectName = path.basename(projectPath);
  const projectLocation = path.dirname(projectPath);
  const manageArgs = [
    `-p${projectName}`,
    `--level=${level}`,
    `--delete`,
    `--force`,
  ];

  const message = `Deleting ${level} from Project ${projectName} ...`;

  await executeWithRealTimeEchoWithProgress(
    manageCommandToUse,
    manageArgs,
    projectLocation,
    message
  );

  const nodeId = path.join(projectPath, level);
  await refreshAllExtensionData();
  removeNodeFromTestPane(nodeId);
}

// Load Test Script - server logic included -----------------------------------------
export async function loadTestScriptIntoEnvironment(
  enviroName: string,
  scriptPath: string
) {
  const enviroPath = path.join(path.dirname(scriptPath), enviroName);

  // call clicast to load the test script
  let loadScriptArgs: string = `-e${enviroName} test script run ${scriptPath}`;

  let commandStatus: commandStatusType;
  // using server ....
  if (globalEnviroDataServerActive) {
    commandStatus = await executeClicastCommandUsingServer(
      enviroPath,
      loadScriptArgs
    );
  } else {
    commandStatus = executeCommandSync(
      `${clicastCommandToUse} ${loadScriptArgs}`,
      path.dirname(scriptPath)
    );
  }

  // if the script load fails, executeCommandSync or executeClicastCommand
  // will open the message pane.  If the load passes, we want to give the
  // user an indication that it worked ...
  if (commandStatus.errorCode == 0) {
    // update project data after the script is loaded successfully
    vectorMessage("Script loaded successfully");
    await updateProjectData(enviroPath);
    // Maybe this will be annoying to users, but I think
    // it's good to know when the load is complete.
    vscode.window.showInformationMessage(`Test script loaded successfully`);

    // this API allows a timeout for the message, but I think its too subtle
    // because it is only shown in the status bar
    //vscode.window.setStatusBarMessage  (`Test script loaded successfully`, 5000);
  } else {
    vectorMessage("Error loading test script\n");
  }
}

// Delete Test Case - server logic included ---------------------------------------
export async function deleteSingleTest(
  testNodeID: string
): Promise<commandStatusType> {
  const testNode: testNodeType = getTestNode(testNodeID);
  const clicastArgs: string = getClicastArgsFromTestNode(
    testNode,
    globalEnviroDataServerActive
  );
  let deleteTestArgs = `${clicastArgs} test delete`;

  // special vcast case for delete ALL tests for the environment
  // when no unit, subprogram or test is provided, you have to give YES to delete all
  if (testNode.unitName.length == 0 && testNode.functionName.length == 0) {
    deleteTestArgs += " YES";
  }

  // using server ....
  let commandStatus: commandStatusType;
  if (globalEnviroDataServerActive) {
    commandStatus = await executeClicastCommandUsingServer(
      testNode.enviroPath,
      deleteTestArgs
    );
  } else {
    commandStatus = executeCommandSync(
      `${clicastCommandToUse} ${deleteTestArgs}`,
      path.dirname(testNode.enviroPath)
    );
  }

  return commandStatus;
}

// Set Coded Test Option - no server logic needed -----------------------------------
export function setCodedTestOption(unitTestLocation: string) {
  // This gets called before every build and rebuild environment
  // to make sure that the CFG file has the right value for coded testing.
  // This is easier than keeping track of n CFG files and their values
  // and I think that the coded test option will be removed soon.
  //
  // Note: no special handling is needed for Ada environments. Ada does not
  // support coded tests, so VectorCAST never creates a coded_tests_driver

  const settings = vscode.workspace.getConfiguration("vectorcastTestExplorer");
  if (settings.get("build.enableCodedTesting", false)) {
    // force the coded test option on
    executeCommandSync(
      `${clicastCommandToUse} option VCAST_CODED_TESTS_SUPPORT true`,
      unitTestLocation
    );
  } else {
    // force the coded test option off
    executeCommandSync(
      `${clicastCommandToUse} option VCAST_CODED_TESTS_SUPPORT false`,
      unitTestLocation
    );
  }
}

// Add New or Existing Coded Test - server logic included ---------------------------
export enum codedTestAction {
  add = "add",
  new = "new",
}
export async function addCodedTestToEnvironment(
  enviroPath: string,
  testNode: testNodeType,
  action: codedTestAction,
  userFilePath: string
): Promise<commandStatusType> {
  //
  const enclosingDirectory = path.dirname(enviroPath);
  const clicastArgs = getClicastArgsFromTestNode(
    testNode,
    globalEnviroDataServerActive
  );
  let codedTestArgs: string = `${clicastArgs} test coded ${action} ${userFilePath}`;

  let commandStatus: commandStatusType;
  if (globalEnviroDataServerActive) {
    commandStatus = await executeClicastCommandUsingServer(
      enviroPath,
      codedTestArgs
    );
  } else {
    commandStatus = executeCommandSync(
      `${clicastCommandToUse} ${codedTestArgs}`,
      enclosingDirectory
    );
  }

  // update the passed in testNode with the coded test file
  testNode.testFile = userFilePath;
  return commandStatus;
}

// Create Test Script - server logic included ----------------------------------------
export async function dumpTestScriptFile(
  testNode: testNodeType,
  scriptPath: string
): Promise<commandStatusType> {
  const enclosingDirectory = path.dirname(testNode.enviroPath);
  const clicastArgs = getClicastArgsFromTestNode(
    testNode,
    globalEnviroDataServerActive
  );
  let dumpScriptArgs: string = `${clicastArgs} test script create ${scriptPath}`;

  vectorMessage(`Creating test script: ${scriptPath}`);

  let commandStatus: commandStatusType;
  if (globalEnviroDataServerActive) {
    commandStatus = await executeClicastCommandUsingServer(
      testNode.enviroPath,
      dumpScriptArgs
    );
  } else {
    commandStatus = executeCommandSync(
      `${clicastCommandToUse} ${dumpScriptArgs}`,
      enclosingDirectory
    );
  }

  if (commandStatus.errorCode != 0) {
    vectorMessage("Error creating test script");
  }
  return commandStatus;
}

// Get CBT Test Names - server logic included ----------------------------------------
export async function getCBTNamesFromFile(
  filePath: string,
  enviroPath: string
): Promise<any> {
  // this function will return the CBT test names as a JSON object
  // containing a "tests" field that is a list of

  let returnData;
  if (globalEnviroDataServerActive) {
    const requestObject = getClientRequestObject(
      vcastCommandType.parseCBT,
      filePath
    );

    let transmitResponse: transmitResponseType =
      await transmitCommand(requestObject);

    if (transmitResponse.success && transmitResponse.returnData) {
      returnData = transmitResponse.returnData.data;
    } else {
      vectorMessage(transmitResponse.statusText);
      return undefined;
    }
  } else {
    const commandToRun = getVcastInterfaceCommand(
      vcastCommandType.parseCBT,
      filePath
    );
    returnData = getJsonDataFromTestInterface(commandToRun, enviroPath);
  }

  return returnData;
}

// Refresh Coded Test List From File - server logic included -------------------------
export async function refreshCodedTests(
  enviroPath: string,
  enviroNodeID: string
): Promise<commandStatusType> {
  // refresh the coded test file for this environment
  // note: the same file should never be associated with more than one unit

  const testNode = getTestNode(enviroNodeID);
  const enclosingDirectory = path.dirname(enviroPath);
  const clicastArgs = getClicastArgsFromTestNode(
    testNode,
    globalEnviroDataServerActive
  );
  let refreshCodedArgs: string = `${clicastArgs} test coded refresh`;

  let commandStatus: commandStatusType;
  if (globalEnviroDataServerActive) {
    commandStatus = await executeClicastCommandUsingServer(
      enviroPath,
      refreshCodedArgs
    );
  } else {
    commandStatus = executeCommandSync(
      `${clicastCommandToUse} ${refreshCodedArgs}`,
      enclosingDirectory
    );
  }
  return commandStatus;
}

// Generate Basis Path Test Script and Load into Environment (via callback) ------------
// Server logic to close existing connection is included
export async function runBasisPathCommands(
  testNode: testNodeType,
  testScriptPath: string,
  loadScriptCallBack: any
) {
  // Execute Clicast With Progress() uses spawn() which needs the args as a list
  let argList: string[] = [];
  argList.push(`${clicastCommandToUse}`);
  // note that we do NOT set the usingServer parameter here
  // because we always call clicast directly in this case.
  argList = argList.concat(getClicastArgsFromTestNodeAsList(testNode));
  argList = argList.concat(["tool", "auto_test", `${testScriptPath}`]);

  // if we are in server mode, close any existing connection to the environment
  // because the time benefit of using the server for this is negligible and
  // getting a nice progress dialog would be impossible.
  const enviroPath = path.join(
    path.dirname(testScriptPath),
    testNode.enviroName
  );
  if (globalEnviroDataServerActive) await closeConnection(enviroPath);

  // Since it can be slow to generate basis path tests, we use a progress dialog
  // and since we don't want to show all of the stdout messages, we use a
  // regex filter for what to show
  const messageFilter = /.*Generating test cases for.*/;
  const startOfRealMessages = "VectorCAST Copyright";

  executeCommandWithProgress(
    "Generating Basis Path Tests: ",
    argList,
    testNode.enviroName,
    testScriptPath,
    startOfRealMessages,
    messageFilter,
    loadScriptCallBack
  );
}

// ------------------------------------------------------------------------------------
// Direct ATG Call
// ------------------------------------------------------------------------------------

// Generate ATG Test Script and Load into Environment (via callback)
// Server logic to close existing connection is included
export async function runATGCommands(
  testNode: testNodeType,
  testScriptPath: string,
  loadScriptCallBack: any
) {
  // Execute Clicast With Progress() uses spawn() which needs the args as a list
  let argList: string[] = [];
  argList.push(`${atgCommandToUse}`);
  // note that we do NOT set the usingServer parameter here
  // because we always call clicast directly in this case.
  argList = argList.concat(getClicastArgsFromTestNodeAsList(testNode));

  // -F tells atg to NOT use regex for the -s (sub-program) option
  // since we always use the "full" sub-program name, we always set -F
  argList.push("-F");

  // if we are using over-loaded syntax, then we need to add the -P (parameterized) option
  if (testNode.functionName.includes("(")) {
    argList.push("-P");
  }
  argList.push(`${testScriptPath}`);

  // if we are in server mode, close any existing connection to the environment
  // because the time benefit of using the server for this is negligible and
  // getting a nice progress dialog would be impossible.
  const enviroPath = path.join(
    path.dirname(testScriptPath),
    testNode.enviroName
  );
  if (globalEnviroDataServerActive) await closeConnection(enviroPath);

  // Since it can be slow to generate ATG tests, we use a progress dialog
  // and since we don't want to show all of the stdout messages, we use a
  // regex filter for what to show
  const messageFilter = /Subprogram:.*/;
  const startOfRealMessages = "Processing unit:";

  executeCommandWithProgress(
    "Generating ATG Tests: ",
    argList,
    testNode.enviroName,
    testScriptPath,
    startOfRealMessages,
    messageFilter,
    loadScriptCallBack
  );
}

// ------------------------------------------------------------------------------------
// Direct vcastqt Calls
// ------------------------------------------------------------------------------------

// Open vcastqt in options dialog mode - no server logic needed -----------------------
// In the future we might create a native VS Code dialog for this
export function openVcastOptionsDialog(cwd: string) {
  execSync(`${vcastCommandToUse} -lc -o`, { cwd: cwd });
}

// Open VectorCAST for an environment directory --------------------------------------
// Server logic to close existing connection is included
export async function openVcastFromEnviroNode(
  enviroNodeID: string,
  callback: any
) {
  // this returns the environment directory name without any nesting
  let vcastArgs: string[] = ["-e " + getEnviroNameFromID(enviroNodeID)];

  // this returns the full path to the environment directory
  const enviroPath = getEnviroPathFromID(enviroNodeID);
  const enclosingDirectory = path.dirname(enviroPath);

  // close any existing clicast connection to this environment
  if (globalEnviroDataServerActive) await closeConnection(enviroPath);

  // we use spawn directly to control the detached and shell args
  let vcast = spawn(vcastCommandToUse, vcastArgs, {
    cwd: enclosingDirectory,
    detached: true,
    shell: true,
    windowsHide: true,
  });
  vcast.on("exit", function (code: any) {
    callback(enviroPath);
  });
}

export async function openProjectInVcast(
  projectRoot: string,
  projectName: string
) {
  // this returns the environment directory name without any nesting
  let vcastArgs: string[] = ["-e " + projectName];

  const projectPath = path.join(projectRoot, projectName);
  // close any existing clicast connection to this environment
  if (globalEnviroDataServerActive) {
    for (let envData of environmentDataCache.values()) {
      if (envData.projectPath === projectPath) {
        await closeConnection(envData.buildDirectory);
      }
    }
  }

  // we use spawn directly to control the detached and shell args
  let vcast = spawn(vcastCommandToUse, vcastArgs, {
    cwd: projectRoot,
    detached: true,
    shell: true,
    windowsHide: true,
  });
  vcast.on("exit", async function (code: any) {
    await refreshAllExtensionData();
  });
}

// Open VectorCAST for a .vce file ---------------------------------------------------
// Server logic to close existing connection is included
export async function openVcastFromVCEfile(vcePath: string, callback: any) {
  // split vceFile path into the CWD and the Environment
  const vceFilename = path.basename(vcePath);
  let vcastArgs: string[] = ["-e " + vceFilename];

  const dotIndex = vcePath.lastIndexOf(".");
  const enviroPath = vcePath.slice(0, dotIndex);

  const enclosingDirectory = path.dirname(vcePath);

  vectorMessage("Opening vcast for: " + enviroPath);

  // close any existing clicast connection to this environment
  if (globalEnviroDataServerActive) await closeConnection(enviroPath);

  vectorMessage(
    `Calling vcast with args: ${vcastCommandToUse} ${vcastArgs.join(" ")}`
  );

  // we use spawn directly to control the detached and shell args
  const vcast = spawn(vcastCommandToUse, vcastArgs, {
    cwd: enclosingDirectory,
    detached: true,
    windowsHide: true,
    env: {
      ...process.env,
      QT_DEBUG_PLUGINS: "1",
    },
  });

  vcast.stdout.on("data", (data) => {
    vectorMessage(`stdout: ${data.toString()}`);
  });

  vcast.stderr.on("data", (data) => {
    vectorMessage(`stderr: ${data.toString()}`);
  });

  vcast.on("error", (err) => {
    vectorMessage(`Failed to start VectorCAST process: ${err.message}`);
  });

  vcast.on("exit", function (code: any) {
    if (code !== 0) {
      vectorMessage(`VectorCAST exited with error code: ${code}`);
    } else {
      vectorMessage("VectorCAST exited successfully.");
    }
    callback(enviroPath);
  });
}

// ------------------------------------------------------------------------------------
// Direct vpython calls
// ------------------------------------------------------------------------------------

// Get Project Data ---------------------------------------------------------------
// Server logic is in a separate function below
export async function getDataForProject(projectFilePath: string): Promise<any> {
  // We get back is a JSON formatted string (if the command works)
  // with a list of environments and their attributes

  // strip the .vcm extension from the project file path
  let projectDirectoryPath = projectFilePath.slice(0, -4);
  const jsonData = getProjectDataFromPython(projectDirectoryPath);

  return jsonData;
}

// vPython Logic
function getProjectDataFromPython(projectDirectoryPath: string): any {
  // This function will return the environment data for a single directory
  // by calling vpython with the appropriate command
  const commandToRun = getVcastInterfaceCommand(
    vcastCommandType.getProjectData,
    projectDirectoryPath
  );
  let jsonData = getJsonDataFromTestInterface(
    commandToRun,
    projectDirectoryPath
  );
  return jsonData;
}

// Get Environment Data ---------------------------------------------------------------
// Server logic is in a separate function below
export async function getDataForEnvironmentFromAPI(
  enviroPath: string
): Promise<any> {
  // what we get back is a JSON formatted string (if the command works)
  // that has two sub-fields: testData, and unitData
  vectorMessage("Processing environment data for: " + enviroPath);
  return getEnvironmentJson(vcastCommandType.getEnviroData, enviroPath);
}

// For every instrumented file of the environment, or for `filePath` alone,
// keyed by its path:
// line number -> { "unit.function.test": "covered" | "partiallyCovered" }.
// With `combinedTests` ("unit.function.test" names), each line those tests
// ran also has "*": their status as one, which is not the merge of their own
// statuses (two tests can complete a branch or an MC/DC pair together).
export async function getPerTestCoverageFromAPI(
  enviroPath: string,
  combinedTests?: string[],
  filePath?: string
): Promise<any> {
  return getEnvironmentJson(
    vcastCommandType.perTestCoverage,
    enviroPath,
    combinedTests || filePath
      ? { tests: combinedTests, file: filePath }
      : undefined
  );
}

async function getEnvironmentJson(
  command: vcastCommandType,
  enviroPath: string,
  options?: object
): Promise<any> {
  const optionString = options ? JSON.stringify(options) : undefined;
  if (globalEnviroDataServerActive) {
    return getEnvironmentJsonFromServer(command, enviroPath, optionString);
  }
  return getEnvironmentJsonFromPython(command, enviroPath, optionString);
}

// vPython Logic
function getEnvironmentJsonFromPython(
  command: vcastCommandType,
  enviroPath: string,
  optionString?: string
): any {
  // This function will return the command's data for a single directory
  // by calling vpython with the appropriate command
  let commandToRun = getVcastInterfaceCommand(command, enviroPath);
  if (optionString) {
    // Quoted for the shell like the MC/DC commands' options
    commandToRun += ` --options="${optionString.replaceAll('"', '\\"')}"`;
  }
  let jsonData = getJsonDataFromTestInterface(commandToRun, enviroPath);
  return jsonData;
}

// Server Logic
async function getEnvironmentJsonFromServer(
  command: vcastCommandType,
  enviroPath: string,
  optionString?: string
): Promise<any> {
  //
  const requestObject: clientRequestType = {
    command: command,
    path: enviroPath,
    ...(optionString ? { options: optionString } : {}),
  };

  let transmitResponse: transmitResponseType =
    await transmitCommand(requestObject);

  // transmitResponse.returnData is an object with exitCode and data properties
  // for getEnviroData we might have a version miss-match if the enviro is newer
  // than the version of vcast we are using, so handle that here
  if (transmitResponse.success) {
    const returnData = transmitResponse.returnData;
    if (returnData.exitCode == 0) {
      return returnData.data;
    } else {
      vectorMessage(returnData.data.text.join("\n"));
      return undefined;
    }
  } else {
    await vectorMessage(transmitResponse.statusText);
    openMessagePane();
    return undefined;
  }
}

// Get Environment Data ---------------------------------------------------------------
// Server logic is in a separate function below
export async function getWorkspaceEnvDataVPython(
  workspaceDir: string
): Promise<any> {
  // what we get back is a JSON formatted string (if the command works)
  // that has two sub-fields: testData, and unitData

  // This function will return the environment data for a single directory
  // by calling vpython with the appropriate command
  const commandToRun = getVcastInterfaceCommand(
    vcastCommandType.getWorkspaceEnviroData,
    workspaceDir
  );
  let jsonData = getJsonDataFromTestInterface(commandToRun, workspaceDir);

  if (jsonData == null) {
    vectorMessage(
      `Failed to retrieve environment data for workspace folder: "${workspaceDir}". ` +
        `The vpython command returned no data (possibly missing VectorCAST installation, ` +
        `invalid environment, or a vpython execution error).`
    );
  } else {
    vectorMessage(`Building environments data for workspace: ${workspaceDir}`);
  }

  return jsonData;
}

// Execute Test ------------------------------------------------------------------------
// Server logic is in a separate function below
export async function executeTest(
  enviroPath: string,
  nodeID: string
): Promise<commandStatusType> {
  //
  let vcastCommand: vcastCommandType = vcastCommandType.executeTest;

  let commandStatus: commandStatusType;
  const startTime: number = performance.now();
  if (globalEnviroDataServerActive) {
    commandStatus = await executeTestViaServer(
      vcastCommand,
      enviroPath,
      nodeID
    );
  } else {
    commandStatus = executeTestViaPython(vcastCommand, enviroPath, nodeID);
  }

  // added this timing info to help with performance tuning - interesting to leave in
  const endTime: number = performance.now();
  const deltaString: string = ((endTime - startTime) / 1000).toFixed(2);
  vectorMessage(`Execution of test took: ${deltaString} seconds (TS)`);

  return commandStatus;
}

// Server Logic
async function executeTestViaServer(
  vcastCommand: vcastCommandType,
  enviroPath: string,
  nodeID: string
): Promise<commandStatusType> {
  //
  const requestObject = getClientRequestObject(
    vcastCommand,
    enviroPath,
    nodeID
  );

  let transmitResponse: transmitResponseType =
    await transmitCommand(requestObject);

  return convertServerResponseToCommandStatus(transmitResponse);
}

// vPython Logic
function executeTestViaPython(
  vcastCommand: vcastCommandType,
  enviroPath: string,
  nodeID: string
): commandStatusType {
  //
  const commandToRun = getVcastInterfaceCommand(
    vcastCommand,
    enviroPath,
    nodeID
  );

  const commandStatus = executeVPythonScript(commandToRun, enviroPath, false);
  return commandStatus;
}

// Get Execution Report ----------------------------------------------------------------
// Server logic is in a separate function below
export async function getTestExecutionReport(
  enviroPath: string,
  testID: string
): Promise<commandStatusType> {
  if (globalEnviroDataServerActive) {
    return await getTestExecutionReportFromServer(enviroPath, testID);
  } else {
    return getTestExecutionReportFromPython(enviroPath, testID);
  }
}

// Server Logic
async function getTestExecutionReportFromServer(
  enviroPath: string,
  testID: string
): Promise<commandStatusType> {
  //
  const requestObject = getClientRequestObject(
    vcastCommandType.report,
    enviroPath,
    testID
  );

  let transmitResponse: transmitResponseType =
    await transmitCommand(requestObject);

  return convertServerResponseToCommandStatus(transmitResponse);
}

// python logic
function getTestExecutionReportFromPython(
  enviroPath: string,
  testID: string
): commandStatusType {
  //
  const commandToRun = getVcastInterfaceCommand(
    vcastCommandType.report,
    enviroPath,
    testID
  );
  const commandStatus: commandStatusType = executeVPythonScript(
    commandToRun,
    enviroPath
  );
  return commandStatus;
}

// Rebuild Environment -----------------------------------------------------------------
// Server logic is in a separate function below
export async function rebuildEnvironment(
  enviroPath: string,
  rebuildEnvironmentCallback: any
) {
  setCodedTestOption(path.dirname(enviroPath));

  if (globalEnviroDataServerActive) {
    await rebuildEnvironmentUsingServer(enviroPath, rebuildEnvironmentCallback);
  } else {
    await rebuildEnvironmentUsingPython(enviroPath, rebuildEnvironmentCallback);
  }
}

export async function rebuildEnvironmentUsingPython(
  enviroPath: string,
  rebuildEnvironmentCallback: any
) {
  const commandToRun = getVcastInterfaceCommand(
    vcastCommandType.rebuild,
    enviroPath
  );
  const optionString = `--options=${getRebuildOptionsString()}`;

  let commandPieces = commandToRun.split(" ");
  commandPieces.push(optionString);
  const commandVerb = commandPieces[0];
  commandPieces.shift();

  await runWithProgressAndCallback(
    `Rebuilding environment: ${path.basename(enviroPath)}...`,
    commandVerb,
    commandPieces,
    path.dirname(enviroPath),
    enviroPath,
    rebuildEnvironmentCallback
  );
}

// Runs a long clicast or vpython command under a progress notification and
// returns once the callback has processed the exit code. Awaiting the whole
// thing is what keeps back-to-back re-builds (for instance after a coverage
// kind change) from overlapping.
async function runWithProgressAndCallback(
  title: string,
  command: string,
  argList: string[],
  workingDirectory: string,
  enviroPath: string,
  callback: (enviroPath: string, errorCode: number) => Promise<void>
) {
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title,
      cancellable: false,
    },
    async (progress) => {
      progress.report({ increment: 25 });

      await new Promise<void>((resolve) => {
        executeWithRealTimeEcho(
          command,
          argList,
          workingDirectory,
          async (envPath: string, errorCode: number) => {
            await callback(envPath, errorCode);
            resolve();
          },
          enviroPath
        );
      });

      progress.report({ increment: 100 });
    }
  );
}

export async function rebuildEnvironmentUsingServer(
  enviroPath: string,
  rebuildEnvironmentCallback: any
) {
  const requestObject: clientRequestType = {
    command: vcastCommandType.rebuild,
    path: enviroPath,
    options: getRebuildOptionsString(),
  };

  // We don't know how long this will take, so we just
  // use a running rabbit style progress bar
  let transmitResponse = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Rebuilding environment: ${path.basename(enviroPath)}... `,
      cancellable: false,
    },
    async (progress): Promise<transmitResponseType> => {
      progress.report({ increment: 25 });
      let transmitResponse = await transmitCommand(requestObject);
      progress.report({ increment: 100 });
      return transmitResponse;
    }
  );

  const commandStatus = convertServerResponseToCommandStatus(transmitResponse);
  // in the server case, we cannot echo the rebuild output to the message pane
  // in real-time as we do in the Python case, so show it here!
  vectorMessage("-".repeat(100));
  vectorMessage(commandStatus.stdout);

  // call the callback to update the test explorer pane
  await rebuildEnvironmentCallback(enviroPath, commandStatus.errorCode);
}

// Incremental Rebuild Environment - server logic included ---------------------------
export async function incrementalRebuildEnvironment(enviroPath: string) {
  // Recompiles and relinks the harness for changed function bodies without
  // re-parsing the units. clicast exits non-zero on an interface change and
  // restores the previous harness itself; the callback then offers a full re-build.

  // The harness files are rewritten in place, so close any open server
  // connection to the environment first, as delete does.
  if (globalEnviroDataServerActive) await closeConnection(enviroPath);

  const enviroName = path.basename(enviroPath);
  const clicastArgs = [
    `-e${enviroName}`,
    "environment",
    "incremental",
    "rebuild",
  ];

  // Long running command: open the message pane so the user sees the progress
  openMessagePane();
  await runWithProgressAndCallback(
    `Incremental re-build of environment: ${enviroName}...`,
    clicastCommandToUse,
    clicastArgs,
    path.dirname(enviroPath),
    enviroPath,
    incrementalRebuildEnvironmentCallback
  );
}

// Get Execution Report ----------------------------------------------------------------
// Server logic is in a separate function below
export async function getMCDCReport(
  enviroPath: string,
  unit: string,
  lineNumber: number
): Promise<commandStatusType> {
  if (globalEnviroDataServerActive) {
    return await getMCDCReportFromServer(enviroPath, unit, lineNumber);
  } else {
    return getMCDCReportFromPython(enviroPath, unit, lineNumber);
  }
}

// Server Logic
async function getMCDCReportFromServer(
  enviroPath: string,
  unitName: string,
  lineNumber: number
): Promise<commandStatusType> {
  //
  const requestObject: mcdcClientRequestType = {
    command: vcastCommandType.mcdcReport,
    path: enviroPath,
    unitName: unitName,
    lineNumber: lineNumber,
  };

  vectorMessage(
    `"command: ${requestObject.command}, path: ${requestObject.path}, unit: ${requestObject.unitName}, lineNumber: ${requestObject.lineNumber}`
  );
  let transmitResponse: transmitResponseType =
    await transmitCommand(requestObject);

  return convertServerResponseToCommandStatus(transmitResponse);
}

// python logic
function getMCDCReportFromPython(
  enviroPath: string,
  unitName: string,
  lineNumber: number
): commandStatusType {
  //
  const commandToRun = getVcastInterfaceCommandForMCDC(
    vcastCommandType.mcdcReport,
    enviroPath,
    unitName,
    lineNumber
  );
  const commandStatus: commandStatusType = executeVPythonScript(
    commandToRun,
    enviroPath
  );
  return commandStatus;
}

/**
 * Gets all MCDC lines for every unit contained in the Environment
 * @param enviroPath Path to Environment
 * @returns Set of units including their covered MCDC lines
 */
export async function getMCDCCoverageLines(enviroPath: string) {
  let mcdcLines: string;
  if (globalEnviroDataServerActive) {
    mcdcLines = await getMCDCCoverageLinesFromServer(enviroPath);
  } else {
    mcdcLines = getMCDCCoverageLinesFromPython(enviroPath);
  }
  return mcdcLines;
}

/**
 * Python logic to retrieve all MCDC Lines from an environment.
 * @param enviroPath Path to Environment
 * @returns Cleaned string of MCDC lines
 */
function getMCDCCoverageLinesFromPython(enviroPath: string) {
  const commandToRun = getMCDCLineCoverageCommand(enviroPath);
  const commandStatus: commandStatusType = executeCommandSync(
    commandToRun,
    process.cwd()
  );
  return cleanVectorcastOutput(commandStatus.stdout);
}

/**
 * Server logic to retrieve all MCDC Lines from an environment.
 * @param enviroPath Path to Environment
 * @returns Cleaned string of MCDC lines
 */
async function getMCDCCoverageLinesFromServer(
  enviroPath: string
): Promise<string> {
  //
  const requestObject: mcdcClientRequestType = {
    command: vcastCommandType.mcdcLines,
    path: enviroPath,
  };

  let transmitResponse: transmitResponseType =
    await transmitCommand(requestObject);

  // This request runs on every editor change, so we only log the response
  // when the retrieval failed, instead of echoing the lines each time.
  const commandStatus = convertServerResponseToCommandStatus(
    transmitResponse,
    false
  );
  if (
    commandStatus.errorCode !== 0 ||
    commandStatus.stdout.startsWith("Error:")
  ) {
    await vectorMessage(commandStatus.stdout);
  }
  return cleanVectorcastOutput(commandStatus.stdout);
}

export async function getATGLineTest(
  lineNumber: number,
  tstScriptPath: string,
  enviroPath: string,
  variableValues: any,
  truthValue: TruthValue = "",
  sourceFile: string = ""
): Promise<void> {
  // Defense in depth: the context menu is gated on atgAvailable and
  // ATGModeManager.enter() checks too, but never interpolate an undefined
  // command into a shell string.
  if (!atgCommandToUse) {
    void vectorMessage(
      "getATGLineTest: no licensed 'atg' found in the VectorCAST installation"
    );
    vscode.window.showWarningMessage("ATG is not available.");
    return;
  }

  const { command: commandToRun, envVars } = getATGLineTestCommand(
    tstScriptPath,
    lineNumber,
    enviroPath,
    variableValues,
    truthValue,
    sourceFile
  );
  const cwd = enviroPath;
  try {
    await executeATGLineForScript(
      commandToRun,
      cwd,
      enviroPath,
      tstScriptPath,
      envVars
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    void vectorMessage(`getATGLineTest failed: ${msg}`);
  }
}
