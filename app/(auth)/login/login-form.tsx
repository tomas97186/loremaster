"use client";

import { useActionState, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { signIn, signUp, type AuthState } from "../actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { cn } from "@/lib/utils";

const initialState: AuthState = { error: null };

export function LoginForm() {
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const action = mode === "signIn" ? signIn : signUp;
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <div>
      <div className="relative mb-6 grid grid-cols-2 rounded-xl border border-border bg-surface-2/70 p-1 text-sm">
        <span
          aria-hidden
          className={cn(
            "absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg bg-surface shadow-card ring-1 ring-border transition-transform duration-300 ease-out",
            mode === "signUp" && "translate-x-full",
          )}
        />
        {(["signIn", "signUp"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            aria-pressed={mode === m}
            className={cn(
              "relative rounded-lg py-2 font-medium transition-colors",
              mode === m ? "text-text" : "text-text-muted hover:text-text",
            )}
          >
            {m === "signIn" ? "Accedi" : "Crea account"}
          </button>
        ))}
      </div>

      <form action={formAction}>
        <Field label={mode === "signIn" ? "Email o nome utente" : "Email"} htmlFor="email">
          <Input
            id="email"
            name="email"
            type={mode === "signIn" ? "text" : "email"}
            autoComplete={mode === "signIn" ? "username" : "email"}
            autoCapitalize="none"
            placeholder={mode === "signIn" ? "master@esempio.it o nome utente" : "master@esempio.it"}
            required
          />
        </Field>
        <Field
          label="Password"
          htmlFor="password"
          hint={mode === "signUp" ? "Almeno 8 caratteri." : undefined}
        >
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={mode === "signIn" ? "current-password" : "new-password"}
            required
            minLength={mode === "signUp" ? 8 : undefined}
          />
        </Field>

        {state.error ? (
          <p className="mb-4 animate-fade-in rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
            {state.error}
          </p>
        ) : null}

        <Button type="submit" disabled={pending} size="lg" className="mt-2 w-full">
          {pending ? (
            <>
              <Loader2 className="animate-spin" /> Un attimo…
            </>
          ) : (
            <>
              {mode === "signIn" ? "Accedi" : "Crea account"}
              <ArrowRight />
            </>
          )}
        </Button>
      </form>
    </div>
  );
}
