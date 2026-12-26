import { useEffect, useRef } from "react";

/** An RGBA image at its real pixels, enlarged by CSS without smoothing. */
export function PictureCanvas({
  picture,
  label,
  className = "",
  width: shownWidth,
}: {
  picture: { width: number; height: number; rgba: ArrayLike<number> };
  label: string;
  className?: string;
  /** In CSS pixels, where a class cannot say it because it changes. */
  width?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height, rgba } = picture;
  useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context) {
      return;
    }
    const image = new ImageData(width, height);
    image.data.set(rgba);
    context.putImageData(image, 0, 0);
  }, [width, height, rgba]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      width={width}
      height={height}
      className={`pixelated ${className}`}
      style={shownWidth === undefined ? undefined : { width: shownWidth }}
    />
  );
}
