import { TEMPLATE_STORAGE_KEY } from "@/lib/client/storage-keys";
import { BUILTIN_TEMPLATE, type PhotoTemplate } from "./model";

/** Browser-side: all templates (built-in first). Throws when the API cannot be reached. */
export async function fetchTemplates(): Promise<PhotoTemplate[]> {
  const response = await fetch("/api/templates", { cache: "no-store" });
  if (!response.ok) throw new Error("Daftar template tidak dapat dimuat.");
  const body: { templates?: PhotoTemplate[] } = await response.json();
  return body.templates?.length ? body.templates : [BUILTIN_TEMPLATE];
}

/** Template chosen in /setup on this device; the built-in one when nothing was chosen yet. */
export function getSelectedTemplateId() {
  return window.localStorage.getItem(TEMPLATE_STORAGE_KEY) || BUILTIN_TEMPLATE.id;
}
