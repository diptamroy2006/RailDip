import { ArrowLeft, MoreVertical } from "lucide-react";
import logoImg from "../assets/logo.png";

export default function AppHeader({
  title,
  subtitle,
  isHome = false,
  onBack,
  onOpenSidebar,
  rightAction,
}) {
  return (
    <header className="rd-header-shine sticky top-0 z-40">
      <div className="rd-container px-4 py-3 flex items-center justify-between gap-3">
        {isHome ? (
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={logoImg}
              alt="RailDip"
              className="w-8 h-8 object-contain shrink-0 drop-shadow-[0_2px_6px_rgba(253,230,138,0.45)]"
            />
            <span className="text-[20px] font-extrabold tracking-[-0.02em] text-[#fffaf4] truncate">
              RailDip
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Go back"
                className="w-9 h-9 rounded-[8px] bg-white/12 hover:bg-white/22 flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}

            <div className="min-w-0 flex-1">
              <div className="text-[16px] sm:text-[17px] font-bold leading-tight truncate">
                {title}
              </div>
              {subtitle && (
                <div className="text-[12px] text-white/80 truncate mt-0.5">{subtitle}</div>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0">
          {rightAction}

          {isHome && onOpenSidebar && (
            <button
              type="button"
              onClick={onOpenSidebar}
              aria-label="Open menu"
              className="w-9 h-9 rounded-[8px] bg-white/12 hover:bg-white/22 flex items-center justify-center transition cursor-pointer"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}