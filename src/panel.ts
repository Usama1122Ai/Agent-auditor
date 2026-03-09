import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { AuditorSession, ChangeEvent } from './session';
import { summarizeChange, summarizeSession } from './summarizer';

export class AuditorPanel {
  public static currentPanel: AuditorPanel | undefined;
  private readonly _panel: vscode.WebviewPanel;
  private _disposables: vscode.Disposable[] = [];

  static createOrShow(extensionUri: vscode.Uri, session: AuditorSession) {
    const column = vscode.window.activeTextEditor
      ? vscode.ViewColumn.Beside
      : vscode.ViewColumn.One;

    if (AuditorPanel.currentPanel) {
      AuditorPanel.currentPanel._panel.reveal(column);
      AuditorPanel.currentPanel._session = session;
      AuditorPanel.currentPanel._refresh();
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'agentAuditor',
      'Agent Auditor',
      column,
      {
        enableScripts: true,
        localResourceRoots: [extensionUri]
      }
    );

    AuditorPanel.currentPanel = new AuditorPanel(panel, extensionUri, session);
  }

  constructor(
    panel: vscode.WebviewPanel,
    private extensionUri: vscode.Uri,
    private _session: AuditorSession
  ) {
    this._panel = panel;
    this._panel.webview.html = this._getHtml([]);
    this._refresh();

    this._session.onDidChange(async (event) => {
      this._panel.webview.postMessage({
        type: 'newChange',
        event: { ...event, summary: null, analyzing: true }
      });

      const context = await this._getSessionContext();
      const summary = await summarizeChange(event, context);

      this._panel.webview.postMessage({
        type: 'updateChange',
        eventId: event.id,
        summary
      });
    });

    this._panel.webview.onDidReceiveMessage(async msg => {
      if (msg.type === 'setContext') {
        await this._panel.webview.postMessage({
          type: 'contextSaved',
          value: msg.value
        });
      }
      if (msg.type === 'generateReport') {
        const events = this._session.getEvents();
        const context = msg.context;
        const report = await summarizeSession(events, context);
        this._panel.webview.postMessage({ type: 'report', content: report });
      }
    }, null, this._disposables);

    this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
  }

  private async _getSessionContext(): Promise<string> {
    return '';
  }

  private async _refresh() {
    const events = this._session.getEvents();
    this._panel.webview.html = this._getHtml(events);
  }

  private _getHtml(events: ChangeEvent[]): string {
    const htmlPath = path.join(this.extensionUri.fsPath, 'src', 'webview.html');
    if (fs.existsSync(htmlPath)) {
      return fs.readFileSync(htmlPath, 'utf-8');
    }
    return this._getInlineHtml(events);
  }

  private _getInlineHtml(events: ChangeEvent[]): string {
    return `<!DOCTYPE html><html><body>
      <h1>Agent Auditor</h1>
      <p>${events.length} changes recorded</p>
    </body></html>`;
  }

  dispose() {
    AuditorPanel.currentPanel = undefined;
    this._panel.dispose();
    this._disposables.forEach(d => d.dispose());
  }
}