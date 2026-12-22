"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

type AuthUser = { id: string; email: string | null; displayName?: string | null };
type AuthMode = "login" | "register" | "recover" | "reset" | "profile";

async function responseError(response: Response) {
  try {
    const body = await response.json() as { detail?: unknown };
    return typeof body.detail === "string" ? body.detail : `Request failed (HTTP ${response.status}).`;
  } catch {
    return `Request failed (HTTP ${response.status}).`;
  }
}

function authChanged(user: AuthUser | null) {
  window.dispatchEvent(new CustomEvent("tei-auth-change", { detail: user }));
}

export function AuthWorkspace({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("reason") === "idle") setNotice("You were signed out after 10 minutes of inactivity. Sign in again to continue.");
  }, []);

  useEffect(() => {
    let active = true;
    if (mode === "reset") {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const token = params.get("access_token") ?? "";
      queueMicrotask(() => {
        if (!active) return;
        setAccessToken(token);
        if (!token || params.get("type") !== "recovery") {
          setError("This recovery link is invalid or expired. Request a new link.");
        }
        window.history.replaceState(null, "", window.location.pathname);
      });
    }
    if (mode === "profile") {
      fetch("/api/research-auth/profile", { cache: "no-store" })
        .then(async response => {
          if (!response.ok) throw new Error(await responseError(response));
          return response.json() as Promise<{ user: AuthUser }>;
        })
        .then(payload => {
          if (!active) return;
          setUser(payload.user);
          setEmail(payload.user.email ?? "");
          setDisplayName(payload.user.displayName ?? "");
        })
        .catch(cause => {
          if (active) setError(cause instanceof Error ? cause.message : "Could not load the profile.");
        });
    }
    return () => { active = false; };
  }, [mode]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (mode === "reset" && password !== confirmation) {
        throw new Error("The new passwords do not match.");
      }
      const endpoint = {
        login: "/api/research-auth/login",
        register: "/api/research-auth/register",
        recover: "/api/research-auth/recover",
        reset: "/api/research-auth/reset",
        profile: "/api/research-auth/profile",
      }[mode];
      const payload = mode === "register"
        ? { email, password, displayName }
        : mode === "login"
          ? { email, password }
          : mode === "recover"
            ? { email }
            : mode === "reset"
              ? { accessToken, password }
              : { displayName };
      if (mode === "reset" && password.length < 12) {
        throw new Error("Use a password of at least 12 characters.");
      }
      const response = await fetch(endpoint, {
        method: mode === "profile" ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as {
        user?: AuthUser | null;
        confirmationRequired?: boolean;
        message?: string;
      };

      if (mode === "login") {
        authChanged(result.user ?? null);
        const next = new URLSearchParams(window.location.search).get("next") ?? "/";
        router.push(next.startsWith("/") && !next.startsWith("//") ? next : "/");
      } else if (mode === "register") {
        if (result.user && !result.confirmationRequired) {
          authChanged(result.user);
          router.push("/");
        } else {
          setNotice("Account created. Check your email to confirm the address before signing in.");
        }
      } else if (mode === "recover") {
        setNotice(result.message ?? "If an account exists for that email, a recovery link will arrive shortly.");
      } else if (mode === "reset") {
        setNotice("Password updated. You can now sign in with the new password.");
        setPassword("");
        setConfirmation("");
      } else {
        const updated = { ...user, displayName } as AuthUser;
        setUser(updated);
        authChanged(updated);
        setNotice("Profile saved.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  const title = {
    login: "Sign in to TEI",
    register: "Create your account",
    recover: "Recover your password",
    reset: "Set a new password",
    profile: "Your account",
  }[mode];
  const description = {
    login: "Access your saved research and authorized issuer workspaces.",
    register: "Create an account to save personal research and calculations.",
    recover: "We will send a recovery link if an account matches this email.",
    reset: "Choose a new password to restore access to your account.",
    profile: "Update account presentation details. This does not change your permissions.",
  }[mode];

  return (
    <main className="tei-auth-page">
      <section className="tei-auth-card">
        <img className="tei-auth-logo" src="/tei-logo.webp" alt="Tanzania Equity Intelligence" width={112} height={112} />
        <Link className="tei-auth-back" href="/">← TEI workspace</Link>
        <span className="tei-auth-eyebrow">SECURE ACCOUNT ACCESS</span>
        <h1>{title}</h1>
        <p>{description}</p>
        {error ? <div className="tei-auth-error" role="alert">{error}</div> : null}
        {notice ? <div className="tei-auth-notice" role="status">{notice}</div> : null}

        <form onSubmit={submit}>
          {mode === "profile" ? (
            <label>
              Email address
              <input value={email} readOnly aria-readonly="true" />
            </label>
          ) : null}
          {mode === "register" || mode === "profile" ? (
            <label>
              Display name
              <input
                autoComplete="name"
                maxLength={120}
                required
                value={displayName}
                onChange={event => setDisplayName(event.target.value)}
              />
            </label>
          ) : null}
          {mode !== "reset" && mode !== "profile" ? (
            <label>
              Email address
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={event => setEmail(event.target.value)}
              />
            </label>
          ) : null}
          {mode === "login" || mode === "register" ? (
            <label>
              Password
              <input
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={mode === "register" ? 12 : 1}
                maxLength={256}
                required
                value={password}
                onChange={event => setPassword(event.target.value)}
              />
              {mode === "register" ? <small>Use at least 12 characters.</small> : null}
            </label>
          ) : null}
          {mode === "reset" ? (
            <>
              <label>
                New password
                <input type="password" autoComplete="new-password" minLength={12} maxLength={256} required value={password} onChange={event => setPassword(event.target.value)} />
              </label>
              <label>
                Confirm new password
                <input type="password" autoComplete="new-password" minLength={12} maxLength={256} required value={confirmation} onChange={event => setConfirmation(event.target.value)} />
              </label>
            </>
          ) : null}
          <button type="submit" disabled={busy || (mode === "reset" && !accessToken)}>
            {busy ? "Working…" : {
              login: "Sign in",
              register: "Create account",
              recover: "Send recovery link",
              reset: "Update password",
              profile: "Save profile",
            }[mode]}
          </button>
        </form>

        <nav className="tei-auth-links" aria-label="Account options">
          {mode === "login" ? <>
            <Link href="/forgot-password">Forgot password?</Link>
            <Link href="/register">Create account</Link>
          </> : null}
          {mode === "register" ? <Link href="/login">Already have an account? Sign in</Link> : null}
          {mode === "recover" || mode === "reset" ? <Link href="/login">Return to sign in</Link> : null}
          {mode === "profile" ? <Link href="/">Return to workspace</Link> : null}
        </nav>
      </section>
    </main>
  );
}
