/** The editor's named pointer (see its agent-cursors.tsx), at a share of its parent's size. */
export function AgentCursor({
  name,
  note,
  x,
  y,
  color = "#c58bff",
}: {
  name: string;
  note?: string;
  x: number;
  y: number;
  color?: string;
}) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute z-10 transition-[left,top] duration-500 ease-out motion-reduce:transition-none"
      style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
    >
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="absolute -left-[3px] -top-[3px]"
      >
        <path
          d="M3 3L21.5 9.5L13 12.5L9.5 21.5Z"
          fill={color}
          stroke="#000"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      <span
        className="absolute left-4 top-4 block whitespace-nowrap border border-black px-2 py-0.5 font-pixel text-[13px] leading-tight text-black shadow-[2px_2px_0_#000]"
        style={{ background: color }}
      >
        <span className="block font-semibold">{name}</span>
        {note && <span className="block">{note}</span>}
      </span>
    </span>
  );
}
