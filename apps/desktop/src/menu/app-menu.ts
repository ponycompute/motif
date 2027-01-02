import { AGENTS, type AgentName } from "@motif/cli/install";
import {
  type BrowserWindow,
  Menu,
  type MenuItemConstructorOptions,
} from "electron";
import { AGENT_LABELS } from "../agents/install-summary";

export interface MenuActions {
  chooseProject(): void;
  openRecent(projectDirectory: string): void;
  clearRecent(): void;
  connectAgent(agent: AgentName, window: BrowserWindow | undefined): void;
  copyMcpCommand(): void;
  openSettings(window: BrowserWindow | undefined): void;
  openExport(window: BrowserWindow | undefined): void;
}

export interface RecentEntry {
  projectDirectory: string;
  label: string;
}

export function setAppMenu(recent: RecentEntry[], actions: MenuActions): void {
  const isMac = process.platform === "darwin";
  const recentItems: MenuItemConstructorOptions[] =
    recent.length === 0
      ? [{ label: "No Recent Projects", enabled: false }]
      : [
          ...recent.map(
            (entry): MenuItemConstructorOptions => ({
              label: entry.label,
              click: () => actions.openRecent(entry.projectDirectory),
            }),
          ),
          { type: "separator" },
          { label: "Clear Menu", click: actions.clearRecent },
        ];

  const settingsItem: MenuItemConstructorOptions = {
    label: "Settings…",
    accelerator: "CmdOrCtrl+,",
    click: (_item, window) =>
      actions.openSettings(window as BrowserWindow | undefined),
  };
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: "Motif",
            submenu: [
              { role: "about" },
              { type: "separator" },
              settingsItem,
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "Open Project…",
          accelerator: "CmdOrCtrl+O",
          click: actions.chooseProject,
        },
        { label: "Open Recent", submenu: recentItems },
        { type: "separator" },
        {
          label: "Export…",
          accelerator: "CmdOrCtrl+Shift+E",
          click: (_item, window) =>
            actions.openExport(window as BrowserWindow | undefined),
        },
        ...(isMac ? [] : [{ type: "separator" } as const, settingsItem]),
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    { role: "viewMenu" },
    {
      label: "Agents",
      submenu: [
        ...AGENTS.map(
          (agent): MenuItemConstructorOptions => ({
            label: `Connect ${AGENT_LABELS[agent]}`,
            click: (_item, window) =>
              actions.connectAgent(agent, window as BrowserWindow | undefined),
          }),
        ),
        { type: "separator" },
        { label: "Copy MCP Command", click: actions.copyMcpCommand },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
