import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(`http://localhost${path}`, { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the Emma GTFS product shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<html lang="ca">/i);
  assert.match(html, /<title>Emma — Generador d’horaris de bus<\/title>/i);
  assert.match(html, /<link rel="icon" href="\/favicon\.ico" type="image\/x-icon"/);
  if (process.env.NEXT_PUBLIC_EMMA_SUPABASE_URL && process.env.NEXT_PUBLIC_EMMA_SUPABASE_PUBLISHABLE_KEY) {
    assert.match(html, /Entra a l’Emma/);
    assert.match(html, /Continua sense compte/);
    assert.match(html, /href="\/privacitat\/"/);
    return;
  }
  assert.match(html, /Creador d’horaris/i);
  assert.match(html, /aria-label="Menú de convidat"/);
  assert.match(html, /<button type="button" disabled=""[^>]*>[^<]*<svg[^>]*>.*?<\/svg> El meu compte<\/button>/);
  assert.match(html, /<button type="button" disabled=""[^>]*>[^<]*<svg[^>]*>.*?<\/svg> Els meus projectes<\/button>/);
  assert.match(html, /Eina d’horaris/i);
  assert.match(html, /Comença amb un fitxer GTFS/i);
  assert.match(html, /Puja un GTFS\.zip/i);
  assert.match(html, /aria-label="Apartats de l’editor"/);
  for (const label of ["Pujar fitxer", "Línia", "Parades", "Layout", "Info", "Marca"]) {
    assert.ok(html.includes(`aria-label="${label}"`), `Missing editor panel: ${label}`);
  }
  assert.match(html, /Nou projecte/i);
  assert.match(html, />Obre<\/button>/);
  assert.doesNotMatch(html, />Inici<|>Projectes<|>Contacte</i);
});

test("renders the public privacy notice with Emma’s navigation and no sign-in wall", async () => {
  const response = await render("/privacitat/");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<title>Privacitat i condicions d’ús — Emma<\/title>/);
  assert.match(html, /<link rel="icon" href="\/favicon\.ico" type="image\/x-icon"/);
  assert.match(html, /Avís provisional · Eina en fase de desenvolupament/);
  assert.match(html, /dades personals de tercers/);
  assert.match(html, /https:\/\/www\.atm\.cat\/politica-de-privacitat/);
  assert.match(html, /<header class="site-header"/);
  assert.match(html, /aria-label="Emma — Ves al creador d’horaris"/);
  assert.match(html, /Nou projecte/);
  assert.doesNotMatch(html, /Entra a l’Emma/);
});

