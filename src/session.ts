import * as vscode from 'vscode';
import simpleGit, { SimpleGit } from 'simple-git';
import * as path from 'path';

export interface ChangeEvent {
  id: string;
  timestamp: Date;
  filePath: string;
  relativePath: string;
  diff: string;
  linesAdded: number;
  linesRemoved: number;
  summary?: string;
  sideEffects?: string[];
  agentContext?: string;
}

export class AuditorSession {
  private git: SimpleGit;
  private workspaceRoot: string;
  private events: ChangeEvent[] = [];
  private watcher: vscode.FileSystemWatcher;
  private previousContent = new Map<string, string>();
  private sessionId: string;
  private fileSnapshots = new Map<string, string>();

  constructor(private context: vscode.ExtensionContext) {
    this.sessionId = Date.now().toString();
    this.workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
    this.git = simpleGit(this.workspaceRoot);

    this.watcher = vscode.workspace.createFileSystemWatcher(
      '**/*.{ts,tsx,js,jsx,py,go,rs,java,cpp,c,h}'
    );

    vscode.workspace.onDidOpenTextDocument(doc => {
      if (!doc.uri.fsPath.includes('node_modules')) {
        this.fileSnapshots.set(doc.uri.fsPath, doc.getText());
      }
    });

    this.watcher.onDidChange(async (uri) => {
      await this.captureChange(uri);
    });

    context.subscriptions.push(this.watcher);
  }

  private async captureChange(uri: vscode.Uri): Promise<void> {
    const filePath = uri.fsPath;

    if (filePath.includes('node_modules') ||
        filePath.includes('/.git/') ||
        filePath.includes('/dist/') ||
        filePath.includes('/out/')) {
      return;
    }

    try {
      let diff = '';
      try {
        diff = await this.git.diff([filePath]);
        if (!diff) {
          diff = await this.git.diff(['HEAD', '--', filePath]);
        }
      } catch {
        const doc = await vscode.workspace.openTextDocument(uri);
        const currentContent = doc.getText();
        const prevContent = this.fileSnapshots.get(filePath) ?? '';
        diff = this.createManualDiff(prevContent, currentContent, filePath);
        this.fileSnapshots.set(filePath, currentContent);
      }

      if (!diff.trim()) return;

      const added = (diff.match(/^\+[^+]/mg) ?? []).length;
      const removed = (diff.match(/^-[^-]/mg) ?? []).length;

      const event: ChangeEvent = {
        id: `${this.sessionId}-${this.events.length}`,
        timestamp: new Date(),
        filePath,
        relativePath: path.relative(this.workspaceRoot, filePath),
        diff,
        linesAdded: added,
        linesRemoved: removed,
      };

      this.events.push(event);
      await this.persist();
      this._onDidChange.fire(event);

    } catch (err) {
      console.error('Agent Auditor capture error:', err);
    }
  }

  private createManualDiff(prev: string, curr: string, filePath: string): string {
    const prevLines = prev.split('\n');
    const currLines = curr.split('\n');
    const lines: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`];

    const maxLen = Math.max(prevLines.length, currLines.length);
    for (let i = 0; i < maxLen; i++) {
      if (prevLines[i] !== currLines[i]) {
        if (prevLines[i] !== undefined) lines.push(`-${prevLines[i]}`);
        if (currLines[i] !== undefined) lines.push(`+${currLines[i]}`);
      }
    }
    return lines.join('\n');
  }

  private _onDidChange = new vscode.EventEmitter<ChangeEvent>();
  readonly onDidChange = this._onDidChange.event;

  getEvents(): ChangeEvent[] { return [...this.events]; }

  getSessionSummary() {
    const files = new Set(this.events.map(e => e.relativePath));
    return {
      sessionId: this.sessionId,
      totalChanges: this.events.length,
      filesModified: files.size,
      fileList: [...files],
      startTime: this.events[0]?.timestamp,
    };
  }

  private async persist() {
    await this.context.workspaceState.update(
      `session-${this.sessionId}`,
      JSON.stringify(this.events)
    );
  }

  dispose() {
    this.watcher.dispose();
    this._onDidChange.dispose();
  }
}