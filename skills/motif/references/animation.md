# Animating in Motif

## Steps

1. Finish and check the first frame. Every mistake in it is copied to the others.
2. Plan the frames in a line each: what moves, which way, how many pixels.
3. Add the frames, their durations and the tag in one `edit_frames` call. New frames are numbered in order, so later actions in the same call can name them. A four-frame idle whose last frame repeats the second:

   ```json
   {
     "label": "idle frames",
     "actions": [
       { "type": "set_duration", "frame": "F1", "durationMs": 200 },
       { "type": "add", "copyOf": "F1", "durationMs": 200 },
       { "type": "add", "copyOf": "F1", "durationMs": 200 },
       { "type": "add", "copyOf": "F2", "linked": true, "durationMs": 200 },
       { "type": "set_tag", "name": "idle", "fromFrame": "F1", "toFrame": "F4" }
     ]
   }
   ```

   The loop plays from the last frame straight into the first, so do not end on a copy of the first: it would show twice as long.

4. Change only what moves in each frame, always naming `layer` and `frame`.
5. `contact_sheet` with the tag. Cyan outlines mark what changed since the previous frame, and the first frame is compared with the last. Anything outlined that should be still is a mistake.
6. `analyze` with the tag, and read:
   - **identical** between neighbours: you missed a frame, unless it is a held pose.
   - **the loop back to start**: a much bigger change than the other steps means the loop jumps.
   - **the lowest opaque row differs**: right for a jump, wrong for feet on the ground.
7. `contact_sheet` with `showChanges: false`, to judge the art without outlines.

`analyze` compares positions, not drawing. It does not notice an outline pushed off the canvas, a face that lost a pixel, or a gap that opened between body and legs, so look at the sheet as well.

## Recipes

Pixel amounts are for 16x16 to 32x32 sprites.

| Motion | Frames      | Duration each                                       | What changes                                                                                           |
| ------ | ----------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Idle   | 2 to 4      | 150 to 250 ms                                       | Upper body sinks 1 px and returns; feet stay.                                                          |
| Walk   | 4 or 6 to 8 | 80 to 120 ms                                        | Contact, passing, opposite contact, passing. The body is 1 px lower on contacts and higher on passing. |
| Run    | 6 to 8      | 60 to 90 ms                                         | As walk, with a longer stride, a forward lean and a frame with both feet off the ground.               |
| Attack | 4 to 6      | 120 ms wind-up, 40 to 60 ms strike, 100 ms recovery | Uneven timing gives the weight. Hold the wind-up.                                                      |
| Hit    | 2           | 60 to 80 ms                                         | A flash in one light colour, then a 1 px recoil.                                                       |

**Sinking or squashing** (breathing, slimes, landing): `transform` with a `move` step, `dy: 1`, on a region covering only the rows above the part that stays still. The row just below the region is covered and disappears, so the sprite gets a pixel shorter and the base does not move. Choose the boundary so that this row is plain body: if it holds the hands or eyes, they vanish.

**Walking**: keep the legs on their own layer and redraw them in each frame with `paint_grid`. Draw the legs one row up under the body, because the body rises on passing frames and would otherwise leave a transparent gap at the hips. Move the body and head layers together with `transform`. In a side view the far leg is one shade darker, so the two contact frames can be told apart.

**Trailing parts** (hair, cape, tail): do what the body did, one frame later.

## Held and repeated poses

- A pose that comes back later in the loop: `add` with `copyOf` and `linked: true`. Both frames share pixels, so correcting one corrects the other. For the same reason, `unlink` a frame before making it different.
- A layer that stays still while others move: `link` its frames on that layer.
- A there-and-back motion can be a tag with `direction: "pingpong"` instead of repeated frames. A GIF plays it out. A sprite sheet stores each frame once and only names the direction in the `.json`, so use it when the game reads that; otherwise use linked frames and export with `mergeDuplicates: true`.

## Several animations for one character

Keep them in one document: one tag per animation, the same canvas size, the feet on the same row and the body centred on the same column. Check with `contact_sheet` and `frames` naming the first frame of each tag. If an attack needs more room, use `resize_canvas` with `anchor: "bottom"`, which resizes every frame.
