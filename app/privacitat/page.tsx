import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacitat i condicions d’ús — Emma",
};

export default function PrivacyPage() {
  return <div className="emma-personal-shell">
    <header className="site-header">
      <a className="site-logo emma-privacy-home" href="/" aria-label="Emma — Ves al creador d’horaris">
        <i className="emma-pulse" aria-hidden="true" /><strong>Emma</strong><span>Creador d’horaris</span>
      </a>
    </header>
    <main className="emma-info-page emma-privacy-page" aria-labelledby="emma-privacy-title">
      <header className="emma-library-header emma-info-heading">
        <div>
          <h1 id="emma-privacy-title">Privacitat i condicions d’ús</h1>
          <p><strong>Avís provisional · Eina en fase de desenvolupament</strong></p>
        </div>
      </header>
      <div className="emma-privacy-copy">
        <p>Emma és una eina digital per a la creació, edició i generació de materials informatius vinculats als horaris del transport públic.</p>
        <p>Actualment, la plataforma es troba en fase de desenvolupament i validació funcional. Les seves funcionalitats i condicions d’accés poden experimentar modificacions durant aquest període.</p>
        <p>La política de privacitat específica i les condicions d’ús de la plataforma estan pendents d’elaboració i validació. Un cop aprovades, es publicaran en aquest mateix espai.</p>
        <p>Durant aquesta fase, es demana que no s’hi incorporin dades personals de tercers, informació confidencial ni documentació de caràcter sensible.</p>
        <p>Podeu consultar la <a href="https://www.atm.cat/politica-de-privacitat">política general de privacitat de l’ATM</a>.</p>
      </div>
    </main>
  </div>;
}
