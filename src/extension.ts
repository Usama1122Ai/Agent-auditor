import * as vscode from 'vscode';
import { AuditorSession } from './session';
import { AuditorPanel } from './panel';
import { createStatusBar } from './alerts';

let session: AuditorSession | undefined;
let statusBar: vscode.StatusBarItem | undefined;

export function activate(context: vscode.ExtensionContext) {
  console.log('Agent Auditor is now active');

  session = new AuditorSession(context);
  statusBar = createStatusBar();
  context.subscriptions.push(statusBar);

  const showLog = vscode.commands.registerCommand(
    'agentAuditor.showLog',
    () => AuditorPanel.createOrShow(context.extensionUri, session!)
  );

  const startSession = vscode.commands.registerCommand(
    'agentAuditor.startSession',
    () => {
      session = new AuditorSession(context);
      vscode.window.showInformationMessage('Agent Auditor: New session started. Watching for changes...');
    }
  );

  context.subscriptions.push(showLog, startSession);
}

export function deactivate() {
  session?.dispose();
  statusBar?.dispose();
}
// test change