"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n-strings";
import { LanguageSwitcher } from "./LanguageSwitcher";

const links = [
  { href: "/exam", label: "nav.exam" as Key },
  { href: "/test", label: "nav.test" as Key },
  { href: "/validation", label: "nav.validation" as Key },
  { href: "/demo", label: "nav.demo" as Key },
];

export function SiteHeader() {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <header className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
      <Link href="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-ink">
        <Mark />
        MotorPrint
      </Link>
      <div className="flex flex-wrap items-center gap-2">
      <nav aria-label={t("nav.main")}>
        <ul className="flex flex-wrap gap-1">
          {links.map((l) => {
            const active = path === l.href;
            return (
              <li key={l.href}>
                <Link
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-lg px-3 text-[0.95rem] font-semibold ${
                    active ? "bg-ink text-white" : "text-slate hover:bg-mist hover:text-ink"
                  }`}
                >
                  {t(l.label)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <LanguageSwitcher />
      </div>
    </header>
  );
}

function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="h-8 w-8">
      <rect width="32" height="32" rx="9" fill="#10323a" />
      <path
        d="M5 19h4l2-7 3 12 3-15 3 13 2-5h5"
        fill="none"
        stroke="#e0a526"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
