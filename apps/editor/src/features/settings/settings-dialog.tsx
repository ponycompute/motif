import type { Sprite } from "@motif/core";
import { useState } from "react";
import type { DocumentClient, DocumentState } from "../session/document-client";
import { Dialog } from "../ui/dialog";
import {
  Bot,
  Folder,
  Info,
  type PixelIcon,
  SlidersHorizontal,
  X,
} from "../ui/pixel-icons";
import { AboutTab } from "./about-tab";
import { AgentsTab } from "./agents-tab";
import { EditorTab } from "./editor-tab";
import { ProjectTab } from "./project-tab";

type Tab = "editor" | "agents" | "project" | "about";

const TABS: { id: Tab; label: string; icon: PixelIcon }[] = [
  { id: "editor", label: "Editor", icon: SlidersHorizontal },
  { id: "agents", label: "Agents", icon: Bot },
  { id: "project", label: "Project", icon: Folder },
  { id: "about", label: "About", icon: Info },
];

/** The tab shown last time, so reopening settings returns to it. */
let lastTab: Tab = "editor";

interface SettingsDialogProps {
  client: DocumentClient;
  state: DocumentState;
  sprite: Sprite;
  /** The tab to open on, instead of the one shown last time. */
  openTab?: Tab;
  onClose(): void;
  onChangeSize(): void;
  onExport(): void;
}

/** Settings take effect as they are changed; there is nothing to save. */
export function SettingsDialog({
  client,
  state,
  sprite,
  openTab,
  onClose,
  onChangeSize,
  onExport,
}: SettingsDialogProps) {
  const [tab, setTab] = useState<Tab>(openTab ?? lastTab);
  const choose = (next: Tab): void => {
    lastTab = next;
    setTab(next);
  };
  return (
    <Dialog
      title="Settings"
      className="settings"
      showTitle={false}
      onClose={onClose}
    >
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          <h2>Settings</h2>
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="nav-item"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => choose(id)}
            >
              <Icon size={24} aria-hidden />
              {label}
            </button>
          ))}
        </nav>
        <div className="settings-content">
          <header className="settings-header">
            <h2>{TABS.find((each) => each.id === tab)?.label}</h2>
            <button
              type="button"
              className="icon-button"
              aria-label="Close settings"
              onClick={onClose}
            >
              <X size={24} aria-hidden />
            </button>
          </header>
          {state.lastError && (
            <p className="callout error inline">{state.lastError}</p>
          )}
          <div className="settings-body">
            {tab === "editor" && (
              <EditorTab client={client} settings={state.settings} />
            )}
            {tab === "agents" && <AgentsTab client={client} state={state} />}
            {tab === "project" && (
              <ProjectTab
                client={client}
                state={state}
                sprite={sprite}
                onChangeSize={onChangeSize}
                onExport={onExport}
              />
            )}
            {tab === "about" && <AboutTab state={state} />}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
