"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { cloudEmailAuthEnabled, cloudEnabled, getCloudClient, type CloudAccount } from "./emma-cloud";
import { demoEnabled, enterDemoEmail, enterDemoGoogle, restoreDemoAccount, type DemoAccount } from "./emma-demo";
import { submitEmmaEmail } from "./emma-email-auth";
import { EmmaGoogleButton } from "./emma-google-button";

export type EmmaAccount = CloudAccount | DemoAccount;
const preview = demoEnabled && !cloudEnabled;
const googleWebClientId = process.env.NEXT_PUBLIC_EMMA_GOOGLE_WEB_CLIENT_ID;
function authReturnUrl() {
  return new URL(window.location.pathname, window.location.origin).href;
}

export function EmmaAuth({ children, publicFallback }: {
  children: (account: EmmaAccount | null, onDemoAccount: (account: DemoAccount | null) => void) => ReactNode;
  publicFallback?: ReactNode;
}) {
  const [account, setAccount] = useState<EmmaAccount | null>(null);
  const [ready, setReady] = useState(false);
  const [configError, setConfigError] = useState("");
  const [guest, setGuest] = useState(false);

  useEffect(() => {
    if (preview) {
      let active = true;
      (async () => {
        try {
          if (!["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) throw new Error("La demo només es pot obrir en local.");
          const restored = await restoreDemoAccount();
          if (active) setAccount(restored);
        } catch (error) {
          if (active) setConfigError(error instanceof Error ? error.message : "El navegador no permet obrir la demo.");
        } finally {
          if (active) setReady(true);
        }
      })();
      return () => { active = false; };
    }
    if (!cloudEnabled) return;
    try {
      const client = getCloudClient();
      const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
        const user = session?.user;
        const email = user?.email || "";
        const name = [user?.user_metadata?.name, user?.user_metadata?.full_name].find((item) => typeof item === "string" && item.trim())?.trim().slice(0, 100);
        const provider = session?.user.app_metadata.provider as string | undefined;
        setAccount((previous) => !user || user.is_anonymous ? null
          : previous && "client" in previous && previous.id === user.id && previous.email === email && previous.name === name && previous.provider === provider
            ? previous : { client, id: user.id, email, name, provider });
        setReady(true);
      });
      return () => subscription.unsubscribe();
    } catch (error) {
      const notice = window.setTimeout(() => {
        setConfigError(error instanceof Error ? error.message : "No s’ha pogut connectar amb Emma.");
        setReady(true);
      }, 0);
      return () => window.clearTimeout(notice);
    }
  }, []);

  if ((!cloudEnabled && !preview) || account || guest) return children(account, setAccount);
  if (publicFallback) return publicFallback;
  return <main className="emma-auth-shell">
    <section className="emma-auth-card" aria-labelledby="emma-auth-title">
      <header className="emma-auth-brand">
        <strong>Emma</strong><span className="emma-auth-orb" aria-hidden="true"><i className="emma-pulse" /></span>
      </header>
      <div className="emma-auth-body">
        <h1 id="emma-auth-title">Entra a l’Emma</h1>
        <p>{preview ? "Prova el teu espai de treball i recupera els horaris desats en aquest navegador." : "Crea horaris i recupera els teus projectes i fitxers GTFS des de qualsevol dispositiu."}</p>
        {preview && <div className="emma-demo-notice"><b>Demo local</b> · No s’envien correus ni es connecta amb Google. Fes servir dades de prova.</div>}
        {!preview && <div className="emma-demo-notice"><b>Versió pilot.</b> No hi pugis dades personals de tercers, informació confidencial ni documentació sensible.</div>}
        {!ready ? <p role="status">Comprovant la sessió…</p> : configError ? <p role="alert">{configError}</p>
          : <EmmaSignIn onDemoAccount={preview ? setAccount : undefined} />}
        {!preview && <button className="emma-auth-switch" type="button" disabled={!ready} onClick={() => setGuest(true)}>Continua sense compte</button>}
        <a className="emma-auth-privacy" href="/privacitat/">Privacitat i condicions d’ús</a>
      </div>
    </section>
  </main>;
}

