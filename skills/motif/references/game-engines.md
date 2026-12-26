# Using Motif exports in a game

Look at how the project loads its existing sprites and do the same. This covers what is particular to Motif's files.

## The sprite sheet's .json

It follows Aseprite's array layout, so it can be read with little code:

- `frames[]`, in order: `frame` (rectangle in the PNG), `duration` in ms, `filename` as the frame's number in the sheet (`"0"`, `"1"`, ...), and `spriteSourceSize` and `sourceSize` for trimmed frames.
- `meta.frameTags[]`: `name`, `from`, `to` (indices into `frames`, both included) and `direction`.
- `meta.slices[]`: `name`, and in `keys[0]` the `bounds`, `center` for a nine-slice, and `pivot`.

With `tag`, only that tag's frames are written. Without it one sheet holds every animation, which is usually what a character needs.

## Export options

| Need                                                      | Option                                                    |
| --------------------------------------------------------- | --------------------------------------------------------- |
| Neighbouring frames bleed in at the edges                 | `padding: 1`                                              |
| The engine cuts by a fixed cell size, without the `.json` | no `padding`, no `trim`, and set `columns`                |
| Smallest file, and the loader understands trimmed frames  | `trim: true`, `layout: "packed"`, `mergeDuplicates: true` |
| Equipment or parts animated separately                    | `splitLayers: true`                                       |

## Crisp pixels

Blurry sprites in a game come from its texture filter, not from the export. Set nearest-neighbour filtering: `pixelArt: true` in Phaser's config, Filter Mode "Point" and no compression in Unity, Texture Filter "Nearest" in Godot, `image-rendering: pixelated` in CSS. Enlarge by whole numbers.

## Phaser

The Aseprite loader reads the files as they are, and makes one animation per tag:

```js
this.load.aseprite("slime", "assets/slime.png", "assets/slime.json"); // preload

const slime = this.add.sprite(x, y, "slime"); // create
this.anims.createFromAseprite("slime", null, slime);
slime.play({ key: "idle", repeat: -1 });
```

- An animation's key is the tag's name alone. The third argument keeps the animations on that sprite; without it they are shared by the whole game, and a second sheet that also has an `idle` does not get its own.
- Frames that belong to no tag get no animation, so tag every animation before exporting.
- Do not use `splitLayers` here: its frames are named `"<sprite name> (<layer>) <number>"`, which the loader does not look for.
- Motif 0.1.6 and earlier named frames `"slime 0"`, which `createFromAseprite` cannot find. If a sprite stays on its first frame with "has no frame" warnings, export the sheet again with a newer Motif. Game code that asks for a frame by such a name then needs the number instead: `"slime 0"` becomes `"0"`.

## Pivots, hit boxes and UI panels

Slices carry them, set with `edit_slices`. Values of `center` and `pivot` count from the slice's own corner. One shape applies to every frame.

- **Pivot**: a slice covering the canvas with `pivot` between the feet, so the character stands where the game puts it.
- **Hit box**: a slice named for its use, such as `hitbox`, drawn inside the silhouette.
- **Nine-slice panel**: `center` is the part that stretches. Keep corners and decoration outside it, and keep what is inside plain enough to repeat.

## Keeping files up to date

Export with `remember: true`, commit `.motif/` with the game, and `motif export` writes the files again in a build script or CI, with no editor running.
