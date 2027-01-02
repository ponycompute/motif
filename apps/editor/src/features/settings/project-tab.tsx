import { describeExportTarget, type Sprite } from "@motif/core";
import { useState } from "react";
import type { DocumentClient, DocumentState } from "../session/document-client";
import { IconButton } from "../ui/icon-button";
import { Trash } from "../ui/pixel-icons";
import { SettingRow } from "./controls";
import { FILE_MANAGER } from "./shortcuts";

function NameField({
  name,
  onRename,
}: {
  name: string;
  onRename(name: string): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (): void => {
    const next = draft?.trim();
    setDraft(null);
    if (next && next !== name) {
      onRename(next);
    }
  };
  return (
    <input
      className="text-field"
      aria-label="Document name"
      maxLength={80}
      value={draft ?? name}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit();
        } else if (event.key === "Escape") {
          setDraft(null);
        }
      }}
    />
  );
}

export function ProjectTab({
  client,
  state,
  sprite,
  onChangeSize,
  onExport,
}: {
  client: DocumentClient;
  state: DocumentState;
  sprite: Sprite;
  onChangeSize(): void;
  onExport(): void;
}) {
  const targets = sprite.exportTargets;
  const project = state.hello?.projectDirectory;
  return (
    <>
      <section className="settings-section">
        <h3>Document</h3>
        <SettingRow label="Name" hint="Shown in the title bar and to agents.">
          <NameField
            name={sprite.name}
            onRename={(name) =>
              client.submit(`Rename to ${name}`, [
                { type: "set_sprite_name", name },
              ])
            }
          />
        </SettingRow>
        <SettingRow
          label="Canvas size"
          hint="Every layer and frame; the drawing is kept."
        >
          <span className="value">
            {sprite.width}×{sprite.height}
          </span>
          <button type="button" className="small-button" onClick={onChangeSize}>
            Change…
          </button>
        </SettingRow>
        <SettingRow
          label="Project folder"
          hint={
            <code className="path">{state.hello?.projectDirectory ?? "…"}</code>
          }
        >
          <button
            type="button"
            className="small-button"
            onClick={client.revealProject}
          >
            {FILE_MANAGER}
          </button>
        </SettingRow>
      </section>

      <section className="settings-section">
        <h3>Remembered exports</h3>
        <p className="section-intro">
          Files written into the project whenever you export again. You or an
          agent add them when exporting; <code>motif export</code> writes them
          from a terminal or build script.
        </p>
        {targets.length === 0 ? (
          <p className="muted">
            None yet. Choose Export… and tick “Remember this export”, or ask
            your agent to export into the project and remember it.
          </p>
        ) : (
          <ul className="export-list">
            {targets.map((target) => (
              <li key={target.path}>
                <span className={`format ${target.format}`}>
                  {target.format}
                </span>
                <span className="export-path">
                  {describeExportTarget(target).replace(/^\w+ → /, "")}
                </span>
                <IconButton
                  icon={Trash}
                  label={`Stop exporting to ${target.path}`}
                  className="compact"
                  onClick={() =>
                    client.submit(`Forget export ${target.path}`, [
                      { type: "remove_export_target", path: target.path },
                    ])
                  }
                />
              </li>
            ))}
          </ul>
        )}
        <div className="settings-footer start">
          <button type="button" className="small-button" onClick={onExport}>
            Export…
          </button>
          <button
            type="button"
            className="small-button primary"
            disabled={targets.length === 0}
            onClick={client.runExports}
          >
            Export all now
          </button>
          {state.exported && (
            <ul className="export-result">
              {state.exported.map((line) => (
                <li key={line}>
                  Wrote {project ? line.replaceAll(`${project}/`, "") : line}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
