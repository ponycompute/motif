import { MAX_SPRITE_SIZE } from "@motif/core";
import { DEFAULT_SETTINGS, type Settings } from "@motif/session";
import type { DocumentClient } from "../session/document-client";
import {
  AlphaColorField,
  ColorField,
  NumberField,
  PercentSlider,
  Segmented,
  SettingRow,
  Toggle,
} from "./controls";
import { MOD } from "./shortcuts";

export function EditorTab({
  client,
  settings,
}: {
  client: DocumentClient;
  settings: Settings;
}) {
  const { editor, onion, defaults } = settings;
  const set = client.updateSettings;
  return (
    <>
      <section className="settings-section">
        <h3>Appearance</h3>
        <SettingRow
          label="Theme"
          hint="System follows your computer's light or dark mode."
        >
          <Segmented
            label="Theme"
            value={editor.theme}
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            onChange={(theme) => set({ editor: { theme } })}
          />
        </SettingRow>
      </section>
      <section className="settings-section">
        <h3>Canvas</h3>
        <SettingRow
          label="Pixel grid"
          hint={`Lines between pixels once you zoom in. ${MOD}' toggles it.`}
        >
          <Toggle
            label="Pixel grid"
            checked={editor.showGrid}
            onChange={(showGrid) => set({ editor: { showGrid } })}
          />
        </SettingRow>
        <SettingRow label="Grid colour">
          <AlphaColorField
            label="Grid colour"
            value={editor.gridColor}
            onChange={(gridColor) => set({ editor: { gridColor } })}
          />
        </SettingRow>
        <SettingRow
          label="Transparency checker"
          hint="The squares shown behind transparent pixels."
        >
          <span className="color-pair">
            <ColorField
              label="Light checker squares"
              value={editor.checkerLight}
              onChange={(checkerLight) => set({ editor: { checkerLight } })}
            />
            <ColorField
              label="Dark checker squares"
              value={editor.checkerDark}
              onChange={(checkerDark) => set({ editor: { checkerDark } })}
            />
          </span>
        </SettingRow>
        <SettingRow
          label="Mouse wheel"
          hint={
            editor.wheel === "zoom"
              ? "Scrolling zooms around the cursor."
              : `Scrolling moves the view; pinch or ${MOD} + scroll zooms. Suits a trackpad.`
          }
        >
          <Segmented
            label="Mouse wheel"
            value={editor.wheel}
            options={[
              { value: "zoom", label: "Zoom" },
              { value: "pan", label: "Move" },
            ]}
            onChange={(wheel) => set({ editor: { wheel } })}
          />
        </SettingRow>
      </section>

      <section className="settings-section">
        <h3>Onion skin</h3>
        <SettingRow
          label="Show onion skin"
          hint="Neighbouring frames drawn faintly while you edit one. Also in the timeline."
        >
          <Toggle
            label="Show onion skin"
            checked={onion.enabled}
            onChange={(enabled) => set({ onion: { enabled } })}
          />
        </SettingRow>
        <SettingRow label="Frames before and after">
          <span className="pair">
            <NumberField
              label="Frames before"
              value={onion.before}
              min={0}
              max={4}
              unit="before"
              onCommit={(before) => set({ onion: { before } })}
            />
            <NumberField
              label="Frames after"
              value={onion.after}
              min={0}
              max={4}
              unit="after"
              onCommit={(after) => set({ onion: { after } })}
            />
          </span>
        </SettingRow>
        <SettingRow
          label="Opacity"
          hint="Of the nearest frame; farther ones fade more."
        >
          <PercentSlider
            label="Onion skin opacity"
            value={onion.opacity}
            min={0.05}
            max={0.9}
            onChange={(opacity) => set({ onion: { opacity } })}
          />
        </SettingRow>
        <SettingRow
          label="Colour by direction"
          hint="Earlier frames reddish, later ones bluish."
        >
          <Toggle
            label="Colour by direction"
            checked={onion.tint}
            onChange={(tint) => set({ onion: { tint } })}
          />
        </SettingRow>
      </section>

      <section className="settings-section">
        <h3>New sprites and frames</h3>
        <SettingRow label="Size" hint="What New… starts with.">
          <span className="pair">
            <NumberField
              label="Default width"
              value={defaults.width}
              min={1}
              max={MAX_SPRITE_SIZE}
              unit="×"
              onCommit={(width) => set({ defaults: { width } })}
            />
            <NumberField
              label="Default height"
              value={defaults.height}
              min={1}
              max={MAX_SPRITE_SIZE}
              unit="px"
              onCommit={(height) => set({ defaults: { height } })}
            />
          </span>
        </SettingRow>
        <SettingRow
          label="Keep the palette"
          hint="Start new sprites with the current palette instead of Motif's."
        >
          <Toggle
            label="Keep the palette"
            checked={defaults.keepPalette}
            onChange={(keepPalette) => set({ defaults: { keepPalette } })}
          />
        </SettingRow>
        <SettingRow
          label="Frame length"
          hint="For new sprites and blank new frames; copies keep their own."
        >
          <NumberField
            label="Frame length"
            value={defaults.frameMs}
            min={10}
            max={10_000}
            unit="ms"
            onCommit={(frameMs) => set({ defaults: { frameMs } })}
          />
        </SettingRow>
      </section>

      <div className="settings-footer">
        <button
          type="button"
          className="small-button"
          onClick={() => set(DEFAULT_SETTINGS)}
        >
          Reset to defaults
        </button>
      </div>
    </>
  );
}
