"use client";

import { useActionState, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { joinAsCurrentUser, joinWithLogin, joinWithNewAccount, type JoinState } from "./actions";

const initial: JoinState = { error: null };

export function JoinForms({ code, currentUser }: { code: string; currentUser: string | null }) {
  const [mode, setMode] = useState<"new" | "login">("new");
  const [newState, newAction, newPending] = useActionState(joinWithNewAccount.bind(null, code), initial);
  const [loginState, loginAction, loginPending] = useActionState(joinWithLogin.bind(null, code), initial);
  const [meState, meAction, mePending] = useActionState(() => joinAsCurrentUser(code), initial);

  if (currentUser) {
    return (
      <form action={meAction}>
        <p className="mb-4 text-sm text-text-muted">
          Hai già effettuato l&apos;accesso come <strong className="text-text">{currentUser}</strong>.
        </p>
        {meState.error ? <ErrorBox message={meState.error} /> : null}
        <Button type="submit" size="lg" className="w-full" disabled={mePending}>
          {mePending ? <Loader2 className="animate-spin" /> : null}
          Gioca con questo account <ArrowRight />
        </Button>
      </form>
    );
  }

  const isNew = mode === "new";
  const state = isNew ? newState : loginState;
  const pending = isNew ? newPending : loginPending;

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 rounded-xl border border-border bg-surface-2/70 p-1 text-sm">
        {(["new", "login"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={cn(
              "rounded-lg py-2 font-medium transition-colors",
              mode === m ? "bg-surface text-text shadow-card ring-1 ring-border" : "text-text-muted",
            )}
          >
            {m === "new" ? "Nuovo account" : "Ho già un account"}
          </button>
        ))}
      </div>
      <form action={isNew ? newAction : loginAction} key={mode}>
        <Field
          label={isNew ? "Nome utente" : "Nome utente o email"}
          htmlFor="username"
          hint={isNew ? "Lettere, numeri, punto, trattino o underscore (3-32)." : undefined}
        >
          <Input
            id="username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            required
            minLength={isNew ? 3 : undefined}
            maxLength={isNew ? 32 : undefined}
            pattern={isNew ? "[a-zA-Z0-9._\\-]{3,32}" : undefined}
          />
        </Field>
        <Field label="Password" htmlFor="password" hint={isNew ? "Almeno 8 caratteri." : undefined}>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={isNew ? "new-password" : "current-password"}
            required
            minLength={isNew ? 8 : undefined}
          />
        </Field>
        {state.error ? <ErrorBox message={state.error} /> : null}
        <Button type="submit" size="lg" className="mt-2 w-full" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {isNew ? "Crea account e gioca" : "Accedi e gioca"} <ArrowRight />
        </Button>
      </form>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <p className="mb-4 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{message}</p>
  );
}
