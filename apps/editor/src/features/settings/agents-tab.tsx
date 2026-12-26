import {
  AGENT_LABELS,
  type AgentName,
  type AgentStatusReport,
} from "@motif/session";
import { useEffect } from "react";
import type { DocumentClient, DocumentState } from "../session/document-client";
import { Check, CircleCheck, CircleX, Info, X } from "../ui/pixel-icons";
import { CopyButton, SettingRow, Toggle } from "./controls";
import { shortPath } from "./paths";

type AgentRow = AgentStatusReport["agents"][number];

type RowState = "connected" | "different" | "outdated" | "missing";

function rowState(row: AgentRow): RowState {
  if (row.command === null) {
    return "missing";
  }
  if (row.command !== row.expected) {
    return "different";
  }
  return row.skills === "current" ? "connected" : "outdated";
}

const STATE_LABEL: Record<RowState, string> = {
  connected: "Connected",
  different: "Set up differently",
  outdated: "Update available",
  missing: "Not connected",
};

const ACTION_LABEL: Record<RowState, string> = {
  connected: "Reconnect",
  different: "Update",
  outdated: "Update",
  missing: "Connect",
};

/** One of the things an agent needs, and whether it has it. */
function Part({ label, ready }: { label: string; ready: boolean }) {
  return (
    <span className={ready ? "agent-part ready" : "agent-part"}>
      {ready ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}
      {label}
      <span className="visually-hidden">
        {ready ? " set up" : " not set up"}
      </span>
    </span>
  );
}

const SCOPE: Record<AgentName, string> = {
  claude: "Every project",
  cursor: "This project",
  gemini: "This project",
  codex: "Every project",
};

function MotifCommandStatus({
  status,
  version,
  installing,
  onInstall,
}: {
  status: AgentStatusReport;
  version: string | undefined;
  installing: boolean;
  onInstall(): void;
}) {
  if (!status.usesMotifCommand) {
    return null;
  }
  const found = status.motifCommand;
  if (!found && status.canInstallCommand) {
    return (
      <div className="callout command-missing">
        <Info size={16} aria-hidden />
        <div>
          <strong>The motif command is not installed yet.</strong> Agents start
          Motif with it. Connecting an agent installs it too, and macOS may ask
          for your password.
        </div>
        <button
          type="button"
          className="small-button"
          disabled={installing}
          onClick={onInstall}
        >
          {installing ? "Installing…" : "Install"}
        </button>
      </div>
    );
  }
  if (!found) {
    return (
      <div className="callout error">
        <CircleX size={16} aria-hidden />
        <div>
          <strong>The motif command is not installed.</strong> Agents start
          Motif with it, so they cannot connect yet. From the Motif repository,
          run <code>bun run install:local</code>.
        </div>
      </div>
    );
  }
  const outdated = version && found.version && found.version !== version;
  return (
    <div className={outdated ? "callout warning" : "callout ok"}>
      {outdated ? (
        <Info size={16} aria-hidden />
      ) : (
        <CircleCheck size={16} aria-hidden />
      )}
      <div>
        <strong>
          motif {found.version ?? ""}{" "}
          {outdated ? "is older than this editor" : "is installed"}
        </strong>{" "}
        <span className="muted">{shortPath(found.path)}</span>
        {outdated && (
          <>
            {" "}
            This editor is {version}. Run <code>bun run install:local</code>{" "}
            again so agents use the same version.
          </>
        )}
      </div>
    </div>
  );
}

export function AgentsTab({
  client,
  state,
}: {
  client: DocumentClient;
  state: DocumentState;
}) {
  useEffect(() => {
    client.requestAgentStatus();
  }, [client]);
  const status = state.agentStatus;
  const project = state.hello?.projectDirectory;
  return (
    <>
      <section className="settings-section">
        <h3>Coding agents</h3>
        <p className="section-intro">
          Connecting sets up everything an agent needs to draw in this project:
          the motif command, its MCP config and Motif's skills. Start the agent
          in the project folder afterwards.
        </p>
        {!status ? (
          <p className="muted">Checking…</p>
        ) : (
          <>
            <MotifCommandStatus
              status={status}
              version={state.hello?.version}
              installing={state.installing !== null}
              onInstall={client.installCommand}
            />
            <ul className="agent-list">
              {status.agents.map((row) => {
                const current = rowState(row);
                const result =
                  state.agentConnected?.agent === row.agent
                    ? state.agentConnected
                    : null;
                return (
                  <li key={row.agent} className={`agent-row ${current}`}>
                    <div className="agent-main">
                      <div className="agent-name">
                        <strong>{AGENT_LABELS[row.agent]}</strong>
                        <span className={`status-chip ${current}`}>
                          {STATE_LABEL[current]}
                        </span>
                      </div>
                      <div className="agent-detail">
                        {SCOPE[row.agent]} ·{" "}
                        <code>{shortPath(row.file, project)}</code>
                      </div>
                      <div className="agent-parts">
                        {status.usesMotifCommand && (
                          <Part
                            label="Command"
                            ready={status.motifCommand !== null}
                          />
                        )}
                        <Part
                          label="MCP"
                          ready={row.command === row.expected}
                        />
                        <Part label="Skills" ready={row.skills === "current"} />
                      </div>
                      {current === "different" && (
                        <div className="agent-detail">
                          Starts Motif with <code>{row.command}</code>.
                          Connecting again changes it to{" "}
                          <code>{row.expected}</code>.
                        </div>
                      )}
                      {result && (
                        <div className="agent-result">
                          {result.changed.length > 0
                            ? "All set. "
                            : "Already set up. "}
                          {result.next}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className={
                        current === "connected"
                          ? "small-button"
                          : "small-button primary"
                      }
                      disabled={state.installing !== null}
                      onClick={() => client.connectAgent(row.agent)}
                    >
                      {state.installing === row.agent
                        ? "Connecting…"
                        : ACTION_LABEL[current]}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
      {state.hello?.chat && (
        <section className="settings-section">
          <h3>Agent chat</h3>
          <p className="section-intro">
            The Agent panel beside the canvas runs Antigravity, Claude or Codex
            in this project. Each one signs in with its own account, set up in a
            terminal.
          </p>
          <SettingRow
            label="Use my Claude login"
            hint={
              <>
                Off, the Claude chat needs <code>ANTHROPIC_API_KEY</code> in
                your shell. On, it may use the account you signed in to Claude
                Code with. Anthropic's terms do not clearly allow a Claude
                subscription in other apps, so this is your call. Applies to the
                next chat you start.
              </>
            }
          >
            <Toggle
              label="Use my Claude login"
              checked={state.settings.agents.claudeSubscription}
              onChange={(claudeSubscription) =>
                client.updateSettings({ agents: { claudeSubscription } })
              }
            />
          </SettingRow>
        </section>
      )}
      <section className="settings-section">
        <h3>Other agents</h3>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-label">MCP command</span>
            <span className="setting-hint">
              For any agent that takes a stdio MCP server, started in the
              project folder.
            </span>
          </div>
          <div className="setting-control">
            <code className="command">{status?.mcpCommand ?? "motif mcp"}</code>
            <CopyButton text={status?.mcpCommand ?? "motif mcp"} label="Copy" />
          </div>
        </div>
      </section>
    </>
  );
}
