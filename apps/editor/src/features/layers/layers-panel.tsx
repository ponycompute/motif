import type { Sprite } from "@motif/core";
import type { DocumentClient } from "../session/document-client";

interface LayersPanelProps {
  client: DocumentClient;
  sprite: Sprite;
  activeLayer: string;
  onSelect(layerId: string): void;
}

/** The layer stack, top layer first, as it is drawn. */
export function LayersPanel({
  client,
  sprite,
  activeLayer,
  onSelect,
}: LayersPanelProps) {
  const layers = [...sprite.layers].reverse();
  return (
    <section className="panel">
      <div className="panel-header">
        <h2>Layers</h2>
        <button
          type="button"
          onClick={() => client.submit("Add layer", [{ type: "add_layer" }])}
        >
          Add
        </button>
      </div>
      <ul className="rows">
        {layers.map((layer) => (
          <li
            key={layer.id}
            className={layer.id === activeLayer ? "row active" : "row"}
          >
            <button
              type="button"
              className="icon"
              aria-pressed={layer.visible}
              aria-label={
                layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`
              }
              title={layer.visible ? "Hide" : "Show"}
              onClick={() =>
                client.submit(
                  layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`,
                  [
                    {
                      type: "update_layer",
                      layer: layer.id,
                      visible: !layer.visible,
                    },
                  ],
                )
              }
            >
              {layer.visible ? "●" : "○"}
            </button>
            <button
              type="button"
              className="row-main"
              aria-current={layer.id === activeLayer}
              onClick={() => onSelect(layer.id)}
            >
              <span>{layer.name}</span>
              <span className="id">{layer.id}</span>
            </button>
            <button
              type="button"
              className="icon"
              disabled={sprite.layers.length === 1}
              aria-label={`Delete ${layer.name}`}
              title="Delete layer"
              onClick={() =>
                client.submit(`Delete ${layer.name}`, [
                  { type: "remove_layer", layer: layer.id },
                ])
              }
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
