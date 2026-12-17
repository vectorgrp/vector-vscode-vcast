/**
 * Points the Reqs2X tools at the VectorCAST installation the extension uses.
 * An inherited VECTORCAST_DIR naming another install makes VectorCAST print a
 * warning on stdout, which breaks the tools' JSON output, so it is replaced.
 */
export function setVectorcastDirectory(
  processEnv: NodeJS.ProcessEnv,
  installationDirectory: string
): void {
  processEnv.VSCODE_VECTORCAST_DIR = installationDirectory;
  if (installationDirectory) {
    processEnv.VECTORCAST_DIR = installationDirectory;
  }
}
