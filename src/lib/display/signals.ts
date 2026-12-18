import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Offers older than this are not answered any more (the display retries with a fresh one). */
const OFFER_TTL_MS = 60_000;
/** Rows older than this are deleted on every new offer. */
const KEEP_MS = 10 * 60_000;
export const MAX_SDP = 20_000;

export const ownerKey = (ownerId: string | null) => ownerId ?? "super";

export async function postOffer(owner: string, offer: string) {
  const supabase = createSupabaseAdminClient();
  await supabase.from("display_signals").delete().lt("created_at", new Date(Date.now() - KEEP_MS).toISOString());
  const { data, error } = await supabase
    .from("display_signals")
    .insert({ owner_key: owner, offer })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/** The answer to one of this owner's offers, or null while unanswered. */
export async function getAnswer(owner: string, id: string) {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("display_signals")
    .select("answer")
    .eq("id", id)
    .eq("owner_key", owner)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.answer as string | null | undefined) ?? null;
}

/** This owner's fresh, unanswered offers (displays waiting to connect). */
export async function listOffers(owner: string) {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("display_signals")
    .select("id,offer")
    .eq("owner_key", owner)
    .is("answer", null)
    .gt("created_at", new Date(Date.now() - OFFER_TTL_MS).toISOString())
    .order("created_at", { ascending: true })
    .limit(5);
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; offer: string }[];
}

/** Answers an offer once; false when it is not this owner's or already answered. */
export async function postAnswer(owner: string, id: string, answer: string) {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("display_signals")
    .update({ answer })
    .eq("id", id)
    .eq("owner_key", owner)
    .is("answer", null)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}
