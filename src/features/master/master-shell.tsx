"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

interface Who {
  role: "super" | "admin";
  name: string;
}

const TABS = [
  { href: "/master", label: "Event" },
  { href: "/master/template", label: "Template" },
  { href: "/master/pin", label: "PIN" },
  { href: "/master/admin", label: "Admin photobooth", superOnly: true },
];

/** /master after login: who is in, a menu of master pages, and the current page. */
export default function MasterShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [who, setWho] = useState<Who | null>(null);

  // Checked again on every tab: this shell stays mounted, but the admin session lasts only 2 hours.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/session", { cache: "no-store" })
      .then((response) => {
        // A 503 means "could not check", not "logged out": reloading would discard unsaved edits.
        if (!response.ok) throw new Error("Session check failed.");
        return response.json();
      })
      .then((body: { authenticated?: boolean } & Partial<Who>) => {
        if (cancelled) return;
        if (!body.authenticated) return window.location.reload();
        setWho({ role: body.role ?? "admin", name: body.name ?? "" });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  async function logout() {
    await fetch("/api/admin/session", { method: "DELETE" }).catch(() => undefined);
    window.location.reload();
  }

  return (
    <>
      <div className="master-who">
        <span>{who ? `Masuk sebagai ${who.name}` : "Memuat…"}</span>
        <button className="button button-secondary" type="button" onClick={logout}>Keluar</button>
      </div>
      <nav className="master-tabs" aria-label="Menu master">
        {TABS.filter((tab) => !tab.superOnly || who?.role === "super").map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            className={`master-tab${pathname === tab.href ? " is-active" : ""}`}
            aria-current={pathname === tab.href ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      {children}
    </>
  );
}
