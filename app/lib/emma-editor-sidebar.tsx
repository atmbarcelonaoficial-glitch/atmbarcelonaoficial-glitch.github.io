import { useRef, type ReactNode } from "react";

const panels = {
  file: "Pujar fitxer", line: "Línia", stops: "Parades", layout: "Layout", info: "Info", brand: "Marca",
} as const;
export type EditorPanel = keyof typeof panels;

export const defaultEditorPanel: EditorPanel = "file";

export function restoreEditorPanel(value: unknown): EditorPanel {
  if (value === "design") return "info";
  return typeof value === "string" && Object.hasOwn(panels, value) ? value as EditorPanel : defaultEditorPanel;
}

const icons: Record<EditorPanel | "document", ReactNode> = {
  file: <><path d="M12 16V4m-4 4 4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></>,
  document: <><path d="M6 3h7l5 5v13H6zM13 3v5h5m-9 5h6m-6 4h6" /></>,
  line: <><circle cx="5" cy="17" r="2" /><circle cx="19" cy="7" r="2" /><path d="M7 17h3a2 2 0 0 0 2-2V9a2 2 0 0 1 2-2h3" /></>,
  stops: <><path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10Z" /><circle cx="12" cy="11" r="2" /></>,
  layout: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 9h16m-10 0v11" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8.5h.01" /></>,
  brand: <><path d="m14 13 6-7a2 2 0 0 0-3-3l-7 6m0 0 4 4m-4-4-3 3m7 1-3 3M5 15c-2 0-2 2-3 5 4 0 7 0 7-3a2 2 0 0 0-4-2Z" /></>,
};

export function EditorSidebar({ panel, onPanel, hasGtfs, needsUpload, children }: {
  panel: EditorPanel; onPanel: (panel: EditorPanel) => void; hasGtfs: boolean; needsUpload: boolean; children: ReactNode;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const locked = panel !== "file" && needsUpload;
  const goToUpload = () => {
    onPanel("file");
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  return <aside className="sidebar emma-editor-sidebar" aria-label="Edició de l’horari">
    <nav className="emma-editor-rail" aria-label="Apartats de l’editor">
      {(Object.keys(panels) as EditorPanel[]).map((id) => {
        const label = id === "file" && hasGtfs ? "Fitxer GTFS" : panels[id];
        return <button key={id} type="button" title={label} aria-label={label} aria-current={panel === id ? "true" : undefined}
          aria-controls="emma-editor-panel" onClick={() => onPanel(id)}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {icons[id === "file" && hasGtfs ? "document" : id]}
          </svg>
        </button>;
      })}
    </nav>
    <section className="emma-editor-content" id="emma-editor-panel" aria-labelledby="emma-editor-panel-title">
      <header className="emma-editor-panel-header"><h2 id="emma-editor-panel-title" ref={headingRef} tabIndex={-1}>{panel === "file" && hasGtfs ? "Fitxer GTFS" : panels[panel]}</h2></header>
      <div key={panel} className={`panel-scroll emma-editor-panel-${panel}`}>
        {locked ? <section className="emma-editor-unlock-card" aria-labelledby="emma-editor-unlock-title">
          <span className="emma-editor-unlock-icon" aria-hidden="true">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icons.file}</svg>
          </span>
          <h3 id="emma-editor-unlock-title">Comença amb un GTFS</h3>
          <p>Quan el carreguis podràs fer servir aquesta eina.</p>
          <button type="button" className="emma-ui-primary" onClick={goToUpload}>Puja un fitxer</button>
        </section> : children}
      </div>
    </section>
  </aside>;
}
