# PNG fixtures

Small 9x5 PNGs covering every colour type, bit depth, scanline filter and interlacing the
PNG format allows, for `src/png/decode.test.ts`.

`make.py` writes them with Pillow and ImageMagick (`python3 make.py`, in this directory), and
records in `expected.json` the pixels Pillow reads back from each file. The test checks that
Motif's own decoder reads the same pixels, so the reference is a decoder Motif does not share
code with.
