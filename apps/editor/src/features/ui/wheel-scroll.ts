interface Wheel {
  deltaX: number;
  deltaY: number;
  currentTarget: { scrollLeft: number };
}

/** Lets a plain mouse wheel move a bar that only scrolls sideways. */
export function scrollSideways(event: Wheel): void {
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
    event.currentTarget.scrollLeft += event.deltaY;
  }
}
