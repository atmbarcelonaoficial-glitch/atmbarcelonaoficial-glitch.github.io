"use client";

import { useState, type FormEvent } from "react";
import type { EmmaAccount } from "./emma-auth";
import { deleteDemoAccount } from "./emma-demo";
import { EmmaInfoHeading, EmmaPanel, EmmaProfileHeading } from "./emma-workspace";
import { cloudEmailAuthEnabled, cloudSupportEnabled, type CloudAccount } from "./emma-cloud";

export function EmmaSupport({ account, viewerEmail }: { account: EmmaAccount; viewerEmail?: never } | { account?: never; viewerEmail?: string }) {
  const demo = account && "demo" in account;
  const guest = !account && viewerEmail === undefined;
  const available = !guest && Boolean(demo || cloudSupportEnabled);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [errorText, setErrorText] = useState("");
  const busy = state === "sending";

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!available || !account || busy) return;
    const body = { subject: subject.trim(), message: message.trim() };
    if (body.subject.length < 3 || body.message.length < 10) {
      setState("error");
      setErrorText("Escriu un assumpte d’almenys 3 caràcters i un missatge d’almenys 10.");
      return;
    }
    setState("sending");
    setErrorText("");
    try {
      if ("client" in account) {
        const { data, error } = await account.client.functions.invoke<{ ok: boolean }>("emma-support", { body });
        if (error || data?.ok !== true) {
          const status = error?.context instanceof Response ? error.context.status : undefined;
          if (status === 429) throw new Error("Ja has enviat un missatge fa poc. Torna-ho a provar d’aquí a uns minuts.");
          if (status === 401) throw new Error("Torna a iniciar sessió abans d’enviar el missatge.");
          throw new Error("No s’ha pogut enviar el missatge. El text es conserva; torna-ho a provar més tard.");
        }
      }
      setSubject("");
      setMessage("");
      setState("sent");
    } catch (error) {
      setState("error");
      setErrorText(error instanceof Error ? error.message : "No s’ha pogut enviar el missatge.");
    }
  }

  return <section className="emma-info-page" aria-labelledby="emma-support-title">
    <EmmaInfoHeading label="ATENCIÓ I AJUDA" title="Necessites ajuda?" titleId="emma-support-title"
      description={guest ? "Inicia sessió per contactar amb l’equip d’Emma." : available ? "Tens un dubte o has detectat un problema? Explica’ns què necessites." : "El formulari de contacte no està actiu durant la versió pilot."} />
    {available && <form className="emma-settings-form emma-support-form" onSubmit={send}>
      <label>Correu de resposta<input type="email" readOnly value={account?.email ?? viewerEmail ?? ""} /></label>
      <label>Assumpte<input required minLength={3} maxLength={120} value={subject}
        onChange={(event) => setSubject(event.target.value)} placeholder="Per exemple: el PDF no es genera" disabled={busy || !account} /></label>
      <label>Missatge<textarea required minLength={10} maxLength={4000} rows={6} value={message}
        onChange={(event) => setMessage(event.target.value)} placeholder="Què estaves fent i què ha passat?" disabled={busy || !account} /></label>
      <p className="emma-profile-note">{account ? "No hi incloguis contrasenyes ni dades sensibles." : "En mode de suport no es poden enviar missatges en nom de l’usuari."}</p>
      {demo && <div className="emma-demo-notice"><b>Demo local</b> · Pots provar el formulari, però no s’enviarà cap correu real.</div>}
      {state === "error" && <p className="emma-inline-error" role="alert">{errorText}</p>}
      {state === "sent" && <p className="emma-inline-success" role="status">{demo
        ? "Enviament simulat correctament. No s’ha enviat cap correu."
        : "Hem rebut el teu missatge. Et respondrem al correu del teu compte."}</p>}
      <div className="emma-form-actions"><button className="emma-ui-primary" type="submit" disabled={busy || !account}>
        {busy ? "Enviant…" : demo ? "Prova l’enviament" : "Envia el missatge"}
      </button></div>
    </form>}
  </section>;
}

export function EmmaAbout() {
  return <section className="emma-info-page" aria-labelledby="emma-about-title">
    <EmmaInfoHeading label="EL PROJECTE" title="Emma, què és?" titleId="emma-about-title" />
    <div className="emma-about-columns">
      <div>
        <p>Emma és una eina digital que facilita la generació de materials d’informació del transport públic a partir de dades GTFS, combinant diagrames de línia i horaris d’autobús en una mateixa composició gràfica.</p>
        <p>El projecte té com a objectiu simplificar i agilitzar els processos de treball dels operadors de transport, automatitzant la generació de materials i oferint un ampli ventall d’opcions de personalització per adaptar el model d’informació a les necessitats de cada servei.</p>
        <p>L’eina permet exportar les composicions en format vectorial i PDF, generant arxius preparats per a la impressió i facilitant l’actualització dels materials.</p>
        <p>Emma aposta per una informació més clara, accessible i coherent per a les persones usuàries del transport públic, alhora que optimitza els recursos i redueix els temps de producció dels operadors.</p>
      </div>
      <figure><img src="/emma-project-placeholder.svg" width="640" height="480" alt="Il·lustració provisional d’un recorregut i una taula d’horaris" /></figure>
    </div>
  </section>;
}

