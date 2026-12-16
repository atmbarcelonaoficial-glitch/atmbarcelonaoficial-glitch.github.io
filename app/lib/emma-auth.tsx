"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { cloudEmailAuthEnabled, cloudEnabled, getCloudClient, type CloudAccount } from "./emma-cloud";
import { demoEnabled, enterDemoEmail, enterDemoGoogle, restoreDemoAccount, type DemoAccount } from "./emma-demo";

export type EmmaAccount = CloudAccount | DemoAccount;
const preview = demoEnabled && !cloudEnabled;
function authReturnUrl() {
  return new URL(window.location.pathname, window.location.origin).href;
}

export function EmmaAuth({ children }: { children: (account: EmmaAccount | null, onDemoAccount: (account: DemoAccount | null) => void) => ReactNode }) {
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
  return <main className="emma-auth-shell">
    <section className="emma-auth-card" aria-labelledby="emma-auth-title">
      <div className="emma-auth-brand"><i className="emma-pulse" aria-hidden="true" /> Emma</div>
      <h1 id="emma-auth-title">Entra a l’Emma</h1>
      <p>{preview ? "Prova el teu espai de treball i recupera els horaris desats en aquest navegador." : "Crea horaris i recupera els teus projectes i fitxers GTFS des de qualsevol dispositiu."}</p>
      {preview && <div className="emma-demo-notice"><b>Demo local</b> · No s’envien correus ni es connecta amb Google. Fes servir dades de prova.</div>}
      {!preview && <div className="emma-demo-notice"><b>Versió pilot.</b> No hi pugis dades personals de tercers, informació confidencial ni documentació sensible.</div>}
      {!ready ? <p role="status">Comprovant la sessió…</p> : configError ? <p role="alert">{configError}</p>
        : preview ? <DemoSignIn onAccount={setAccount} /> : <EmmaSignIn />}
      {!preview && <button className="emma-auth-switch" type="button" disabled={!ready} onClick={() => setGuest(true)}>Continua sense compte</button>}
      <a className="emma-auth-privacy" href="/privacitat/" target="_blank" rel="noopener noreferrer">Privacitat i condicions d’ús</a>
    </section>
  </main>;
}

function DemoSignIn({ onAccount }: { onAccount: (account: DemoAccount) => void }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState("");

  async function enter(google: boolean) {
    setBusy(true);
    setErrorText("");
    try {
      onAccount(await (google ? enterDemoGoogle() : enterDemoEmail(email, password, creating ? name : undefined)));
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : "No s’ha pogut obrir el compte de prova.");
    } finally { setBusy(false); }
  }

  return <>
    <button className="emma-google" type="button" disabled={busy} onClick={() => enter(true)}>Continua amb Google <small>Simulat</small></button>
    <div className="emma-auth-divider">o amb el teu correu</div>
    <form onSubmit={(event) => { event.preventDefault(); void enter(false); }}>
      {creating && <label>Nom <input type="text" autoComplete="name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>}
      <label>Correu electrònic <input type="email" autoComplete="username" placeholder="tu@exemple.cat" required
        value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Contrasenya <input type="password" autoComplete={creating ? "new-password" : "current-password"}
        required minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <button className="emma-auth-submit" type="submit" disabled={busy}>{busy ? "Un moment…" : creating ? "Crea el compte de prova" : "Inicia sessió"}</button>
    </form>
    <button className="emma-auth-switch" type="button" disabled={busy} onClick={() => { setCreating(!creating); setErrorText(""); setPassword(""); }}>
      {creating ? "Ja tinc un compte" : "Crea un compte amb correu"}
    </button>
    {errorText && <p className="emma-auth-feedback emma-cloud-error" role="alert">{errorText}</p>}
  </>;
}

function EmmaSignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [byPassword, setByPassword] = useState(false);
  const [busy, setBusy] = useState<"email" | "google" | "">("");
  const [sent, setSent] = useState(false);
  const [errorText, setErrorText] = useState("");

  useEffect(() => {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    if (url.searchParams.has("error") || hash.has("error") || url.searchParams.has("code")) {
      const notice = window.setTimeout(() => {
        setErrorText(cloudEmailAuthEnabled ? "No s’ha pogut completar l’accés. Demana un enllaç nou o torna-ho a provar amb Google."
          : "No s’ha pogut completar l’accés amb Google. Torna-ho a provar.");
        history.replaceState(history.state, "", authReturnUrl());
      }, 0);
      return () => window.clearTimeout(notice);
    }
  }, []);

  async function sendLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cloudEmailAuthEnabled) return;
    setBusy("email");
    setErrorText("");
    setSent(false);
    try {
      const { error } = byPassword
        ? await getCloudClient().auth.signInWithPassword({ email: email.trim(), password })
        : await getCloudClient().auth.signInWithOtp({
            email: email.trim(), options: { shouldCreateUser: true, emailRedirectTo: authReturnUrl() },
          });
      if (error) throw error;
      setSent(!byPassword);
    } catch {
      setErrorText(byPassword ? "No s’ha pogut iniciar sessió. Comprova el correu i la contrasenya o entra amb un enllaç."
        : "No s’ha pogut enviar l’enllaç. Comprova l’adreça o torna-ho a provar d’aquí a un minut.");
    } finally {
      setBusy("");
    }
  }

  async function signInWithGoogle() {
    setBusy("google");
    setErrorText("");
    try {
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
    <button className="emma-google" type="button" disabled={Boolean(busy)} onClick={signInWithGoogle}>
      {busy === "google" ? "Obrint Google…" : "Continua amb Google"}
    </button>
    {cloudEmailAuthEnabled && <><div className="emma-auth-divider">o amb el teu correu</div>
    <form onSubmit={sendLink}>
      <label htmlFor="emma-auth-email">Correu electrònic</label>
      <input id="emma-auth-email" type="email" autoComplete="email" placeholder="tu@exemple.cat" required
        value={email} onChange={(event) => { setEmail(event.target.value); setSent(false); }} disabled={Boolean(busy)} />
      {byPassword && <label>Contrasenya<input type="password" autoComplete="current-password" required
        value={password} onChange={(event) => setPassword(event.target.value)} disabled={Boolean(busy)} /></label>}
      <button className="emma-auth-submit" type="submit" disabled={Boolean(busy)}>
        {busy === "email" ? "Un moment…" : byPassword ? "Inicia sessió" : sent ? "Torna a enviar l’enllaç" : "Envia’m un enllaç d’accés"}
      </button>
    </form>
    <button className="emma-auth-switch" type="button" disabled={Boolean(busy)} onClick={() => {
      setByPassword(!byPassword); setPassword(""); setSent(false); setErrorText("");
    }}>{byPassword ? "Entra amb un enllaç" : "Entra amb contrasenya"}</button>
    {sent && <p className="emma-auth-feedback" role="status">Revisa la safata d’entrada i obre l’enllaç en aquest mateix navegador.</p>}</>}
    {errorText && <p className="emma-auth-feedback emma-cloud-error" role="alert">{errorText}</p>}
  </>;
}
