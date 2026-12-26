/** Opens a part of the page as a tag on the editor's timeline: frame numbers, and a named run of them. */
export function TimelineBand({
  id,
  tag,
  title,
  aside,
  color,
}: {
  id: string;
  tag: string;
  title: string;
  aside: string;
  /** The tag's colour, one for each part of the page. */
  color: string;
}) {
  return (
    <div
      id={id}
      className="scroll-mt-14 border-y border-black bg-[#111111] text-white"
    >
      <div
        aria-hidden
        data-nosnippet
        className="flex h-7 overflow-hidden border-b border-[#3a3a3a] text-[#8e8e8e]"
      >
        {Array.from({ length: 72 }, (_, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of numbers.
            key={index}
            className="label grid w-9 shrink-0 place-items-center border-r border-[#3a3a3a]"
          >
            {index + 1}
          </span>
        ))}
      </div>
      <div className="mx-auto max-w-[1240px] px-5 py-12 sm:px-8 md:py-16">
        <div
          className="flex h-7 items-center justify-between px-2.5 text-black"
          style={{ background: color }}
        >
          <span className="label">{tag}</span>
          <span aria-hidden className="label">
            →
          </span>
        </div>
        <h2 className="mt-8 max-w-[34ch] text-balance font-pixel text-[34px] leading-[1.08] sm:text-[46px] lg:text-[54px]">
          {title} <span className="text-[#9a9a9a]">{aside}</span>
        </h2>
      </div>
    </div>
  );
}
