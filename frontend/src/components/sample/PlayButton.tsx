"use client";
import { useI18n } from "@/lib/i18n";

export function PlayButton({ playing, onClick, className = "text-white hover:bg-white/15" }: { playing: boolean; onClick: () => void; className?: string }) {
  const { t } = useI18n();
  return (
    <button type="button" onClick={onClick} className={`inline-flex min-h-12 items-center gap-2 rounded-[var(--radius-control)] px-3 font-bold ${className}`}>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor">
        {playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M3 1.5v13L14 8z" />}
      </svg>
      <span className="pt-0.5">{playing ? t("play.pause") : t("play.play")}</span>
    </button>
  );
}
