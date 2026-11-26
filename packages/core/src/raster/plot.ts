/** Receives each pixel a shape covers. Shapes may plot outside the canvas; the receiver clips. */
export type Plot = (x: number, y: number) => void;
