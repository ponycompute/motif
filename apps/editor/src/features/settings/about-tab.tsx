import type { DocumentState } from "../session/document-client";
import { shareableAddress } from "../window/title-bar";
import { CopyButton, SettingRow } from "./controls";
import { SHORTCUTS } from "./shortcuts";
import { PIXELARTICONS_LICENSE } from "./third-party-licenses";

export function AboutTab({ state }: { state: DocumentState }) {
  const address = shareableAddress();
  return (
    <>
      <section className="settings-section">
        <h3>Motif</h3>
        <SettingRow label="Version">
          <span className="value">{state.hello?.version ?? "…"}</span>
        </SettingRow>
        <SettingRow
          label="Editor address"
          hint="Open it in a browser to edit the same document. It carries this project's access key, so keep it to yourself."
        >
          <CopyButton text={address} label="Copy address" />
        </SettingRow>
      </section>
      <section className="settings-section">
        <h3>Keyboard shortcuts</h3>
        <div className="shortcut-groups">
          {SHORTCUTS.map(({ group, items }) => (
            <div key={group} className="shortcut-group">
              <h4>{group}</h4>
              <dl>
                {items.map((item) => (
                  <div key={item.action} className="shortcut">
                    <dt>
                      <kbd>{item.keys}</kbd>
                    </dt>
                    <dd>{item.action}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </section>
      <section className="settings-section">
        <h3>Credits</h3>
        <details className="license-notice">
          <summary>Icons based on Pixelarticons (MIT)</summary>
          <pre>{PIXELARTICONS_LICENSE}</pre>
        </details>
      </section>
    </>
  );
}
