"use client";

import { useEffect, useState } from "react";
import AdminsMaster from "./admins-master";
import EventMaster from "./event-master";
import PinMaster from "./pin-master";
import TemplateMaster from "./template-master";

interface Who {
  role: "super" | "admin";
  name: string;
}

/** /master after login: who is in, their events/templates/PINs, and (main admin) the accounts. */
export default function MasterHome() {
  const [who, setWho] = useState<Who | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/session", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: { authenticated?: boolean } & Partial<Who>) => {
        if (cancelled) return;
        if (!body.authenticated) return window.location.reload();
        setWho({ role: body.role ?? "admin", name: body.name ?? "" });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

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
      <EventMaster />
      <TemplateMaster />
      {who && <PinMaster role={who.role} />}
      {who?.role === "super" && <AdminsMaster />}
    </>
  );
}