test("keeps GTFS import, adaptive templates and pagination connected", async () => {
  const [page, gtfs, css, packageJson] = await Promise.all([
    readFile(new URL("../app/emma.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/gtfs.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);
  assert.match(packageJson, /"fflate": "0\.7\.5"/);
  assert.match(packageJson, /"html2canvas"/);
  assert.match(packageJson, /"jspdf"/);
  assert.match(page, /onPrivacy=\{\(\) => navigateAccount\("privacy"\)\}/);
  assert.match(page, /screen === "privacy" \? <EmmaPrivacyContent \/>/);
  assert.match(gtfs, /discoverGtfsFeeds/);
  assert.match(gtfs, /importLine/);
  assert.match(gtfs, /validateGtfsEntries/);
  assert.match(gtfs, /sourceKey/);
  assert.match(gtfs, /frequencyBased/);
  assert.match(gtfs, /route_type/);
  assert.match(gtfs, /routeLongName:\s*route\.longName/);
  assert.match(gtfs, /uniqueLabels/);
  assert.match(gtfs, /service\.label\.trim\(\)\.toLocaleLowerCase\("ca"\)/);
  assert.match(gtfs, /operatorServiceIds\.size === 1/);
  assert.match(gtfs, /removedDates\.length/);
  assert.match(page, /setImportNotes\(imported\.notes\)/);
  assert.match(page, /periodNotes: variant\.notes/);
  assert.match(gtfs, /Circula de dilluns a diumenges i festius/);
  assert.doesNotMatch(gtfs, /dies sense servei/);
  assert.doesNotMatch(gtfs, /Excepcions del calendari:/);
  assert.match(page, /A4 · recorregut \+ horaris/);
  assert.match(page, /A4 · horaris complets/);
  assert.doesNotMatch(page, /Auto · recomanat|Mig A4 · línia/);
  assert.match(page, /function paginate/);
  assert.match(page, /function singlePageOverview/);
  assert.match(page, /function overviewDensityClass/);
  assert.match(page, /rowUnits > 44 \|\| tripCount > 18/);
  assert.match(page, /rowUnits > 32 \|\| tripCount > 14/);
  assert.match(page, /total:\s*1/);
  assert.match(page, /paginate\(stops, 0, layout, frequency, tripStarts\)\[0\]/);
  assert.match(page, /tripStarts\.slice\(tripOffset, tripOffset \+ columnLimit\)/);
  assert.match(page, /tripStarts\.map\(\(start, index\) => <th[^>]+><span>\{start\}/);
  assert.match(page, /<b>Sentit o variant<\/b>/);
  assert.match(page, /stop\.times\.slice\(0, visibleTripCount\)/);
  assert.match(page, /charsPerRow/);
  assert.match(page, /CONTINUACIÓ/);
  assert.match(page, /function FrequencyTable/);
  assert.match(page, /exportDocument/);
  assert.match(page, /canvasWithUniformBleed/);
  assert.match(page, /PRINT_PIXELS_PER_MM = 12/);
  assert.match(page, /PRINT_BLEED_MM = 3/);
  assert.match(page, /PRINT_SLUG_MM = 5/);
  assert.match(page, /function printableStyles/);
  assert.match(page, /renderElementWithBrowser/);
  assert.match(page, /PRINT_TRIM_WIDTH_PX \/ renderWidth/);
  assert.match(page, /new XMLSerializer\(\)\.serializeToString\(wrapper\)/);
  assert.match(page, /wrapper\.style\.fontFamily = inheritedStyle\.fontFamily/);
  assert.match(page, /toDataURL\("image\/png"\)/);
  assert.match(page, /pdf\.addImage\(image, "PNG"/);
  assert.match(page, /print \? \[PRINT_PAGE_WIDTH_MM, PRINT_PAGE_HEIGHT_MM\] : \[210, 297\]/);
  assert.match(page, /const inset = print \? PRINT_SLUG_MM : 0/);
  assert.match(page, /setPrintPageBoxes/);
  assert.match(page, /drawCropMarks\(pdf\)/);
  assert.match(page, /page\.bleedBox = box/);
  assert.match(page, /trimBox/);
  assert.equal((page.match(/pdf\.addImage\(image/g) || []).length, 1);
  assert.match(page, /plantilla-emma\.csv/);
  assert.match(page, /undoRemoveStop/);
  assert.match(page, /timesDraft/);
  assert.match(page, /setTimesDraft\(event\.target\.value\)/);
  assert.match(page, /pendingRemoval/);
  assert.match(page, /Eliminar aquesta parada\?/);
  assert.match(page, /requestRemoveStop\(i\)/);
  assert.match(page, /reorderStop/);
  assert.match(page, /stop-drag-handle/);
  assert.match(page, /samePhysicalStop/);
  assert.match(page, /detectedCircular/);
  assert.doesNotMatch(page, /circular-current-tag/);
  assert.match(css, /\.circular-stop\.here i\{background:#E30613/);
  assert.match(css, /--loop-node-offset:6\.5px/);
  assert.match(css, /margin-right:calc\(-1 \* var\(--loop-node-offset\)\)/);
  assert.match(css, /margin-left:calc\(-1 \* var\(--loop-node-offset\)\)/);
  assert.match(page, /isTerminal = i === 0 \|\| i === stops\.length - 1/);
  assert.match(page, /is-terminal/);
  assert.match(page, /Visió general/);
  assert.match(page, /useState\(defaultGeneralView\)/);
  assert.match(page, /setGeneralView\(defaultGeneralView\)/);
  assert.match(page, /Disseny per parada/);
  assert.match(page, /aria-labelledby="emma-stop-design-title"[^>]+aria-checked=\{!generalView\}/);
  assert.match(page, /const savedGeneralView = restoreGeneralView\(data\.generalView\)/);
  assert.match(page, /setGeneralView\(savedGeneralView\)/);
  assert.match(page, /generalView: savedGeneralView/);
  assert.match(page, /generalView \? 1 : periodVariants\.reduce/);
  assert.match(page, /const pagesToExport = generalView \? currentRenderedVersions : allRenderedVersions/);
  assert.match(page, /setExportPage\(pagesToExport\[index\]\)/);
  assert.doesNotMatch(page, /setBatchPrint/);
  assert.match(page, /className="emma-download-button"[^\n]+aria-haspopup="dialog"/);
  assert.match(page, /<EmmaIcon name="download" \/> Descarrega/);
  assert.match(page, /PDF preparat per a impremta/);
  assert.match(page, /renderTimetableSvg/);
  assert.match(page, /zipSync\(files\)/);
  assert.doesNotMatch(page, /Previsualitza PDF/);
  assert.match(page, /className="service-pill"/);
  assert.match(page, /<div className="line-badge"[^>]+><span>\{lineCode\}<\/span><\/div>/);
  assert.match(page, /<td key=\{tripIndex\}><span>\{trip\[stopIndex\] \|\| "—"\}<\/span><\/td>/);
  assert.match(css, /mateixes mètriques del navegador/);
  assert.doesNotMatch(css, /body\.pdf-exporting \.route-title \.line-badge>span/);
  assert.doesNotMatch(css, /body\.pdf-exporting \.service-pill>b/);
  assert.match(css, /\.transposed-table thead th,\.transposed-table tbody th\.stop-name,\.transposed-table td\{vertical-align:middle\}/);
  assert.doesNotMatch(page, /window\.open/);
  assert.match(page, /overview:\s*true/);
  assert.match(page, /leftLogoRef/);
  assert.match(page, /<EditorSidebar/);
  assert.match(page, /Desa els logos per defecte/);
  assert.match(page, /Substitueix el GTFS/);
  assert.match(page, /Desa els canvis/);
  assert.match(page, /<EmmaSaveProject/);
  assert.doesNotMatch(page, /setTimeout\([^\n]*saveProject/);
  assert.match(page, /useState<ScheduleMode>\(defaultScheduleMode\)/);
  assert.match(page, /setScheduleMode\(defaultScheduleMode\)/);
  assert.match(page, /role="switch"[^>]+aria-labelledby="schedule-frequency-label"[^>]+aria-checked=\{useFrequency\}/);
  assert.match(page, /scheduleMode: savedScheduleMode/);
  assert.match(page, /const frequency = restoreScheduleMode\(data\.scheduleMode\) === "frequency"/);
  assert.match(page, /routeSearchOptions/);
  assert.match(page, /normalizeRouteSearch/);
  assert.doesNotMatch(page, /Cerca ràpida/);
  assert.match(page, /gtfs-route-suggestions/);
  assert.match(page, /Escriu el codi de línia/);
  assert.match(css, /\.route-search-field/);
  assert.match(page, /lineTitle \|\| \[origin, destination\]/);
  assert.match(page, /setZoom/);
  assert.match(page, /Redueix el zoom/);
  assert.match(page, /Augmenta el zoom/);
  assert.doesNotMatch(page, /Ajusta el full a la vista|<button>↗<\/button>/);
  assert.match(css, /@media screen\s*\{\s*\.canvas-area > \.paper-stack\s*\{\s*background-image:radial-gradient/);
  assert.match(css, /paper-stack/);
  assert.match(css, /panel-scroll[^}]*overflow-y:auto/);
  assert.match(css, /--preview-zoom/);
  assert.match(css, /transform:scale\(var\(--preview-zoom,1\)\)/);
  assert.match(css, /body\.pdf-exporting \.paper-stack \.timetable\{[^}]*transform:none!important;transition:none!important/);
  assert.match(css, /break-after:\s*page/);
  assert.match(css, /@page\{size:A4 portrait;margin:0\}/);
  assert.match(css, /width:210mm!important/);
  assert.match(css, /height:297mm!important/);
  assert.match(css, /\.site-header,.topbar,.sidebar,.canvas-toolbar,.modal-backdrop,.undo-toast,\.emma-support-indicator\{display:none!important\}/);
  assert.match(css, /paper-stack>\.paper-wrap:before/);
  assert.match(css, /\.stop-drag-handle/);
  assert.match(css, /\.remove-stop-dialog/);
  assert.match(css, /\.emma-download-dialog/);
  assert.match(css, /\.emma-download-button\{[^}]*linear-gradient\(45deg,#008c81,#b7dc28\)/);
  assert.match(css, /\.route-stop\.is-terminal b/);
  assert.match(css, /--overview-time-size:8px/);
  assert.match(css, /overview-dense\{--overview-time-size:7\.8px/);
  assert.match(css, /overview-ultra\{--overview-time-size:7px/);
  assert.match(css, /width:28%/);
});