export function EmmaCloudProfile({ account }: { account: CloudAccount }) {
  const [name, setName] = useState(account.name || "");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [nonce, setNonce] = useState("");
  const [askForCode, setAskForCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ section: string; text: string; error: boolean } | null>(null);
  async function run(section: string, operation: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try { setNote({ section, text: await operation(), error: false }); }
    catch (error) { setNote({ section, text: error instanceof Error ? error.message : "No s’ha pogut completar l’acció.", error: true }); }
    finally { setBusy(false); }
  }
  const feedback = (section: string) => note?.section === section && <p className={note.error ? "emma-inline-error" : "emma-inline-success"}
    role={note.error ? "alert" : "status"}>{note.text}</p>;
  return <section className="emma-info-page" aria-label="El meu compte">
    <EmmaProfileHeading name={account.name} />
    <section className="emma-profile-card">
      <h2>Dades personals</h2>
      <form className="emma-settings-form" onSubmit={(event) => { event.preventDefault(); void run("name", async () => {
        if (!name.trim()) throw new Error("Escriu el teu nom.");
        const { error } = await account.client.auth.updateUser({ data: { name: name.trim() } });
        if (error) throw new Error("No s’ha pogut desar el nom.");
        setName(name.trim());
        return "Nom actualitzat.";
      }); }}>
        <label>Nom<input required autoComplete="name" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Correu electrònic<input readOnly value={account.email} /></label>
        {feedback("name")}
        <div className="emma-form-actions"><button className="emma-ui-primary" disabled={busy || name.trim() === account.name}>Desa el nom</button></div>
      </form>
    </section>
    {cloudEmailAuthEnabled && account.provider === "email" && <section className="emma-profile-card">
      <h2>Contrasenya</h2>
      <form className="emma-settings-form" onSubmit={(event) => { event.preventDefault(); void run("password", async () => {
        if (password !== repeat) throw new Error("Les contrasenyes no coincideixen.");
        const { error } = await account.client.auth.updateUser({ password, ...(askForCode ? { nonce } : {}) });
        if (error?.code === "reauthentication_needed" || error?.code === "reauthentication_not_valid") {
          setAskForCode(true);
          throw new Error("Demana un codi de verificació i escriu-lo per confirmar el canvi.");
        }
        if (error) throw new Error("No s’ha pogut canviar la contrasenya. Usa una contrasenya més llarga i diferent de l’anterior.");
        setPassword(""); setRepeat(""); setNonce(""); setAskForCode(false);
        return "Contrasenya desada.";
      }); }}>
        <label>Contrasenya nova<input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <label>Repeteix la contrasenya nova<input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={repeat} onChange={(event) => setRepeat(event.target.value)} /></label>
        {askForCode && <>
          <label>Codi de verificació<input required inputMode="numeric" autoComplete="one-time-code" value={nonce} onChange={(event) => setNonce(event.target.value)} /></label>
          <button type="button" className="emma-ui-plain" disabled={busy} onClick={() => run("password", async () => {
            const { error } = await account.client.auth.reauthenticate();
            if (error) throw new Error("No s’ha pogut enviar el codi. Torna-ho a provar.");
            return "Hem enviat el codi al teu correu.";
          })}>Envia’m un codi</button>
        </>}
        {feedback("password")}
        <div className="emma-form-actions"><button className="emma-ui-primary" disabled={busy}>Desa la contrasenya</button></div>
      </form>
    </section>}
  </section>;
}

export function EmmaAccountRemoval({ account, onClose, onRemoved, onSupport }: {
  account: EmmaAccount; onClose: () => void; onRemoved: () => void; onSupport: () => void;
}) {
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState("");
  const confirmed = word.trim().toUpperCase() === "ELIMINA";

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !confirmed) return;
    setBusy(true);
    setErrorText("");
    try {
      if ("demo" in account) await deleteDemoAccount(account);
      else {
        const { data, error } = await account.client.functions.invoke<{ ok: boolean; code: string }>("emma-account-remove", { body: { confirmation: "ELIMINA" } });
        if (error || data?.ok !== true) {
          const code = error?.context instanceof Response ? (await error.context.json().catch(() => null))?.code : data?.code;
          if (code === "protected") throw new Error("Aquest compte és administrador. Contacta amb suport abans d’eliminar-lo.");
          if (code === "reauthenticate") throw new Error("Per seguretat, tanca la sessió i torna a entrar abans de confirmar l’eliminació.");
          throw new Error("No s’ha pogut completar l’eliminació. Torna-ho a provar o contacta amb suport.");
        }
        await account.client.auth.signOut({ scope: "local" });
      }
      onRemoved();
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : "No s’ha pogut eliminar el compte.");
    } finally { setBusy(false); }
  }

  return <EmmaPanel title="Vols eliminar el compte?" busy={busy} onClose={onClose}>
    <form className="emma-settings-form" onSubmit={remove}>
      <p><b>Perdràs tota la informació del compte i tots els projectes</b>, incloent-hi les carpetes, les edicions i els GTFS originals. No es pot desfer.</p>
      <label>Escriu ELIMINA per confirmar<input autoFocus required autoComplete="off" value={word} onChange={(event) => setWord(event.target.value)} disabled={busy} /></label>
      {errorText && <p role="alert" className="emma-inline-error">{errorText}</p>}
      <div className="emma-form-actions">
        {errorText && "client" in account && <button type="button" className="emma-ui-plain" disabled={busy} onClick={onSupport}>Ves a suport</button>}
        <button type="button" className="emma-ui-plain" disabled={busy} onClick={onClose}>Cancel·la</button>
        <button className="emma-ui-danger" disabled={busy || !confirmed}>{busy ? "Eliminant…" : "Elimina el compte"}</button>
      </div>
    </form>
  </EmmaPanel>;
}