function EmmaSignIn({ onDemoAccount }: { onDemoAccount?: (account: DemoAccount) => void }) {
  const [view, setView] = useState<"options" | "login" | "register">("options");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"email" | "google" | "">("");
  const [confirmation, setConfirmation] = useState(false);
  const [errorText, setErrorText] = useState("");
  const focusTarget = useRef<HTMLElement | null>(null);
  const shouldMoveFocus = useRef(false);
  const emailEnabled = Boolean(onDemoAccount || cloudEmailAuthEnabled);
  const creating = view === "register";

  useEffect(() => {
    if (shouldMoveFocus.current) focusTarget.current?.focus();
    shouldMoveFocus.current = false;
  }, [view]);

  useEffect(() => {
    if (onDemoAccount) return;
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    if (url.searchParams.has("error") || hash.has("error") || url.searchParams.has("code")) {
      const notice = window.setTimeout(() => {
        setErrorText("No s’ha pogut completar l’accés. Torna-ho a provar.");
        history.replaceState(history.state, "", authReturnUrl());
      }, 0);
      return () => window.clearTimeout(notice);
    }
  }, [onDemoAccount]);

  function show(next: typeof view) {
    if (busy) return;
    setPassword("");
    setErrorText("");
    setConfirmation(false);
    shouldMoveFocus.current = true;
    setView(next);
  }

  async function sendEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!emailEnabled || view === "options" || busy) return;
    setBusy("email");
    setErrorText("");
    try {
      if (onDemoAccount) {
        onDemoAccount(await enterDemoEmail(email, password, creating ? name : undefined));
      } else {
        const result = await submitEmmaEmail(getCloudClient().auth, { email, password }, creating
          ? { name, redirectTo: authReturnUrl() } : undefined);
        if (result === "confirm") {
          setPassword("");
          setConfirmation(true);
        }
      }
    } catch (error) {
      setErrorText(onDemoAccount && error instanceof Error ? error.message : creating
        ? "No s’ha pogut crear el compte. Comprova les dades o torna-ho a provar més tard."
        : "No s’ha pogut iniciar sessió. Comprova el correu, la contrasenya i que hagis confirmat l’adreça.");
    } finally {
      setBusy("");
    }
  }

  async function signInWithGoogle() {
    if (busy) return;
    setBusy("google");
    setErrorText("");
    try {
      if (onDemoAccount) {
        onDemoAccount(await enterDemoGoogle());
        setBusy("");
        return;
      }
      const { error } = await getCloudClient().auth.signInWithOAuth({
        provider: "google", options: { redirectTo: authReturnUrl() },
      });
      if (error) throw error;
    } catch {
      setErrorText("No s’ha pogut iniciar l’accés amb Google. Torna-ho a provar.");
      setBusy("");
    }
  }

  return <>
    {view === "options" ? <div className="emma-auth-providers">
      {!onDemoAccount && googleWebClientId && /^[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(googleWebClientId)
        ? <EmmaGoogleButton clientId={googleWebClientId} /> : <button className="emma-auth-provider emma-google" type="button" disabled={Boolean(busy)} onClick={signInWithGoogle}>
        <img src="/google-g.svg" height="20" width="20" alt="" />
        <span>{busy === "google" ? "Obrint Google…" : "Continua amb Google"}</span>{onDemoAccount && <small>Simulat</small>}
      </button>}
      <button className="emma-auth-provider" type="button" disabled={Boolean(busy)}
        ref={(node) => { focusTarget.current = node; }} onClick={() => show("login")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" />
        </svg><span>Continua amb correu electrònic</span>
      </button>
    </div> : <section className="emma-auth-email" aria-labelledby="emma-auth-email-title">
      <h2 id="emma-auth-email-title" tabIndex={-1} ref={(node) => { focusTarget.current = node; }}>
        {creating ? "Crea un compte" : "Accés amb correu electrònic"}
      </h2>
      {!emailEnabled ? <p>Encara no està disponible l’accés amb correu. Mentrestant, pots continuar amb Google.</p>
        : confirmation ? <p role="status">Revisa la safata d’entrada i obre l’enllaç per confirmar l’adreça en aquest mateix navegador.</p>
        : <>
          <form onSubmit={sendEmail}>
            {creating && <label>Nom<input autoComplete="name" required maxLength={100} value={name}
              onChange={(event) => setName(event.target.value)} disabled={Boolean(busy)} /></label>}
            <label>Correu electrònic<input type="email" autoComplete="username" placeholder="tu@exemple.cat" required
              value={email} onChange={(event) => setEmail(event.target.value)} disabled={Boolean(busy)} /></label>
            <label>Contrasenya<input type="password" autoComplete={creating ? "new-password" : "current-password"} required
              minLength={creating ? 8 : undefined} maxLength={128} value={password}
              onChange={(event) => setPassword(event.target.value)} disabled={Boolean(busy)} /></label>
            <button type="submit" className="emma-auth-submit" disabled={Boolean(busy)}>
              {busy === "email" ? "Un moment…" : creating ? "Crea el compte" : "Inicia sessió"}
            </button>
          </form>
          <button type="button" className="emma-auth-switch" disabled={Boolean(busy)} onClick={() => show(creating ? "login" : "register")}>
            {creating ? "Ja tinc un compte" : "Crea un compte amb correu"}
          </button>
        </>}
      {confirmation && <button type="button" className="emma-auth-switch" onClick={() => show("login")}>Ja he confirmat el correu</button>}
      <button type="button" className="emma-auth-switch" disabled={Boolean(busy)} onClick={() => show("options")}>Altres opcions d’accés</button>
    </section>}
    {errorText && <p className="emma-auth-feedback emma-cloud-error" role="alert">{errorText}</p>}
  </>;
}
