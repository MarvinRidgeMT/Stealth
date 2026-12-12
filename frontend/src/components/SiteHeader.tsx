"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LanguageSwitcher } from "./LanguageSwitcher";

const links = [
  { href: "/exam", label: "Full check" },
  { href: "/test", label: "Quick tap test" },
  { href: "/validation", label: "Accuracy" },
  { href: "/demo", label: "Demo patient" },
];

export function SiteHeader() {
  const path = usePathname();
  return (
    <header className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
      <Link href="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-ink">
        <Mark />
        MotorPrint
      </Link>
      <div className="flex flex-wrap items-center gap-2">
      <nav aria-label="Main">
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
                  {l.label}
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
