"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n-strings";
import { LanguageSwitcher } from "./LanguageSwitcher";

const links = [
  { href: "/exam", label: "nav.exam" as Key },
  { href: "/test", label: "nav.test" as Key },
  { href: "/demo", label: "nav.demo" as Key },
  { href: "/validation", label: "nav.validation" as Key },
];

export function SiteHeader() {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <header className="mx-auto grid w-full max-w-6xl grid-cols-[1fr_auto] items-center gap-x-6 px-4 pt-3 sm:px-6 lg:grid-cols-[auto_1fr_auto] lg:pb-3">
      <Link href="/" className="inline-flex min-h-11 items-center gap-2.5 text-2xl font-extrabold tracking-tight text-ink">
        <Mark />
        <span className="pt-1">MotorPrint</span>
      </Link>
      <LanguageSwitcher />
      {/* On a phone the links take their own row and scroll sideways, so the header never wraps into a block. */}
      <nav aria-label={t("nav.main")} className="col-span-2 -mx-4 overflow-x-auto px-4 lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:mx-0 lg:justify-self-end lg:px-0">
        <ul className="flex justify-between gap-3 whitespace-nowrap text-[0.9375rem] sm:justify-start sm:gap-7 sm:text-lg">
          {links.map((l) => {
            const active = path === l.href;
            return (
              <li key={l.href}>
                <Link
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex min-h-12 items-center border-b-4 pt-1 font-semibold ${
                    active ? "border-pen text-ink" : "border-transparent text-slate hover:border-line hover:text-ink"
                  }`}
                >
                  {t(l.label)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}

/** Two fingertips and the distance between them: the thing MotorPrint measures. */
export function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="h-9 w-9">
      <rect width="32" height="32" rx="6" fill="#1b39c9" />
      <path d="M10 22 22 10" stroke="#ffd233" strokeWidth="2.6" strokeDasharray="2.6 3" />
      <circle cx="10" cy="22" r="4.4" fill="#fff" />
      <circle cx="22" cy="10" r="4.4" fill="#fff" />
    </svg>
  );
}
