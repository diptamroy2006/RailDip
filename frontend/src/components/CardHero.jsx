import innerHeaderImg from "../assets/inner_header.jpg";

export default function CardHero({ title }) {
  return (
    <div className="relative overflow-hidden">
      <div className="rd-container-narrow px-4 pt-5 pb-3 sm:pt-7 sm:pb-4 relative min-h-[112px] sm:min-h-[146px] flex items-end">
        {/* Blended train-at-platform artwork */}
        <div className="absolute right-0 top-0 bottom-0 w-[68%] sm:w-[62%] pointer-events-none select-none overflow-hidden">
          <img
            src={innerHeaderImg}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover object-right rd-hero-blend"
          />
        </div>

        {/* Left headline sitting cleanly above fade */}
        <div className="relative z-10 max-w-[56%] sm:max-w-[52%] pb-1">
          <h1 className="text-[length:calc(26px*var(--rd-fs))] sm:text-[length:calc(32px*var(--rd-fs))] font-extrabold leading-[1.08] tracking-[-0.025em] text-[var(--text-primary)]">
            {title}
          </h1>
        </div>
      </div>
    </div>
  );
}