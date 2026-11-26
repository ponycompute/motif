# Pixelorama example projects

These `.pxo` files are copied unchanged from the Pixelorama repository, directory
`Misc/example_pxo_files/` at commit 71c056764adb8d924a811b8033f3dbe757935198:
https://github.com/Orama-Interactive/Pixelorama/tree/71c056764adb8d924a811b8033f3dbe757935198/Misc/example_pxo_files

- `3d_layer_drawing.pxo`: a pixel layer and a 3D layer, three frames, 640x640.
- `animated_layer_effect.pxo`: one pixel layer with animated layer effects, six frames, 64x64.
- `tilemap_with_autotiling.pxo`: one tilemap layer, one frame, 208x64.

They are used by `packages/codecs/src/pxo/decode.test.ts` as a sanity check that real files
import.

## Licence

Pixelorama is distributed under the MIT licence:

```text
MIT License

Copyright (c) 2019-present Orama Interactive and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
