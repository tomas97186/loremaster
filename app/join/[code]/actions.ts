"use server";

import { redirect } from "next/navigation";
import { getCurrentUser, signInWithPassword, signUpWithUsername } from "@/lib/db/auth";
import { claimInvite } from "@/lib/live/invites";

export type JoinState = { error: string | null };

async function claimAndGo(userId: string, code: string): Promise<JoinState> {
  const result = await claimInvite(userId, code);
  if ("error" in result) return { error: result.error };
  redirect(`/play/${result.campaignId}`);
}

export async function joinWithNewAccount(code: string, _prev: JoinState, formData: FormData): Promise<JoinState> {
  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");
  const { error, userId } = await signUpWithUsername(username, password);
  if (error || !userId) return { error: error ?? "Registrazione non riuscita." };
  return claimAndGo(userId, code);
}

export async function joinWithLogin(code: string, _prev: JoinState, formData: FormData): Promise<JoinState> {
  const username = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!username || !password) return { error: "Inserisci nome utente e password." };
  const { error, userId } = await signInWithPassword(username, password);
  if (error || !userId) return { error: error ?? "Accesso non riuscito." };
  return claimAndGo(userId, code);
}

export async function joinAsCurrentUser(code: string): Promise<JoinState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sessione scaduta: accedi di nuovo." };
  return claimAndGo(user.id, code);
}
