import { BUILTIN_TEMPLATE, type PhotoTemplate } from "./model";

/** Browser-side: all templates (built-in first). Throws when the API cannot be reached. */
export async function fetchTemplates(forKiosk = false): Promise<PhotoTemplate[]> {
  const response = await fetch(`/api/templates${forKiosk ? "?for=kiosk" : ""}`, { cache: "no-store" });
  if (!response.ok) throw new Error("Daftar template tidak dapat dimuat.");
  const body: { templates?: PhotoTemplate[] } = await response.json();
  return body.templates?.length ? body.templates : [BUILTIN_TEMPLATE];
}
