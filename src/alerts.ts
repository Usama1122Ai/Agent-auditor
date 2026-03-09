import * as vscode from 'vscode';
import { SummaryResult } from './summarizer';
import { ChangeEvent } from './session';

export async function maybeAlert(
  event: ChangeEvent,
  summary: SummaryResult
): Promise<void> {
  const config = vscode.workspace.getConfiguration('agentAuditor');
  if (!config.get('riskAlerts')) { return; }
  if (summary.riskLevel !== 'review') { return; }
  const message = `⚠ Agent Auditor: High-risk change in ${event.relativePath}`;
  const detail = summary.oneLiner;

  const action = await vscode.window.showWarningMessage(
    message,
    { detail, modal: false },
    'View in Auditor',
    'Dismiss'
  );

  if (action === 'View in Auditor') {
    vscode.commands.executeCommand('agentAuditor.showLog');
  }
}

export function createStatusBar(): vscode.StatusBarItem {
  const item = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100
  );
  item.text = '$(eye) Auditor: Watching';
  item.tooltip = 'Agent Auditor is tracking changes. Click to open log.';
  item.command = 'agentAuditor.showLog';
  item.show();
  return item;
}