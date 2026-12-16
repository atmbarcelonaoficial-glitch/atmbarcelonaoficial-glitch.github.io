"use client";

import { useEffect, useRef, useState } from "react";
import { getCloudClient } from "./emma-cloud";
import { makeGoogleNonce, signInWithGoogleCredential } from "./emma-google-auth";

type GoogleIdentity = {
  initialize(options: {
    client_id: string; nonce: string; ux_mode: "popup"; auto_select: false;
    callback: (response: { credential?: string }) => void;
  }): void;
  renderButton(element: HTMLElement, options: {
    type: "standard"; theme: "outline"; size: "large"; text: "continue_with";
    shape: "rectangular"; logo_alignment: "left"; locale: "ca"; width: string;
  }): void;
};

let googleScriptPromise: Promise<GoogleIdentity> | undefined;
const googleIdentity = () => (window as Window & { google?: { accounts?: { id?: GoogleIdentity } } }).google?.accounts?.id;

function loadGoogleIdentity() {
  const existing = googleIdentity();
  if (existing) return Promise.resolve(existing);
  return googleScriptPromise ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client?hl=ca";
    script.async = true;
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      googleScriptPromise = undefined;
      reject(new Error("No s’ha pogut carregar Google."));
    };
    const timeout = window.setTimeout(fail, 12000);
    script.onload = () => {
      const service = googleIdentity();
      if (!service) { fail(); return; }
      clearTimeout(timeout);
      resolve(service);
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
}

export function EmmaGoogleButton({ clientId }: { clientId: string }) {
  const button = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<"loading" | "ready" | "checking" | "failed">("loading");

  useEffect(() => {
    const element = button.current;
    if (!element) return;
    let active = true;
    let used = false;
    let observer: ResizeObserver | undefined;
    let lastWidth = 0;
    void Promise.all([loadGoogleIdentity(), makeGoogleNonce()]).then(([google, nonce]) => {
      if (!active) return;
      google.initialize({ client_id: clientId, nonce: nonce.hashed, ux_mode: "popup", auto_select: false,
        callback: ({ credential }) => {
          if (!active || used || !credential) return;
          used = true;
          setPhase("checking");
          void Promise.resolve().then(() => signInWithGoogleCredential(getCloudClient().auth, credential, nonce.raw))
            .catch(() => { if (active) setPhase("failed"); });
        },
      });
      const render = () => {
        const width = Math.min(400, Math.floor(element.getBoundingClientRect().width));
        if (!active || used || width < 1 || width === lastWidth) return;
        lastWidth = width;
        element.replaceChildren();
        google.renderButton(element, { type: "standard", theme: "outline", size: "large", text: "continue_with",
          shape: "rectangular", logo_alignment: "left", locale: "ca", width: String(width) });
        setPhase("ready");
      };
      render();
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(render);
        observer.observe(element);
      }
    }).catch(() => { if (active) setPhase("failed"); });
    return () => { active = false; observer?.disconnect(); element.replaceChildren(); };
  }, [attempt, clientId]);

  return <div className="emma-google-native">
    <div ref={button} hidden={phase === "checking" || phase === "failed"} />
    {phase === "loading" && <p className="emma-auth-feedback" role="status">Carregant Google…</p>}
    {phase === "checking" && <p className="emma-auth-feedback" role="status">Comprovant l’accés…</p>}
    {phase === "failed" && <>
      <p className="emma-auth-feedback emma-cloud-error" role="alert">No s’ha pogut completar l’accés amb Google.</p>
      <button type="button" className="emma-auth-switch" onClick={() => { setPhase("loading"); setAttempt((n) => n + 1); }}>Torna-ho a provar</button>
    </>}
  </div>;
}
