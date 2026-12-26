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
    <header data-over={path === "/"} className="site-header text-ink">
      <div className={`mx-auto grid w-full ${path === "/" ? "lg:!px-[5.6vw]" : "max-w-6xl"} grid-cols-[1fr_auto] items-center gap-x-6 px-4 pt-3 sm:px-6 lg:grid-cols-[auto_1fr_auto] lg:pb-3`}>
      <Link href="/" className="inline-flex min-h-11 items-center gap-2.5 font-display text-[1.75rem] tracking-tight text-ink">
        <Mark />
        <span>MotorPrint</span>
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
                  className={`inline-flex min-h-12 items-center border-b-2 pt-1 font-medium ${
                    active ? "border-[var(--nav-on,var(--color-lefthand))] text-ink" : "border-transparent text-slate hover:border-line hover:text-ink"
                  }`}
                >
                  {t(l.label)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      </div>
    </header>
  );
}

/** A small movement print: rings around a tap. */
export function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9" fill="none" stroke="currentColor">
      <ellipse cx="20" cy="20" rx="17.4" ry="18.6" strokeWidth="1.5" transform="rotate(14 20 20)" />
      <ellipse cx="20" cy="20" rx="12.9" ry="14" strokeWidth="2.2" transform="rotate(14 20 20)" />
      <ellipse cx="20" cy="20" rx="7.9" ry="8.9" strokeWidth="2.8" transform="rotate(14 20 20)" />
      <circle cx="20" cy="20" r="3.4" fill="#ff7a3a" stroke="none" />
    </svg>
  );
}
