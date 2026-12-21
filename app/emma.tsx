"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { EmmaAuth, type EmmaAccount } from "./lib/emma-auth";
import { avatarInitial } from "./lib/emma-avatar";
import { endDemoSession, guestWorkspace, readDemoFooterLogos, readDemoProject, storeDemoProject, writeDemoFooterLogos, type DemoAccount } from "./lib/emma-demo";
import { emptyFooterLogos, logoMimeTypes, maxLogoBytes, validFooterLogo } from "./lib/emma-brand";
import { defaultEditorPanel, EditorSidebar, restoreEditorPanel, type EditorPanel } from "./lib/emma-editor-sidebar";
import { defaultGeneralView, defaultScheduleMode, restoreGeneralView, restoreScheduleMode, type ScheduleMode } from "./lib/emma-schedule";
import { EmmaIcon, EmmaLibrary, EmmaPanel, EmmaProfile, EmmaSaveProject, type FolderScope } from "./lib/emma-workspace";
import { EmmaAbout, EmmaAccountRemoval, EmmaCloudProfile, EmmaSupport } from "./lib/emma-pages";
import { EmmaPrivacyContent } from "./lib/emma-privacy";
import { checkEmmaAdmin, EmmaAdmin, EmmaSupportedProfile, EmmaSupportIndicator, EmmaSupportWorkspace, type AdminMember } from "./lib/emma-admin";
import {
  cloudEnabled, downloadOriginal, readCloudFooterLogos, readCloudProject, removeCloudOriginal, sourcePartSizes, storeCloudProject, uploadOriginal, writeCloudFooterLogos,
  type CloudProject, type CloudProjectSummary, type SourceDraft, type SourceInfo,
} from "./lib/emma-cloud";
import {
  directionsFor,
  discoverGtfsFeeds,
  GtfsDataset,
  GtfsFeedOption,
  importLine,
  LineImport,
  parseGtfsFeed,
  servicesFor,
} from "./lib/gtfs";

type Stop = { code: string; name: string; times: string[]; sourceKey?: string; sourceStopId?: string };
type Layout = "map-table" | "table";
type LineKind = "AMB" | "Exprés" | "TMB";
type BadgeInk = "white" | "black";
type PeriodMode = "single" | "all";
type RouteShape = "auto" | "normal" | "circular";
type ExportFormat = "pdf" | "print-pdf" | "svg";

const layoutNames: Record<Layout, string> = {
  "map-table": "A4 · recorregut + horaris",
  table: "A4 · horaris complets",
};

const kindColors: Record<LineKind, { main: string; pastel: string }> = {
  AMB: { main: "#FFD800", pastel: "#FFF3A6" },
  Exprés: { main: "#93D500", pastel: "#E4F5B8" },
  TMB: { main: "#E30613", pastel: "#F9C9CC" },
};

function contrastText(hex: string) {
  const value = hex.replace("#", "");
  const rgb = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255);
  const luminance = rgb.map((channel) => channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4));
  return 0.2126 * luminance[0] + 0.7152 * luminance[1] + 0.0722 * luminance[2] > 0.45 ? "#111111" : "#ffffff";
}

function mixWithWhite(hex: string, amount: number) {
  const value = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(value)) return "#e4f5b8";
  const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16));
  return `#${channels.map((channel) => Math.round(channel + (255 - channel) * amount).toString(16).padStart(2, "0")).join("")}`;
}

function currentDateLabel() {
  const parts = new Intl.DateTimeFormat("ca-ES", { day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `Generat: ${value.day}.${value.month}.${value.year}`;
}

function routeSearchLabel(route: { id: string; shortName: string; longName: string }) {
  return [route.shortName || route.id, route.longName].filter(Boolean).join(" · ");
}

function normalizeRouteSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("ca").trim();
}

const routeSearchPrompt = "Escriu el codi de línia";

const PRINT_PIXELS_PER_MM = 12; // 304,8 ppp: resolució d'impremta, per sobre dels 300 ppp.
const PRINT_BLEED_MM = 3;
const PRINT_SLUG_MM = 5;
const PRINT_ARTWORK_WIDTH_MM = 210 + PRINT_BLEED_MM * 2;
const PRINT_ARTWORK_HEIGHT_MM = 297 + PRINT_BLEED_MM * 2;
const PRINT_PAGE_WIDTH_MM = PRINT_ARTWORK_WIDTH_MM + PRINT_SLUG_MM * 2;
const PRINT_PAGE_HEIGHT_MM = PRINT_ARTWORK_HEIGHT_MM + PRINT_SLUG_MM * 2;
const PRINT_BLEED_PX = PRINT_BLEED_MM * PRINT_PIXELS_PER_MM;
const PRINT_TRIM_WIDTH_PX = 210 * PRINT_PIXELS_PER_MM;
const PRINT_TRIM_HEIGHT_PX = 297 * PRINT_PIXELS_PER_MM;

function canvasWithUniformBleed(source: HTMLCanvasElement) {
  const trim = document.createElement("canvas");
  trim.width = PRINT_TRIM_WIDTH_PX;
  trim.height = PRINT_TRIM_HEIGHT_PX;
  const trimContext = trim.getContext("2d");
  if (!trimContext) throw new Error("No s’ha pogut preparar el full A4.");
  trimContext.imageSmoothingEnabled = true;
  trimContext.imageSmoothingQuality = "high";
  trimContext.drawImage(source, 0, 0, PRINT_TRIM_WIDTH_PX, PRINT_TRIM_HEIGHT_PX);

  const output = document.createElement("canvas");
  output.width = PRINT_TRIM_WIDTH_PX + PRINT_BLEED_PX * 2;
  output.height = PRINT_TRIM_HEIGHT_PX + PRINT_BLEED_PX * 2;
  const context = output.getContext("2d");
  if (!context) throw new Error("No s’han pogut preparar les sangs del PDF.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, output.width, output.height);
  context.drawImage(trim, PRINT_BLEED_PX, PRINT_BLEED_PX);

  context.drawImage(trim, 0, 0, 1, PRINT_TRIM_HEIGHT_PX, 0, PRINT_BLEED_PX, PRINT_BLEED_PX, PRINT_TRIM_HEIGHT_PX);
  context.drawImage(trim, PRINT_TRIM_WIDTH_PX - 1, 0, 1, PRINT_TRIM_HEIGHT_PX, PRINT_BLEED_PX + PRINT_TRIM_WIDTH_PX, PRINT_BLEED_PX, PRINT_BLEED_PX, PRINT_TRIM_HEIGHT_PX);
  context.drawImage(trim, 0, 0, PRINT_TRIM_WIDTH_PX, 1, PRINT_BLEED_PX, 0, PRINT_TRIM_WIDTH_PX, PRINT_BLEED_PX);
  context.drawImage(trim, 0, PRINT_TRIM_HEIGHT_PX - 1, PRINT_TRIM_WIDTH_PX, 1, PRINT_BLEED_PX, PRINT_BLEED_PX + PRINT_TRIM_HEIGHT_PX, PRINT_TRIM_WIDTH_PX, PRINT_BLEED_PX);
  context.drawImage(trim, 0, 0, 1, 1, 0, 0, PRINT_BLEED_PX, PRINT_BLEED_PX);
  context.drawImage(trim, PRINT_TRIM_WIDTH_PX - 1, 0, 1, 1, PRINT_BLEED_PX + PRINT_TRIM_WIDTH_PX, 0, PRINT_BLEED_PX, PRINT_BLEED_PX);
  context.drawImage(trim, 0, PRINT_TRIM_HEIGHT_PX - 1, 1, 1, 0, PRINT_BLEED_PX + PRINT_TRIM_HEIGHT_PX, PRINT_BLEED_PX, PRINT_BLEED_PX);
  context.drawImage(trim, PRINT_TRIM_WIDTH_PX - 1, PRINT_TRIM_HEIGHT_PX - 1, 1, 1, PRINT_BLEED_PX + PRINT_TRIM_WIDTH_PX, PRINT_BLEED_PX + PRINT_TRIM_HEIGHT_PX, PRINT_BLEED_PX, PRINT_BLEED_PX);
  return output;
}

function downloadExport(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function printableStyles() {
  return Array.from(document.styleSheets)
    .flatMap((sheet) => {
      try {
        return Array.from(sheet.cssRules, (rule) => rule.cssText);
      } catch {
        return [];
      }
    })
    .join("\n");
}

async function renderElementWithBrowser(element: HTMLElement) {
  const bounds = element.getBoundingClientRect();
  const renderWidth = bounds.width;
  const renderHeight = bounds.height;
  const scale = PRINT_TRIM_WIDTH_PX / renderWidth;
  const clone = element.cloneNode(true) as HTMLElement;
  clone.style.width = `${renderWidth}px`;
  clone.style.height = `${renderHeight}px`;
  clone.style.minWidth = `${renderWidth}px`;
  clone.style.minHeight = `${renderHeight}px`;
  clone.style.maxWidth = `${renderWidth}px`;
  clone.style.maxHeight = `${renderHeight}px`;
  clone.style.aspectRatio = "auto";
  clone.style.boxShadow = "none";
  clone.style.overflow = "hidden";
  clone.style.transform = `scale(${scale})`;
  clone.style.transformOrigin = "top left";
  clone.querySelectorAll<HTMLElement>(".sheet-footer .logo-slot.empty").forEach((slot) => {
    slot.style.borderColor = "transparent";
    slot.querySelectorAll<HTMLElement>("span").forEach((label) => { label.style.visibility = "hidden"; });
  });

  const wrapper = document.createElement("div");
  const inheritedStyle = getComputedStyle(element);
  wrapper.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  wrapper.style.width = `${PRINT_TRIM_WIDTH_PX}px`;
  wrapper.style.height = `${PRINT_TRIM_HEIGHT_PX}px`;
  wrapper.style.overflow = "hidden";
  wrapper.style.background = "#fff";
  wrapper.style.fontFamily = inheritedStyle.fontFamily;
  wrapper.style.fontSize = inheritedStyle.fontSize;
  wrapper.style.fontWeight = inheritedStyle.fontWeight;
  wrapper.style.lineHeight = inheritedStyle.lineHeight;
  wrapper.style.color = inheritedStyle.color;
  const style = document.createElement("style");
  style.textContent = printableStyles();
  wrapper.append(style, clone);

  const serialized = new XMLSerializer().serializeToString(wrapper);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PRINT_TRIM_WIDTH_PX}" height="${PRINT_TRIM_HEIGHT_PX}" viewBox="0 0 ${PRINT_TRIM_WIDTH_PX} ${PRINT_TRIM_HEIGHT_PX}"><foreignObject x="0" y="0" width="100%" height="100%">${serialized}</foreignObject></svg>`;
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const value = new Image();
    value.onload = () => resolve(value);
    value.onerror = () => reject(new Error("No s’ha pogut renderitzar el full amb el navegador."));
    value.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const canvas = document.createElement("canvas");
  canvas.width = PRINT_TRIM_WIDTH_PX;
  canvas.height = PRINT_TRIM_HEIGHT_PX;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No s’ha pogut preparar el full A4.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function setPrintPageBoxes(pdf: import("jspdf").jsPDF) {
  const pointsPerMm = 72 / 25.4;
  const box = (left: number, bottom: number, right: number, top: number) => ({
    bottomLeftX: left * pointsPerMm,
    bottomLeftY: bottom * pointsPerMm,
    topRightX: right * pointsPerMm,
    topRightY: top * pointsPerMm,
  });
  const page = pdf.getCurrentPageInfo().pageContext;
  page.cropBox = box(0, 0, PRINT_PAGE_WIDTH_MM, PRINT_PAGE_HEIGHT_MM);
  page.bleedBox = box(
    PRINT_SLUG_MM,
    PRINT_SLUG_MM,
    PRINT_SLUG_MM + PRINT_ARTWORK_WIDTH_MM,
    PRINT_SLUG_MM + PRINT_ARTWORK_HEIGHT_MM,
  );
  page.trimBox = box(
    PRINT_SLUG_MM + PRINT_BLEED_MM,
    PRINT_SLUG_MM + PRINT_BLEED_MM,
    PRINT_SLUG_MM + PRINT_BLEED_MM + 210,
    PRINT_SLUG_MM + PRINT_BLEED_MM + 297,
  );
}

function drawCropMarks(pdf: import("jspdf").jsPDF) {
  const trimLeft = PRINT_SLUG_MM + PRINT_BLEED_MM;
  const trimTop = PRINT_SLUG_MM + PRINT_BLEED_MM;
  const trimRight = trimLeft + 210;
  const trimBottom = trimTop + 297;
  const markStart = 1;
  const markEnd = PRINT_SLUG_MM - 0.5;
  const farStartX = PRINT_PAGE_WIDTH_MM - markEnd;
  const farEndX = PRINT_PAGE_WIDTH_MM - markStart;
  const farStartY = PRINT_PAGE_HEIGHT_MM - markEnd;
  const farEndY = PRINT_PAGE_HEIGHT_MM - markStart;
  [
    [markStart, trimTop, markEnd, trimTop],
    [trimLeft, markStart, trimLeft, markEnd],
    [farStartX, trimTop, farEndX, trimTop],
    [trimRight, markStart, trimRight, markEnd],
    [markStart, trimBottom, markEnd, trimBottom],
    [trimLeft, farStartY, trimLeft, farEndY],
    [farStartX, trimBottom, farEndX, trimBottom],
    [trimRight, farStartY, trimRight, farEndY],
  ].forEach(([x1, y1, x2, y2]) => pdf.line(x1, y1, x2, y2));
}

function sameStopOccurrence(a?: Stop, b?: Stop) {
  if (!a || !b) return false;
  if (a.sourceKey && b.sourceKey) return a.sourceKey === b.sourceKey;
  if (a.code && b.code) return a.code === b.code && a.name === b.name;
  return a.name === b.name;
}

function samePhysicalStop(a?: Stop, b?: Stop) {
  if (!a || !b) return false;
  if (a.sourceStopId && b.sourceStopId) return a.sourceStopId === b.sourceStopId;
  if (a.code && b.code) return a.code === b.code;
  return a.name === b.name;
}

function parseCSV(text: string): Stop[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const separator = lines[0].includes(";") ? ";" : ",";
  const rows = lines.map((line) => line.split(separator).map((c) => c.trim().replace(/^"|"$/g, "")));
  const headers = rows[0].map((h) => h.toLowerCase());
  if (headers.includes("trip_id") || headers.includes("stop_sequence")) {
    throw new Error("Aquest fitxer és una taula interna del GTFS. Puja el paquet GTFS.zip complet o utilitza la plantilla Emma.");
  }
  const codeI = headers.findIndex((h) => h.includes("codi") || h === "code");
  const nameI = headers.findIndex((h) => h.includes("parada") || h.includes("stop") || h.includes("nom"));
  if (nameI < 0) throw new Error("La plantilla necessita una columna «parada» o «nom».");
  return rows.slice(1).map((row, i) => ({
    code: row[codeI] || String(1000 + i),
    name: row[nameI] || `Parada ${i + 1}`,
    times: row.filter((v, idx) => idx !== codeI && idx !== nameI && /^\d{1,2}[:.]\d{2}$/.test(v)).map((v) => v.replace(".", ":")),
  })).filter((s) => s.name);
}

type PagePlan = {
  stops: Stop[];
  tripStarts: string[];
  stopOffset: number;
  tripOffset: number;
  current: number;
  page: number;
  total: number;
  section: string;
  selectedStop?: Stop;
};

type RenderedVersion = {
  page: PagePlan;
  stop?: Stop;
  stopIndex: number;
  overview: boolean;
  periodLabel: string;
  periodNotes: string[];
};

function paginate(stops: Stop[], current: number, layout: Layout, frequency: boolean, sourceStarts: string[] = []): PagePlan[] {
  const rowLimit = layout === "table" ? 44 : 36;
  const tripCount = Math.max(...stops.map((stop) => stop.times.length), 0);
  const tripStarts = Array.from({ length: tripCount }, (_, index) =>
    sourceStarts[index] ?? stops.find((stop) => stop.times[index] && stop.times[index] !== "—")?.times[index] ?? "—");
  const columnLimit = layout === "table" ? (tripCount <= 20 ? 20 : 18) : (tripCount <= 12 ? 12 : 10);
  const charsPerRow = layout === "table" ? 54 : 38;
  const stopChunks: { offset: number; stops: Stop[] }[] = [];
  let chunk: Stop[] = [];
  let chunkUnits = 0;
  let chunkStart = 0;
  stops.forEach((stop, index) => {
    const units = Math.max(1, Math.ceil(stop.name.length / charsPerRow));
    if (chunk.length && chunkUnits + units > rowLimit) {
      stopChunks.push({ offset: chunkStart, stops: chunk });
      chunk = [];
      chunkUnits = 0;
      chunkStart = index;
    }
    chunk.push(stop);
    chunkUnits += units;
  });
  if (chunk.length || !stops.length) stopChunks.push({ offset: chunkStart, stops: chunk });
  const tripOffsets = frequency
    ? [0]
    : Array.from({ length: Math.max(1, Math.ceil(tripCount / columnLimit)) }, (_, index) => index * columnLimit);
  const raw = stopChunks.flatMap((stopChunk) => tripOffsets.map((tripOffset) => {
    const pageStops = stopChunk.stops.map((stop) => ({ ...stop, times: frequency ? stop.times : stop.times.slice(tripOffset, tripOffset + columnLimit) }));
    const localCurrent = current >= stopChunk.offset && current < stopChunk.offset + stopChunk.stops.length ? current - stopChunk.offset : -1;
    const from = stopChunk.offset + 1;
    const to = stopChunk.offset + stopChunk.stops.length;
    const timeLabel = frequency || tripOffsets.length === 1 ? "" : ` · expedicions ${tripOffset + 1}–${Math.min(tripOffset + columnLimit, tripCount)}`;
    return { stops: pageStops, tripStarts: frequency ? tripStarts : tripStarts.slice(tripOffset, tripOffset + columnLimit), stopOffset: stopChunk.offset, tripOffset, current: localCurrent, page: 0, total: 0, section: `Parades ${from}–${to}${timeLabel}`, selectedStop: current >= 0 ? stops[current] : undefined };
  }));
  return raw.map((page, index) => ({ ...page, page: index + 1, total: raw.length }));
}

function singlePageOverview(stops: Stop[], layout: Layout, frequency: boolean, tripStarts: string[]): PagePlan {
  const firstStopPage = paginate(stops, 0, layout, frequency, tripStarts)[0];
  const visibleTripCount = Math.max(...(firstStopPage?.stops || []).map((stop) => stop.times.length), 0);
  return {
    stops: stops.map((stop) => ({
      ...stop,
      times: frequency ? stop.times : stop.times.slice(0, visibleTripCount),
    })),
    tripStarts: firstStopPage.tripStarts,
    stopOffset: 0,
    tripOffset: 0,
    current: -1,
    page: 1,
    total: 1,
    section: "Visió general",
    selectedStop: undefined,
  };
}

function overviewDensityClass(stops: Stop[], tripCount: number) {
  const rowUnits = stops.reduce((total, stop) => total + Math.max(1, Math.ceil(stop.name.trim().length / 24)), 0);
  if (rowUnits > 44 || tripCount > 18) return " overview-ultra";
  if (rowUnits > 32 || tripCount > 14) return " overview-dense";
  return "";
}

function afterNextPaint() {
  return new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
  });
}

function timeMinutes(value: string) {
  const clean = value.replace("⁺", "");
  const [hours, minutes] = clean.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return -1;
  return hours * 60 + minutes + (value.includes("⁺") ? 24 * 60 : 0);
}

function frequencyBands(times: string[]) {
  const values = times.filter((value) => value !== "—").map(timeMinutes).filter((value) => value >= 0).sort((a, b) => a - b);
  if (!values.length) return [];
  const windows = [
    { label: "Primeres hores", from: 0, to: 7 * 60 },
    { label: "Matí", from: 7 * 60, to: 12 * 60 },
    { label: "Migdia", from: 12 * 60, to: 16 * 60 },
    { label: "Tarda", from: 16 * 60, to: 20 * 60 },
    { label: "Vespre i nit", from: 20 * 60, to: 48 * 60 },
  ];
  return windows.flatMap((window) => {
    const departures = values.filter((value) => value >= window.from && value < window.to);
    if (!departures.length) return [];
    const gaps = departures.slice(1).map((value, index) => value - departures[index]).filter((gap) => gap > 0 && gap < 180);
    const sorted = gaps.sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
    const format = (minutes: number) => `${String(Math.floor((minutes % (24 * 60)) / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    return [{ label: window.label, range: `${format(departures[0])}–${format(departures[departures.length - 1])}`, headway: median ? `Cada ${median} min` : "Una sortida", count: departures.length }];
  });
}

function snapshotJson(value: object) {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item);
}

export default function Emma({ initialPrivacy = false }: { initialPrivacy?: boolean }) {
  const [privacyEntry, setPrivacyEntry] = useState(initialPrivacy);
  const leavePrivacyEntry = () => {
    if (!privacyEntry) return;
    window.history.replaceState(window.history.state, "", "/");
    document.title = "Emma — Generador d’horaris de bus";
    setPrivacyEntry(false);
  };
  const returnHome = () => { window.location.assign("/"); };
  const publicPrivacy = privacyEntry ? <main className="emma-personal-shell">
    <SiteHeader account={null} screen="privacy" busy={false} onEditor={returnHome} onNewProject={returnHome} />
    <EmmaPrivacyContent />
  </main> : undefined;
  return <EmmaAuth publicFallback={publicPrivacy}>{(account, onDemoAccount) => <Editor key={account?.id || "local"}
    account={account} onDemoAccount={onDemoAccount} privacyEntry={privacyEntry} onLeavePrivacyEntry={leavePrivacyEntry} />}</EmmaAuth>;
}

type EmmaScreen = "editor" | "library" | "profile" | "support" | "about" | "admin" | "privacy";
type ProjectAction = { kind: "new" } | { kind: "open"; project: CloudProjectSummary } | { kind: "logout" };

function Editor({ account, onDemoAccount, privacyEntry, onLeavePrivacyEntry }: {
  account: EmmaAccount | null; onDemoAccount: (account: DemoAccount | null) => void; privacyEntry: boolean; onLeavePrivacyEntry: () => void;
}) {
  const demo = account && "demo" in account ? account : null;
  const projectWorkspace = account ?? guestWorkspace;
  const [screen, setActiveScreen] = useState<EmmaScreen>(privacyEntry ? "privacy" : account ? "library" : "editor");
  const setScreen = (next: EmmaScreen) => {
    if (next !== "privacy") onLeavePrivacyEntry();
    setActiveScreen(next);
  };
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminMember, setAdminMember] = useState<AdminMember | null>(null);
  const [supportMember, setSupportMember] = useState<AdminMember | null>(null);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [folderScope, setFolderScope] = useState<FolderScope>(null);
  const draftFolderRef = useRef<string | null>(null);
  const [stops, setStops] = useState<Stop[]>([]);
  const [layout, setLayout] = useState<Layout>("map-table");
  const [routeShape, setRouteShape] = useState<RouteShape>("auto");
  const [detectedCircular, setDetectedCircular] = useState(false);
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>(defaultScheduleMode);
  const [kind, setKind] = useState<LineKind>("Exprés");
  const [night, setNight] = useState(false);
  const [gradient, setGradient] = useState(true);
  const [current, setCurrent] = useState(0);
  const [lineCode, setLineCode] = useState("");
  const [lineTitle, setLineTitle] = useState("");
  const [lineColor, setLineColor] = useState("#93D500");
  const [hexDraft, setHexDraft] = useState("#93D500");
  const [customColorOpen, setCustomColorOpen] = useState(false);
  const [badgeInk, setBadgeInk] = useState<BadgeInk>("white");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [period, setPeriod] = useState("Dilluns a divendres feiners");
  const [periodMode, setPeriodMode] = useState<PeriodMode>("single");
  const [operator, setOperator] = useState("");
  const [validity, setValidity] = useState("");
  const [generatedOn, setGeneratedOn] = useState(currentDateLabel);
  const [contact, setContact] = useState("");
  const [infoUrl, setInfoUrl] = useState("");
  const [accessible, setAccessible] = useState(true);
  const [generalView, setGeneralView] = useState(defaultGeneralView);
  const [defaultLogos, setDefaultLogos] = useState(emptyFooterLogos);
  const [leftLogoOverride, setLeftLogo] = useState<string | null>(null);
  const [rightLogoOverride, setRightLogo] = useState<string | null>(null);
  const leftLogo = leftLogoOverride ?? defaultLogos.left;
  const rightLogo = rightLogoOverride ?? defaultLogos.right;
  const [brandLoading, setBrandLoading] = useState(Boolean(account));
  const [brandSaving, setBrandSaving] = useState(false);
  const [brandFeedback, setBrandFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [activeTab, setActiveTab] = useState<EditorPanel>(defaultEditorPanel);
  const fileRef = useRef<HTMLInputElement>(null);
  const legacyFileRef = useRef<HTMLInputElement>(null);
  const leftLogoRef = useRef<HTMLInputElement>(null);
  const rightLogoRef = useRef<HTMLInputElement>(null);
  const [pendingUpload, setPendingUpload] = useState<{ file: File; feeds: GtfsFeedOption[] } | null>(null);
  const [gtfsFileName, setGtfsFileName] = useState("");
  const [feedIndex, setFeedIndex] = useState(-1);
  const [dataset, setDataset] = useState<GtfsDataset | null>(null);
  const [selectedRoute, setSelectedRoute] = useState("");
  const [routeQuery, setRouteQuery] = useState("");
  const [selectedDirection, setSelectedDirection] = useState("0");
  const [selectedService, setSelectedService] = useState("");
  const [gtfsStatus, setGtfsStatus] = useState<"idle" | "reading" | "ready" | "error">("idle");
  const [gtfsMessage, setGtfsMessage] = useState("");
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [importNotes, setImportNotes] = useState<string[]>([]);
  const [importTripStarts, setImportTripStarts] = useState<string[]>([]);
  const [importedTrips, setImportedTrips] = useState(0);
  const [gtfsUsesFrequencies, setGtfsUsesFrequencies] = useState(false);
  const [exportPage, setExportPage] = useState<RenderedVersion | null>(null);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [exportProgress, setExportProgress] = useState("");
  const [exportError, setExportError] = useState("");
  const downloadButtonRef = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState(78);
  const [allPeriodImports, setAllPeriodImports] = useState<LineImport[]>([]);
  const [pendingProjectAction, setPendingProjectAction] = useState<ProjectAction | null>(null);
  const [saveDialog, setSaveDialog] = useState<{ after?: ProjectAction } | null>(null);
  const [projectName, setProjectName] = useState("");
  const [savedSnapshot, setSavedSnapshot] = useState("");
  const [sourceId, setSourceId] = useState("");
  const sourceDraftRef = useRef<SourceDraft | null>(null);
  const originalRef = useRef<File | null>(null);
  const storedSourceRef = useRef<SourceInfo | null>(null);
  const cloudIdRef = useRef("");
  const savedProjectRef = useRef<CloudProject | null>(null);
  const savingRef = useRef(false);
  const [cloudSaving, setCloudSaving] = useState(false);
  const [cloudError, setCloudError] = useState("");
  const [switching, setSwitching] = useState(false);
  const [projectListError, setProjectListError] = useState("");
  const [editingTimes, setEditingTimes] = useState<number | null>(null);
  const [timesDraft, setTimesDraft] = useState("");
  const [draggedStop, setDraggedStop] = useState<number | null>(null);
  const [dragOverStop, setDragOverStop] = useState<number | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{ stop: Stop; index: number } | null>(null);
  const [lastRemoved, setLastRemoved] = useState<{ stop: Stop; index: number; previousCurrent: number } | null>(null);
  const paperStackRef = useRef<HTMLDivElement>(null);
  const dragTargetRef = useRef<number | null>(null);

  const projectData = useMemo(() => ({
    version: 1, stops, layout, routeShape, scheduleMode, kind, night, gradient, current, lineCode, lineTitle,
    lineColor, badgeInk, origin, destination, period, periodMode, operator, validity, generatedOn,
    contact, infoUrl, accessible, generalView, leftLogo, rightLogo, sourceId, feedIndex, selectedRoute,
    selectedDirection, selectedService, importWarnings, importNotes, importTripStarts, importedTrips,
    detectedCircular, gtfsUsesFrequencies, allPeriodImports, zoom, activeTab,
  }), [stops, layout, routeShape, scheduleMode, kind, night, gradient, current, lineCode, lineTitle, lineColor, badgeInk, origin, destination, period, periodMode, operator, validity, generatedOn, contact, infoUrl, accessible, generalView, leftLogo, rightLogo, sourceId, feedIndex, selectedRoute, selectedDirection, selectedService, importWarnings, importNotes, importTripStarts, importedTrips, detectedCircular, gtfsUsesFrequencies, allPeriodImports, zoom, activeTab]);
  // The sidebar is navigation, not a document edit.
  const projectSnapshot = useMemo(() => snapshotJson({ ...projectData, activeTab: undefined }), [projectData]);
  const hasProjectData = stops.length > 0 || Boolean(sourceId || lineCode.trim() || lineTitle.trim() || origin.trim() || destination.trim() || operator.trim());
  const isDirty = hasProjectData && projectSnapshot !== savedSnapshot;

  const suggestedProjectName = ([lineCode, lineTitle].filter(Boolean).join(" · ") || gtfsFileName || "Horari sense títol").slice(0, 100).trim();
  const saveProject = async (firstSave?: { name: string; folder: FolderScope }) => {
    if (!isDirty) return true;
    const previous = savedProjectRef.current;
    if (savingRef.current || (!previous && !firstSave)) return false;
    savingRef.current = true;
    setCloudSaving(true);
    setCloudError("");
    try {
      const id = cloudIdRef.current ||= crypto.randomUUID();
      const draft = sourceDraftRef.current;
      const name = firstSave?.name ?? projectName;
      const folder = firstSave ? firstSave.folder : draftFolderRef.current;
      if ("demo" in projectWorkspace) {
        const source = draft ? { id: draft.id, name: draft.name, bytes: draft.bytes } : storedSourceRef.current;
        savedProjectRef.current = await storeDemoProject(projectWorkspace, id, previous, name,
          projectData, source, originalRef.current, folder);
        storedSourceRef.current = source;
      } else {
        const previousSource = storedSourceRef.current;
        const nextSource = draft && previousSource?.id !== draft.id ? await uploadOriginal(projectWorkspace, id, draft) : previousSource;
        savedProjectRef.current = await storeCloudProject(projectWorkspace, id, previous, name,
          projectData, nextSource, folder);
        storedSourceRef.current = nextSource;
        if (previousSource && nextSource && previousSource.id !== nextSource.id) {
          void removeCloudOriginal(projectWorkspace, id, previousSource).catch(() => undefined);
        }
      }
      sourceDraftRef.current = null;
      if (firstSave) {
        setProjectName(firstSave.name);
        draftFolderRef.current = firstSave.folder;
      }
      setSavedSnapshot(projectSnapshot);
      return true;
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : "No s’ha pogut desar el projecte. Torna-ho a provar.");
      return false;
    } finally {
      savingRef.current = false;
      setCloudSaving(false);
    }
  };

  useEffect(() => {
    if (!account || !("client" in account)) return;
    let active = true;
    checkEmmaAdmin(account).then((allowed) => { if (active) setIsAdmin(allowed); },
      () => { if (active) setIsAdmin(false); });
    return () => { active = false; };
  }, [account]);

  useEffect(() => {
    if (!account) return;
    let active = true;
    const read = "demo" in account ? readDemoFooterLogos(account) : readCloudFooterLogos(account);
    read.then((logos) => { if (active) setDefaultLogos(logos); }, () => {
      if (active) setBrandFeedback({ text: "No s’han pogut carregar els logos per defecte.", error: true });
    }).finally(() => { if (active) setBrandLoading(false); });
    return () => { active = false; };
  }, [account]);

  useEffect(() => {
    const syncDraft = window.setTimeout(() => setHexDraft(lineColor.toUpperCase()), 0);
    return () => window.clearTimeout(syncDraft);
  }, [lineColor]);

  useEffect(() => {
    if (!isDirty) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [isDirty]);

  useEffect(() => {
    if (!lastRemoved) return;
    const timer = window.setTimeout(() => setLastRemoved(null), 7000);
    return () => window.clearTimeout(timer);
  }, [lastRemoved]);

  const effectiveCircular = routeShape === "circular" || (routeShape === "auto" && detectedCircular);
  const useFrequency = scheduleMode === "frequency";
  const effectiveLayout = layout;
  const periodVariants = useMemo(() => (periodMode === "all" && allPeriodImports.length
    ? allPeriodImports.map((item) => ({ label: item.period, stops: item.stops, notes: item.notes, tripStarts: item.tripStarts }))
    : [{ label: period, stops, notes: importNotes, tripStarts: importTripStarts }]).map((variant) => ({
      ...variant,
      physicalStopIndices: variant.stops.flatMap((stop, index) => variant.stops.findIndex((candidate) => samePhysicalStop(candidate, stop)) === index ? [index] : []),
    })), [periodMode, allPeriodImports, period, stops, importNotes, importTripStarts]);
  const overviewVariant = useMemo(() => periodVariants.find((variant) => variant.label === period) || periodVariants[0], [periodVariants, period]);
  const currentRenderedVersions = useMemo<RenderedVersion[]>(() => {
    if (generalView && overviewVariant) {
      return [{ page: singlePageOverview(overviewVariant.stops, effectiveLayout, useFrequency, overviewVariant.tripStarts), stop: undefined, stopIndex: -1, overview: true, periodLabel: overviewVariant.label, periodNotes: overviewVariant.notes }];
    }
    return periodVariants.flatMap((variant) => {
      const selected = stops[current];
      const occurrence = variant.stops.findIndex((stop) => sameStopOccurrence(stop, selected));
      const stopIndex = occurrence >= 0 ? occurrence : variant.stops.findIndex((stop) => samePhysicalStop(stop, selected));
      return paginate(variant.stops, stopIndex, effectiveLayout, useFrequency, variant.tripStarts).map((page) => ({ page, stop: variant.stops[stopIndex], stopIndex, overview: stopIndex < 0, periodLabel: variant.label, periodNotes: variant.notes }));
    });
  }, [periodVariants, overviewVariant, stops, current, generalView, effectiveLayout, useFrequency]);
  const allRenderedVersions = useMemo<RenderedVersion[]>(() => generalView ? [] : periodVariants.flatMap((variant) => [
      { page: singlePageOverview(variant.stops, effectiveLayout, useFrequency, variant.tripStarts), stop: undefined, stopIndex: -1, overview: true, periodLabel: variant.label, periodNotes: variant.notes },
      ...variant.physicalStopIndices.flatMap((stopIndex) => {
        const stop = variant.stops[stopIndex];
        return paginate(variant.stops, stopIndex, effectiveLayout, useFrequency, variant.tripStarts).map((page) => ({ page, stop, stopIndex, overview: false, periodLabel: variant.label, periodNotes: variant.notes }));
      }),
    ]), [generalView, periodVariants, effectiveLayout, useFrequency]);
  const pages = currentRenderedVersions;
  const pagesToExport = generalView ? currentRenderedVersions : allRenderedVersions;
  const renderedVersions = exportPage ? [exportPage] : currentRenderedVersions;
  const directionOptions = useMemo(() => dataset && selectedRoute ? directionsFor(dataset, selectedRoute) : [], [dataset, selectedRoute]);
  const serviceOptions = useMemo(() => dataset && selectedRoute ? servicesFor(dataset, selectedRoute, selectedDirection) : [], [dataset, selectedRoute, selectedDirection]);
  const routeSearchOptions = useMemo(() => {
    if (!dataset) return [];
    const query = normalizeRouteSearch(routeQuery);
    return dataset.routes
      .map((route) => {
        const code = normalizeRouteSearch(route.shortName || route.id);
        const label = routeSearchLabel(route);
        const title = normalizeRouteSearch(route.longName);
        const searchable = normalizeRouteSearch(`${route.id} ${label}`);
        const score = !query ? 4 : code === query ? 0 : code.startsWith(query) ? 1 : title.startsWith(query) ? 2 : 3;
        return { route, label, searchable, score };
      })
      .filter((item) => !query || query.split(/\s+/).every((term) => item.searchable.includes(term)))
      .sort((a, b) => a.score - b.score || a.label.localeCompare(b.label, "ca", { numeric: true }))
      .slice(0, 12);
  }, [dataset, routeQuery]);
  const versionCount = stops.length
    ? (generalView ? 1 : periodVariants.reduce((total, variant) => total + variant.physicalStopIndices.length + 1, 0))
    : 0;

  const updateStop = (index: number, key: "name" | "code", value: string) => {
    setStops((old) => old.map((s, i) => i === index ? { ...s, [key]: value } : s));
  };

  const updateStopTimes = (index: number, value: string) => {
    const times = value.split(/[;,\s]+/).map((time) => time.trim().replace(".", ":")).filter(Boolean);
    setImportTripStarts([]);
    setStops((old) => old.map((stop, stopIndex) => stopIndex === index ? { ...stop, times } : stop));
  };

  const moveStop = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= stops.length) return;
    setStops((old) => {
      const next = [...old];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setCurrent((selected) => selected === index ? target : selected === target ? index : selected);
    setEditingTimes((selected) => selected === index ? target : selected === target ? index : selected);
  };

  const reorderStop = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= stops.length || to >= stops.length) return;
    const remapIndex = (selected: number) => {
      if (selected === from) return to;
      if (from < to && selected > from && selected <= to) return selected - 1;
      if (from > to && selected >= to && selected < from) return selected + 1;
      return selected;
    };
    setStops((old) => {
      const next = [...old];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setCurrent(remapIndex);
    setEditingTimes((selected) => selected === null ? null : remapIndex(selected));
  };

  const finishStopDrag = () => {
    dragTargetRef.current = null;
    setDraggedStop(null);
    setDragOverStop(null);
  };

  const trackStopDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const group = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>(".stop-editor-group");
    const target = Number(group?.dataset.stopIndex);
    if (!Number.isInteger(target) || target === dragTargetRef.current) return;
    dragTargetRef.current = target;
    setDragOverStop(target);
  };

  const removeStop = (index: number) => {
    if (stops.length <= 1) return;
    setLastRemoved({ stop: stops[index], index, previousCurrent: current });
    setStops((old) => old.filter((_, i) => i !== index));
    setCurrent((selected) => {
      if (selected > index) return selected - 1;
      if (selected === index) return Math.min(index, stops.length - 2);
      return selected;
    });
    setEditingTimes(null);
    setTimesDraft("");
    setPendingRemoval(null);
  };

  const requestRemoveStop = (index: number) => {
    if (stops.length <= 1) return;
    setPendingRemoval({ stop: stops[index], index });
  };

  const undoRemoveStop = () => {
    if (!lastRemoved) return;
    setStops((old) => [...old.slice(0, lastRemoved.index), lastRemoved.stop, ...old.slice(lastRemoved.index)]);
    setCurrent(lastRemoved.previousCurrent);
    setLastRemoved(null);
  };

  const addStopAfterCurrent = () => {
    const index = generalView ? stops.length : Math.min(current + 1, stops.length);
    const stop: Stop = { code: "", name: "Nova parada", times: [] };
    setStops((old) => [...old.slice(0, index), stop, ...old.slice(index)]);
    setCurrent(index);
    setEditingTimes(index);
    setTimesDraft("");
  };

  const showGtfsLine = (imported: LineImport) => {
    setAllPeriodImports([]);
    setPeriodMode("single");
    setStops(imported.stops);
    setImportTripStarts(imported.tripStarts);
    setCurrent(0);
    setLineCode(imported.lineCode);
    setLineTitle(imported.routeLongName);
    setLineColor(imported.lineColor);
    setBadgeInk(imported.lineTextColor);
    setOrigin(imported.origin);
    setDestination(imported.destination);
    setOperator(imported.operator);
    setPeriod(imported.period);
    setValidity(imported.validity);
    setGeneratedOn(currentDateLabel());
    setDetectedCircular(imported.circular);
    setNight(imported.night);
    setAccessible(imported.accessible);
    setImportWarnings(imported.warnings);
    setImportNotes(imported.notes);
    setImportedTrips(imported.trips);
    setGtfsUsesFrequencies(imported.frequencyBased);
    setEditingTimes(null);
    setTimesDraft("");
    setLastRemoved(null);
    setGtfsStatus("ready");
    setGtfsMessage(`${imported.stops.length} parades · ${imported.trips} expedicions · ${imported.circular ? "línia circular" : "línia normal"}`);
  };

  const applyGtfsLine = (source: GtfsDataset, routeId: string, direction: string, serviceId: string) => {
    setGtfsStatus("reading");
    setGtfsMessage("Construint el patró principal i els horaris…");
    window.setTimeout(() => {
      try {
        const imported = importLine(source, routeId, direction, serviceId);
        showGtfsLine(imported);
      } catch (error) {
        setGtfsStatus("error");
        setGtfsMessage(error instanceof Error ? error.message : "No s’ha pogut generar aquesta línia.");
      }
    }, 20);
  };

  const chooseDataset = (option: GtfsFeedOption, index: number, file: File) => {
    setGtfsStatus("reading");
    setGtfsMessage("Llegint línies, calendaris i parades…");
    window.setTimeout(() => {
      try {
        const parsed = parseGtfsFeed(option);
        const firstRoute = parsed.routes[0];
        if (!firstRoute) throw new Error("Aquest feed no conté línies d’autobús.");
        const direction = directionsFor(parsed, firstRoute.id)[0]?.id || "";
        const service = servicesFor(parsed, firstRoute.id, direction)[0]?.id || "";
        const imported = importLine(parsed, firstRoute.id, direction, service);
        const id = crypto.randomUUID();
        sourceDraftRef.current = { id, name: file.name, bytes: file.size, file };
        setSourceId(id);
        originalRef.current = file;
        setGtfsFileName(file.name);
        setDataset(parsed);
        setFeedIndex(index);
        setSelectedRoute(firstRoute.id);
        setRouteQuery("");
        setSelectedDirection(direction);
        setSelectedService(service);
        setPendingUpload(null);
        showGtfsLine(imported);
        setActiveTab("line");
      } catch (error) {
        setGtfsStatus("error");
        setGtfsMessage(error instanceof Error ? error.message : "No s’ha pogut llegir el GTFS.");
      }
    }, 20);
  };

  const handleGtfs = async (file?: File) => {
    if (!file || switching || savingRef.current || gtfsStatus === "reading") return;
    setActiveTab("file");
    setCloudError("");
    setPendingUpload(null);
    setGtfsStatus("reading");
    setGtfsMessage("Validant el paquet GTFS…");
    try {
      sourcePartSizes(file.size);
      const options = discoverGtfsFeeds(await file.arrayBuffer(), file.name);
      if (options.length === 1) chooseDataset(options[0], 0, file);
      else {
        setPendingUpload({ file, feeds: options });
        setGtfsStatus("idle");
        setGtfsMessage(`Hem trobat ${options.length} feeds. Tria quin vols importar.`);
      }
    } catch (error) {
      setGtfsStatus("error");
      setGtfsMessage(error instanceof Error ? error.message : "El fitxer no és un GTFS vàlid.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const changeRoute = (routeId: string) => {
    if (!dataset) return;
    setRouteQuery("");
    if (routeId === selectedRoute) return;
    const direction = directionsFor(dataset, routeId)[0]?.id || "";
    const service = servicesFor(dataset, routeId, direction)[0]?.id || "";
    setSelectedRoute(routeId);
    setSelectedDirection(direction);
    setSelectedService(service);
    applyGtfsLine(dataset, routeId, direction, service);
  };

  const updateRouteSearch = (value: string) => {
    setRouteQuery(value);
    const query = normalizeRouteSearch(value);
    if (!dataset || !query) return;
    const match = dataset.routes.find((route) => normalizeRouteSearch(routeSearchLabel(route)) === query);
    // Applying a datalist suggestion should not intercept a shorter code while the user is still typing.
    if (!match) return;
    const ambiguousCode = !match.longName && dataset.routes.some((route) => route.id !== match.id && normalizeRouteSearch(route.shortName || route.id).startsWith(query));
    if (!ambiguousCode) changeRoute(match.id);
  };

  const changeDirection = (direction: string) => {
    if (!dataset) return;
    const service = servicesFor(dataset, selectedRoute, direction)[0]?.id || "";
    setSelectedDirection(direction);
    setSelectedService(service);
    applyGtfsLine(dataset, selectedRoute, direction, service);
  };

  const changeService = (service: string) => {
    if (!dataset) return;
    setSelectedService(service);
    applyGtfsLine(dataset, selectedRoute, selectedDirection, service);
  };

  const loadAllPeriods = () => {
    setPeriodMode("all");
    if (!dataset) return;
    setGtfsStatus("reading");
    setGtfsMessage("Agrupant els períodes de servei en una mateixa publicació…");
    window.setTimeout(() => {
      try {
        const seen = new Set<string>();
        const representativeServices = serviceOptions.filter((service) => {
          if (seen.has(service.label)) return false;
          seen.add(service.label);
          return true;
        });
        const imports = representativeServices.map((service) => importLine(dataset, selectedRoute, selectedDirection, service.id));
        setAllPeriodImports(imports);
        setGtfsStatus("ready");
        setGtfsMessage(`${imports.length} períodes agrupats · ${imports.reduce((total, item) => total + item.trips, 0)} expedicions analitzades`);
      } catch (error) {
        setPeriodMode("single");
        setGtfsStatus("error");
        setGtfsMessage(error instanceof Error ? error.message : "No s’han pogut agrupar els períodes.");
      }
    }, 20);
  };

  const handleFile = async (file?: File) => {
    if (!file) return;
    try {
      if (/\.xlsx?$/i.test(file.name)) {
        const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const parsed = parseCSV(XLSX.utils.sheet_to_csv(sheet));
        if (parsed.length) { setStops(parsed); setImportTripStarts([]); setCurrent(0); setActiveTab("stops"); }
        else throw new Error("La plantilla no conté cap parada.");
        return;
      }
      const parsed = parseCSV(await file.text());
      if (parsed.length) { setStops(parsed); setImportTripStarts([]); setCurrent(0); setActiveTab("stops"); }
      else throw new Error("La plantilla no conté cap parada.");
    } catch (error) {
      alert(error instanceof Error ? error.message : "No s’ha pogut importar la plantilla Emma.");
    }
  };

  const downloadEmmaTemplate = () => {
    const csv = "codi,parada,06:20,06:50\n1001,Parada d’exemple,06:20,06:50\n";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "plantilla-emma.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  const handleLogo = (side: "left" | "right", file?: File) => {
    if (!file) return;
    const type = file.type || (/\.svg$/i.test(file.name) ? "image/svg+xml" : "");
    if (!logoMimeTypes.includes(type)) {
      setBrandFeedback({ text: "Puja un logo en format SVG, PNG, JPG o WebP.", error: true });
      return;
    }
    if (!file.size || file.size > maxLogoBytes) {
      setBrandFeedback({ text: "El logo ha de tenir contingut i no pot superar 1 MB.", error: true });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      if (!validFooterLogo(value) || !value) {
        setBrandFeedback({ text: "No s’ha pogut llegir el logo.", error: true });
        return;
      }
      if (side === "left") setLeftLogo(value);
      else setRightLogo(value);
      setBrandFeedback(null);
    };
    reader.onerror = () => setBrandFeedback({ text: "No s’ha pogut llegir el logo.", error: true });
    reader.readAsDataURL(file.type === type ? file : new Blob([file], { type }));
  };

  const saveBrandDefaults = async () => {
    if (!account || brandSaving || brandLoading) return;
    const logos = { left: leftLogo, right: rightLogo };
    setBrandSaving(true);
    setBrandFeedback(null);
    try {
      if ("demo" in account) await writeDemoFooterLogos(account, logos);
      else await writeCloudFooterLogos(account, logos);
      setDefaultLogos(logos);
      setBrandFeedback({ text: logos.left || logos.right ? "Logos desats per defecte." : "Logos per defecte retirats.", error: false });
    } catch (error) {
      setBrandFeedback({ text: error instanceof Error ? error.message : "No s’han pogut desar els logos per defecte.", error: true });
    } finally { setBrandSaving(false); }
  };

  const closeDownload = () => {
    setDownloadOpen(false);
    setExportError("");
    requestAnimationFrame(() => downloadButtonRef.current?.focus());
  };

  const exportDocument = async (format: ExportFormat) => {
    if (!stops.length || exportProgress) return;
    setExportError("");
    setExportProgress("Preparant la descàrrega…");
    try {
      if (!pagesToExport.length) throw new Error("No hi ha cap pàgina per exportar.");
      const print = format === "print-pdf";
      const pdfSize: [number, number] = print ? [PRINT_PAGE_WIDTH_MM, PRINT_PAGE_HEIGHT_MM] : [210, 297];
      const { jsPDF } = format === "svg" ? {} : await import("jspdf");
      const svgExporter = format === "svg" ? await import("./lib/emma-svg") : null;
      const svgPages: string[] = [];
      await document.fonts?.ready;
      document.body.classList.add("pdf-exporting");
      const pdf = jsPDF ? new jsPDF({ orientation: "portrait", unit: "mm", format: pdfSize, compress: true, putOnlyUsedFonts: true }) : null;
      pdf?.setProperties({ title: `${lineCode || "Emma"} · ${lineTitle || "Horaris"}`, subject: "Horaris de transport públic", creator: "Emma · Creador d’horaris" });
      for (let index = 0; index < pagesToExport.length; index += 1) {
        setExportProgress(`Generant pàgina ${index + 1} de ${pagesToExport.length}…`);
        setExportPage(pagesToExport[index]);
        await afterNextPaint();
        const element = paperStackRef.current?.querySelector<HTMLElement>(".paper-wrap .timetable");
        if (!element) throw new Error(`No s’ha pogut preparar la pàgina ${index + 1}.`);
        if (svgExporter) svgPages.push(svgExporter.renderTimetableSvg(element));
        if (pdf) {
          if (index > 0) pdf.addPage(pdfSize, "portrait");
          const canvas = await renderElementWithBrowser(element);
          const image = (print ? canvasWithUniformBleed(canvas) : canvas).toDataURL("image/png");
          const inset = print ? PRINT_SLUG_MM : 0;
          pdf.addImage(image, "PNG", inset, inset, print ? PRINT_ARTWORK_WIDTH_MM : 210, print ? PRINT_ARTWORK_HEIGHT_MM : 297, `emma-page-${index}`, "FAST");
          if (print) {
            setPrintPageBoxes(pdf);
            pdf.setDrawColor(0, 0, 0);
            pdf.setLineWidth(0.15);
            drawCropMarks(pdf);
          }
        }
      }
      const filename = `emma-${(lineCode || "horaris").replace(/[^a-z0-9_-]+/gi, "-").toLowerCase()}`;
      if (pdf) {
        downloadExport(pdf.output("blob"), `${filename}${print ? "-impremta" : ""}.pdf`);
      } else if (svgPages.length === 1) {
        downloadExport(new Blob(svgPages, { type: "image/svg+xml;charset=utf-8" }), `${filename}.svg`);
      } else {
        const { zipSync, strToU8 } = await import("fflate");
        const digits = Math.max(2, String(svgPages.length).length);
        const files = Object.fromEntries(svgPages.map((svg, index) => [`${filename}-${String(index + 1).padStart(digits, "0")}.svg`, strToU8(svg)]));
        const zip = zipSync(files);
        downloadExport(new Blob([new Uint8Array(zip)], { type: "application/zip" }), `${filename}-svg.zip`);
      }
      closeDownload();
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "No s’ha pogut preparar la descàrrega.");
    } finally {
      document.body.classList.remove("pdf-exporting");
      setExportPage(null);
      setExportProgress("");
    }
  };

  const resetProject = () => {
    cloudIdRef.current = "";
    savedProjectRef.current = null;
    sourceDraftRef.current = null;
    originalRef.current = null;
    storedSourceRef.current = null;
    setSourceId("");
    setCloudError("");
    setFeedIndex(-1);
    setStops([]);
    setLayout("map-table");
    setRouteShape("auto");
    setDetectedCircular(false);
    setScheduleMode(defaultScheduleMode);
    setKind("Exprés");
    setNight(false);
    setGradient(true);
    setCurrent(0);
    setLineCode("");
    setLineTitle("");
    setLineColor("#93D500");
    setCustomColorOpen(false);
    setBadgeInk("white");
    setOrigin("");
    setDestination("");
    setPeriod("Dilluns a divendres feiners");
    setPeriodMode("single");
    setOperator("");
    setValidity("");
    setGeneratedOn(currentDateLabel());
    setContact("");
    setInfoUrl("");
    setAccessible(true);
    setGeneralView(defaultGeneralView);
    setLeftLogo(null);
    setRightLogo(null);
    setBrandFeedback(null);
    setActiveTab(defaultEditorPanel);
    setPendingUpload(null);
    setGtfsFileName("");
    setDataset(null);
    setSelectedRoute("");
    setRouteQuery("");
    setSelectedDirection("0");
    setSelectedService("");
    setGtfsStatus("idle");
    setGtfsMessage("");
    setImportWarnings([]);
    setImportNotes([]);
    setImportTripStarts([]);
    setImportedTrips(0);
    setGtfsUsesFrequencies(false);
    setAllPeriodImports([]);
    setZoom(78);
    setSavedSnapshot("");
    setProjectName("");
    setEditingTimes(null);
    setTimesDraft("");
    setPendingRemoval(null);
    setLastRemoved(null);
    setPendingProjectAction(null);
    setSaveDialog(null);
  };

  const busyEditor = cloudSaving || switching || gtfsStatus === "reading" || Boolean(exportProgress);

  const openEditor = () => {
    if (!busyEditor && !savingRef.current) setScreen("editor");
  };

  const startNewProject = () => {
    const destinationFolder = screen === "library" ? folderScope : null;
    resetProject();
    draftFolderRef.current = destinationFolder;
    setProjectListError("");
    setScreen("editor");
  };

  const requestNewProject = () => {
    requestProjectAction({ kind: "new" });
  };

  const navigateAccount = (target: Exclude<EmmaScreen, "editor">) => {
    if ((!account && (target === "profile" || target === "admin")) || busyEditor || savingRef.current || target === screen) return;
    setProjectListError("");
    setScreen(target);
  };

  const showProjects = () => {
    if (busyEditor || savingRef.current) return;
    setFolderScope(null);
    navigateAccount("library");
  };

  const browseProjects = () => {
    if (busyEditor || savingRef.current) return;
    setFolderScope(draftFolderRef.current);
    navigateAccount("library");
  };

  const openProject = async (target: CloudProjectSummary) => {
    setSwitching(true);
    setProjectListError("");
    try {
      const saved = "demo" in projectWorkspace ? await readDemoProject(projectWorkspace, target.id) : await readCloudProject(projectWorkspace, target.id);
      const value = saved.snapshot as Partial<typeof projectData> | null;
      if (!value || value.version !== 1 || !Array.isArray(value.stops)
        || Object.keys(projectData).some((key) => key !== "zoom" && key !== "activeTab" && key !== "scheduleMode" && key !== "generalView" && !(key in value))) {
        throw new Error("El projecte no té un format compatible amb aquesta versió d’Emma.");
      }
      const data = value as typeof projectData;
      let file: File | null = null;
      if (saved.source) {
        if ("client" in projectWorkspace) file = await downloadOriginal(projectWorkspace, saved.id, saved.source);
        else if ("original" in saved && saved.original instanceof Blob && saved.original.size === saved.source.bytes) file = new File([saved.original], saved.source.name, { type: "application/zip" });
        else throw new Error("No s’ha pogut recuperar el GTFS original.");
      }
      const options = file ? discoverGtfsFeeds(await file.arrayBuffer(), file.name) : [];
      const feed = options[data.feedIndex];
      const parsed = feed ? parseGtfsFeed(feed) : null;
      const savedZoom = typeof data.zoom === "number" && data.zoom >= 40 && data.zoom <= 148 ? data.zoom : 78;
      const savedTab = restoreEditorPanel(data.activeTab);
      const savedScheduleMode = restoreScheduleMode(data.scheduleMode);
      const savedGeneralView = restoreGeneralView(data.generalView);

      resetProject();
      cloudIdRef.current = saved.id;
      draftFolderRef.current = saved.folderId;
      savedProjectRef.current = saved;
      setProjectName(saved.title);
      originalRef.current = file;
      storedSourceRef.current = saved.source;
      setSourceId(data.sourceId);
      setFeedIndex(data.feedIndex);
      setGtfsFileName(file?.name || "");
      setDataset(parsed);
      setStops(data.stops);
      setLayout(data.layout);
      setRouteShape(data.routeShape);
      setDetectedCircular(data.detectedCircular);
      setScheduleMode(savedScheduleMode);
      setKind(data.kind);
      setNight(data.night);
      setGradient(data.gradient);
      setCurrent(data.current);
      setLineCode(data.lineCode);
      setLineTitle(data.lineTitle);
      setLineColor(data.lineColor);
      setBadgeInk(data.badgeInk);
      setOrigin(data.origin);
      setDestination(data.destination);
      setOperator(data.operator);
      setPeriod(data.period);
      setPeriodMode(data.periodMode);
      setValidity(data.validity);
      setGeneratedOn(data.generatedOn);
      setContact(data.contact);
      setInfoUrl(data.infoUrl);
      setAccessible(data.accessible);
      setGeneralView(savedGeneralView);
      setLeftLogo(data.leftLogo);
      setRightLogo(data.rightLogo);
      setSelectedRoute(data.selectedRoute);
      setSelectedDirection(data.selectedDirection);
      setSelectedService(data.selectedService);
      setImportWarnings(data.importWarnings);
      setImportNotes(data.importNotes);
      setImportTripStarts(data.importTripStarts);
      setImportedTrips(data.importedTrips);
      setGtfsUsesFrequencies(data.gtfsUsesFrequencies);
      setAllPeriodImports(data.allPeriodImports);
      setZoom(savedZoom);
      setActiveTab(savedTab);
      setGtfsStatus(parsed ? "ready" : "idle");
      setSavedSnapshot(snapshotJson({ ...data, scheduleMode: savedScheduleMode, generalView: savedGeneralView, zoom: savedZoom, activeTab: undefined }));
      setScreen("editor");
    } catch (error) {
      setProjectListError(error instanceof Error ? error.message : "No s’ha pogut obrir el projecte.");
    } finally {
      setSwitching(false);
    }
  };

  const signOut = async () => {
    if (!account) return;
    setSwitching(true);
    try {
      if ("demo" in account) {
        endDemoSession();
        onDemoAccount(null);
      } else {
        const { error } = await account.client.auth.signOut({ scope: "local" });
        if (error) throw error;
      }
    } catch {
      setCloudError("No s’ha pogut tancar la sessió. Torna-ho a provar.");
    } finally {
      setSwitching(false);
    }
  };

  function performProjectAction(action: ProjectAction) {
    setPendingProjectAction(null);
    if (action.kind === "new") startNewProject();
    else if (action.kind === "open") void openProject(action.project);
    else void signOut();
  }

  function requestProjectAction(action: ProjectAction) {
    if (busyEditor || savingRef.current) return;
    setCloudError("");
    if (isDirty) setPendingProjectAction(action);
    else performProjectAction(action);
  }

  async function requestSave(after?: ProjectAction) {
    if (busyEditor || savingRef.current || !isDirty) return;
    if (!savedProjectRef.current) {
      setCloudError("");
      setPendingProjectAction(null);
      setSaveDialog({ after });
      return;
    }
    if (await saveProject() && after) performProjectAction(after);
  }

  const downloadGtfs = () => {
    const file = originalRef.current;
    if (!file) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (account && (demo || isAdmin) && supportMember) {
    return <EmmaSupportNavigation key={supportMember.id} account={account} member={supportMember}
      onExit={() => { setSupportMember(null); setScreen("admin"); }} />;
  }

  const projectModalOpen = Boolean(pendingProjectAction || saveDialog || deleteAccountOpen || downloadOpen);
  const siteHeader = <SiteHeader account={account} screen={screen} onEditor={openEditor} onNewProject={requestNewProject}
    onProjects={showProjects} onSignOut={() => requestProjectAction({ kind: "logout" })}
    onProfile={() => navigateAccount("profile")} onSupport={() => navigateAccount("support")} onAbout={() => navigateAccount("about")}
    onPrivacy={() => navigateAccount("privacy")}
    onAdmin={demo || isAdmin ? () => navigateAccount("admin") : undefined}
    onDelete={() => setDeleteAccountOpen(true)} busy={busyEditor || projectModalOpen} />;
  const accountRemoval = deleteAccountOpen && account && <EmmaAccountRemoval account={account}
    onClose={() => setDeleteAccountOpen(false)} onRemoved={() => onDemoAccount(null)}
    onSupport={() => { setDeleteAccountOpen(false); navigateAccount("support"); }} />;
  const projectConfirmation = pendingProjectAction && <EmmaPanel title="Vols desar els canvis?" busy={cloudSaving} onClose={() => setPendingProjectAction(null)}>
    <div className="emma-settings-form">
      <p>El projecte actual té canvis sense desar. Si continues sense desar-los, es perdran.</p>
      {cloudError && <p className="emma-inline-error" role="alert">{cloudError}</p>}
      <div className="emma-form-actions emma-unsaved-actions">
        <button type="button" className="emma-ui-plain" autoFocus disabled={cloudSaving} onClick={() => setPendingProjectAction(null)}>Cancel·la</button>
        <button type="button" className="emma-ui-danger" disabled={cloudSaving} onClick={() => performProjectAction(pendingProjectAction)}>Descarta els canvis</button>
        <button type="button" className="emma-ui-primary" disabled={cloudSaving} onClick={() => void requestSave(pendingProjectAction)}>{cloudSaving ? "Desant…" : "Desa i continua"}</button>
      </div>
    </div>
  </EmmaPanel>;
  const saveProjectPopup = saveDialog && <EmmaSaveProject account={projectWorkspace} suggestedName={suggestedProjectName} suggestedFolder={draftFolderRef.current}
    saving={cloudSaving} error={cloudError} onClose={() => { setSaveDialog(null); setCloudError(""); }} onSave={async (name, folder) => {
      if (!(await saveProject({ name, folder }))) return;
      setSaveDialog(null);
      if (saveDialog.after) performProjectAction(saveDialog.after);
    }} />;

  if (screen !== "editor") return <main className="emma-personal-shell">
    {siteHeader}
    {cloudError && !projectModalOpen && <p className="emma-cloud-banner" role="alert">{cloudError}</p>}
    <div inert={projectModalOpen}>
      {screen === "support" ? account ? <EmmaSupport account={account} /> : <EmmaSupport />
        : screen === "about" ? <EmmaAbout />
        : screen === "privacy" ? <EmmaPrivacyContent />
        : screen === "admin" && account ? demo || ("client" in account && isAdmin)
          ? <EmmaAdmin account={account} member={adminMember} onMember={setAdminMember} onSupport={setSupportMember} />
          : <p className="emma-info-page" role="alert">No tens accés al panell d’administració.</p>
        : screen === "profile" && account ? "client" in account ? <EmmaCloudProfile account={account} /> : <EmmaProfile account={account} onAccount={onDemoAccount} />
        : <EmmaLibrary account={projectWorkspace} scope={folderScope} onScope={setFolderScope} onNew={requestNewProject} onBackToEditor={hasProjectData ? openEditor : undefined}
        onOpen={(project) => requestProjectAction({ kind: "open", project })} onDelete={(id) => { if (id === cloudIdRef.current) resetProject(); }}
        busy={switching} error={projectListError} />}
    </div>
    {accountRemoval}
    {projectConfirmation}
    {saveProjectPopup}
  </main>;

  return (
    <main className="app-shell">
      {siteHeader}
      <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(event) => handleGtfs(event.target.files?.[0])} />
      <input ref={leftLogoRef} type="file" accept="image/svg+xml,image/png,image/jpeg,image/webp" hidden onChange={(event) => { handleLogo("left", event.target.files?.[0]); event.currentTarget.value = ""; }} />
      <input ref={rightLogoRef} type="file" accept="image/svg+xml,image/png,image/jpeg,image/webp" hidden onChange={(event) => { handleLogo("right", event.target.files?.[0]); event.currentTarget.value = ""; }} />
      <header className="topbar editor-subheader" inert={projectModalOpen}>
        <div className="brand">
          <nav className="workspace-path" aria-label="Document actual"><span>Eina d’horaris</span><i>/</i><b title={projectName || undefined}>{projectName || lineCode || "Nou projecte"}</b></nav>
        </div>
        <div className="top-actions">
          <span className={`saved ${isDirty ? "dirty" : ""}`} role="status"><i /> {cloudSaving ? "Desant…" : hasProjectData ? (isDirty ? "Canvis sense desar" : "client" in projectWorkspace ? "Desat al teu compte" : "Desat en local") : "Projecte buit"}</span>
          <button type="button" className="ghost project-editor-action" onClick={browseProjects} disabled={busyEditor}>Obre</button>
          <button type="button" className="ghost project-editor-action" onClick={() => void requestSave()} disabled={!isDirty || busyEditor}>{projectName ? "Desa els canvis" : "Desa"}</button>
          <button type="button" className="emma-download-button" ref={downloadButtonRef} aria-haspopup="dialog" aria-expanded={downloadOpen}
            onClick={() => setDownloadOpen(true)} disabled={!stops.length || busyEditor}><EmmaIcon name="download" /> Descarrega</button>
        </div>
      </header>

      {cloudError && !projectModalOpen && <p className="emma-cloud-banner" role="alert">{cloudError}</p>}
      <section className="workspace" inert={switching || cloudSaving || projectModalOpen}>
        <EditorSidebar panel={activeTab} onPanel={setActiveTab} hasGtfs={Boolean(gtfsFileName)} needsUpload={activeTab === "line" ? !dataset : !stops.length}>
          {activeTab === "info" && <>
            <section className="tool-block">
              <h3>Informació de línia</h3>
              <label className="section-label first-section">Servei</label>
              <div className="segmented">{(["AMB", "Exprés", "TMB"] as LineKind[]).map((v) => <button key={v} className={kind === v ? "on" : ""} onClick={() => { setKind(v); setLineColor(kindColors[v].main); }}>{v}</button>)}</div>
              <details className="color-accordion">
                <summary>Altres colors</summary>
                <div className="color-accordion-body">
                  <div className="color-presets" aria-label="Colors de línia">
                    {["#FFD800", "#93D500", "#E30613", "#008C81"].map((color) => <button key={color} aria-label={`Color ${color}`} className={lineColor.toUpperCase() === color ? "active" : ""} style={{ background: color }} onClick={() => setLineColor(color)} />)}
                    <button className={`add-color ${customColorOpen ? "active" : ""}`} aria-label="Afegeix un color personalitzat" aria-expanded={customColorOpen} onClick={() => setCustomColorOpen(!customColorOpen)}>＋</button>
                  </div>
                  {customColorOpen && <div className="custom-color-row">
                    <input className="custom-color-swatch" aria-label="Selector de color personalitzat" type="color" value={lineColor} onChange={(e) => setLineColor(e.target.value)} />
                    <label><span>Hexadecimal</span><input value={hexDraft} maxLength={7} spellCheck={false} onChange={(e) => { const value = e.target.value; setHexDraft(value); if (/^#[0-9a-fA-F]{6}$/.test(value)) setLineColor(value); }} /></label>
                  </div>}
                  <label className="section-label">Text del caixetí de línia</label>
                  <div className="ink-choice" aria-label="Color del text del caixetí"><button className={badgeInk === "white" ? "on" : ""} onClick={() => setBadgeInk("white")}>Blanc</button><button className={badgeInk === "black" ? "on" : ""} onClick={() => setBadgeInk("black")}>Negre</button></div>
                </div>
              </details>
              <Field label="Identificador de línia" value={lineCode} onChange={setLineCode} />
              <Field label="Nom oficial de la línia (route_long_name)" value={lineTitle} onChange={setLineTitle} />
              <div className="two"><Field label="Origen" value={origin} onChange={setOrigin} /><Field label="Destí" value={destination} onChange={setDestination} /></div>
              <Field label="Operador" value={operator} onChange={setOperator} />
              <div className="toggle-row"><span><b>Mode de servei</b><small>{night ? "Nocturn" : "Diürn"}</small></span><button type="button" className={`switch ${night ? "on" : ""}`} aria-label="Mode nocturn" aria-pressed={night} onClick={() => setNight(!night)}><i /></button></div>
              <div className="toggle-row"><span><b>Capçalera corporativa</b><small>{gradient ? "Degradat 3285 → 2299" : "Vermell corporatiu"}</small></span><button type="button" className={`switch ${gradient ? "on" : ""}`} aria-label="Capçalera corporativa amb degradat" aria-pressed={gradient} onClick={() => setGradient(!gradient)}><i /></button></div>
            </section>

            <section className="tool-block">
              <h3>Període</h3>
              <div className="period-choice"><button type="button" className={periodMode === "single" ? "on" : ""} aria-pressed={periodMode === "single"} onClick={() => setPeriodMode("single")}><b>Un període</b><small>Mostra un únic horari</small></button><button type="button" className={periodMode === "all" ? "on" : ""} aria-pressed={periodMode === "all"} disabled={!dataset || gtfsStatus === "reading"} onClick={loadAllPeriods}><b>Tots a la peça</b><small>Una secció per calendari</small></button></div>
              {dataset && periodMode === "single" && <label className="field"><span>Calendari del GTFS</span><select value={selectedService} disabled={gtfsStatus === "reading"} onChange={(event) => changeService(event.target.value)}>{serviceOptions.map((service) => <option value={service.id} key={service.id}>{service.label} · {service.count}</option>)}</select></label>}
              {periodMode === "single" && <Field label="Títol del període" value={period} onChange={setPeriod} />}
              {gtfsMessage && (gtfsStatus === "reading" || gtfsStatus === "error") && <p className={`import-message ${gtfsStatus}`} role={gtfsStatus === "error" ? "alert" : "status"}>{gtfsMessage}</p>}
            </section>

            <section className="tool-block">
              <h3>Dades del peu</h3>
              <Field label="Vigència del servei" value={validity} onChange={setValidity} />
              <Field label="Data de generació" value={generatedOn} onChange={setGeneratedOn} />
              <Field label="Web" value={infoUrl} onChange={setInfoUrl} />
              <Field label="Telèfon" value={contact} onChange={setContact} />
              <div className="toggle-row"><span><b>Servei accessible</b><small>Mostra informació PMR</small></span><button type="button" className={`switch ${accessible ? "on" : ""}`} aria-label="Servei accessible" aria-pressed={accessible} onClick={() => setAccessible(!accessible)}><i /></button></div>
            </section>
          </>}

          {activeTab === "layout" && <section className="tool-block">
            <h3>Format del document</h3>
            <div className="layout-grid">{(Object.keys(layoutNames) as Layout[]).map((item) => <button type="button" key={item} onClick={() => setLayout(item)} className={layout === item ? "selected" : ""} aria-pressed={layout === item}><span className={`layout-icon ${item}`} />{layoutNames[item]}</button>)}</div>
            <p className="section-label">Geometria del recorregut</p>
            <div className="segmented shape-choice" role="group" aria-label="Geometria del recorregut">{([['auto', 'Auto'], ['normal', 'Normal'], ['circular', 'Circular']] as const).map(([id, label]) => <button type="button" key={id} className={routeShape === id ? "on" : ""} aria-pressed={routeShape === id} onClick={() => setRouteShape(id)}>{label}</button>)}</div>
            <p className="section-label">Tractament de l’horari</p>
            <div className="toggle-row">
              <span><b id="schedule-frequency-label">Freqüència</b><small id="schedule-frequency-help">{useFrequency ? "Mostra els intervals entre expedicions" : "Mostra les hores de pas exactes"}</small></span>
              <button type="button" role="switch" className={`switch ${useFrequency ? "on" : ""}`} aria-labelledby="schedule-frequency-label" aria-describedby="schedule-frequency-help" aria-checked={useFrequency} onClick={() => setScheduleMode((mode) => mode === "frequency" ? "exact" : "frequency")}><i aria-hidden="true" /></button>
            </div>
          </section>}

          {activeTab === "brand" && <section className="emma-editor-brand">
            <h3>Logos del peu</h3>
            <p className="emma-editor-help">Puja un SVG, PNG, JPG o WebP de fins a 1 MB per a cada posició.</p>
            <div className="footer-logo-controls">{([['esquerre', leftLogo, leftLogoRef, setLeftLogo], ['dret', rightLogo, rightLogoRef, setRightLogo]] as const).map(([side, logo, input, setLogo]) => <div key={side}>
              <button type="button" aria-label={`${logo ? 'Canvia' : 'Puja'} el logo ${side}`} onClick={() => input.current?.click()}>{logo ? <img src={logo} alt={`Logo ${side}`} /> : <><span aria-hidden="true">＋</span><small>{side === 'esquerre' ? 'Esquerre' : 'Dret'}</small></>}</button>
              {logo && <button type="button" className="emma-remove-logo" onClick={() => { setLogo(""); setBrandFeedback(null); }} aria-label={`Retira el logo ${side}`}>Retira</button>}
            </div>)}</div>
            {account ? <div className="emma-brand-defaults">
              <button type="button" className="emma-ui-plain" disabled={brandSaving || brandLoading || (leftLogo === defaultLogos.left && rightLogo === defaultLogos.right)} onClick={saveBrandDefaults}>{brandSaving ? "Desant…" : "Desa els logos per defecte"}</button>
              <p className="emma-editor-help">S’aplicaran als horaris nous del teu compte. Els horaris ja desats mantindran els seus logos.</p>
            </div> : <p className="emma-editor-help">Inicia sessió per desar aquests logos com a marca per defecte del teu compte.</p>}
            {brandFeedback && <p className={brandFeedback.error ? "emma-inline-error" : "emma-inline-success"} role={brandFeedback.error ? "alert" : "status"}>{brandFeedback.text}</p>}
          </section>}

          {activeTab === "file" && <>
            {gtfsFileName ? <div className="emma-current-file"><strong>{gtfsFileName}</strong><p>Quan substitueixis el fitxer, es renovaran les dades de la línia i les parades. Es conservaran el format i els logos.</p></div>
              : <p className="emma-editor-help emma-upload-help">Emma detecta les línies, els sentits i els calendaris a partir del fitxer ZIP.</p>}
            <button type="button" className={`upload gtfs-upload ${gtfsStatus === "reading" ? "is-reading" : ""}`} onClick={() => fileRef.current?.click()} disabled={busyEditor}><span aria-hidden="true">{gtfsStatus === "reading" ? "…" : "↑"}</span><b>{gtfsStatus === "reading" ? "Analitzant el GTFS" : gtfsFileName ? "Substitueix el GTFS" : "Puja un fitxer GTFS.zip"}</b><small>{"client" in projectWorkspace ? "Prem «Desa» per guardar el GTFS i els canvis al teu compte" : "Prem «Desa» per guardar el projecte en aquest navegador"}</small></button>
            {demo && !gtfsFileName && <button className="download-template" disabled={busyEditor} onClick={async () => {
              const { sampleGtfs } = await import("./lib/emma-sample");
              await handleGtfs(sampleGtfs());
            }}>Carrega un GTFS de mostra</button>}
            {gtfsFileName && <button className="download-template" onClick={downloadGtfs}>Descarrega el GTFS original</button>}
            {gtfsMessage && <div className={`import-message ${gtfsStatus}`} role={gtfsStatus === "error" ? "alert" : "status"}><i />{gtfsMessage}</div>}
            {pendingUpload && <div className="feed-picker"><b>Feeds disponibles</b>{pendingUpload.feeds.map((feed, index) => <button type="button" key={`${index}:${feed.name}`} disabled={busyEditor} onClick={() => chooseDataset(feed, index, pendingUpload.file)}><span aria-hidden="true">▤</span><span><b>{feed.name.replace(/\.zip$/i, "")}</b><small>Obre i analitza aquest feed</small></span></button>)}</div>}
            <details className="legacy-import"><summary>Importació manual de suport</summary><button className="upload" onClick={() => legacyFileRef.current?.click()}><span>↑</span><b>Importa una plantilla Emma</b><small>CSV o Excel amb una fila per parada</small></button><button className="download-template" onClick={downloadEmmaTemplate}>Descarrega la plantilla CSV</button><input ref={legacyFileRef} type="file" accept=".csv,.xlsx,.xls" hidden onChange={(e) => { void handleFile(e.target.files?.[0]); e.currentTarget.value = ""; }} /></details>
          </>}

          {activeTab === "line" && <>
            {dataset && <>
              <h3>Aquest GTFS conté:</h3>
              <div className="gtfs-summary"><div><strong>{dataset.diagnostics.routes}</strong><span>línies bus</span></div><div><strong>{dataset.diagnostics.stops.toLocaleString("ca")}</strong><span>parades</span></div><div><strong>{dataset.diagnostics.trips.toLocaleString("ca")}</strong><span>viatges</span></div></div>
              <section className="gtfs-selection">
                <div className="route-search">
                  <div className="route-search-field">
                    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.8" cy="10.8" r="6.4" /><path d="m15.4 15.4 4.3 4.3" /></svg>
                    <input id="gtfs-route-search" type="search" list="gtfs-route-suggestions" value={routeQuery} placeholder={routeSearchPrompt} aria-describedby="gtfs-route-search-help" disabled={gtfsStatus === "reading"} autoComplete="off" enterKeyHint="search"
                      onChange={(event) => updateRouteSearch(event.currentTarget.value)} onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing && routeQuery.trim() && routeSearchOptions[0]) {
                          event.preventDefault();
                          changeRoute(routeSearchOptions[0].route.id);
                        }
                      }} />
                    <label className="route-search-label" htmlFor="gtfs-route-search">{routeSearchPrompt}</label>
                  </div>
                  <small id="gtfs-route-search-help">També pots cercar pel nom o la destinació.</small>
                  <datalist id="gtfs-route-suggestions">{routeSearchOptions.map(({ route, label }) => <option value={label} key={route.id} />)}</datalist>
                </div>
                <label><b>Totes les línies</b><select value={selectedRoute} disabled={gtfsStatus === "reading"} onChange={(event) => changeRoute(event.target.value)}>{dataset.routes.map((route) => <option value={route.id} key={route.id}>{routeSearchLabel(route)}</option>)}</select></label>
                <label><b>Sentit o variant</b><select value={selectedDirection} disabled={gtfsStatus === "reading"} onChange={(event) => changeDirection(event.target.value)}>{directionOptions.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}</select></label>
              </section>
              <section className="diagnosis"><header><span>03 · DIAGNOSI</span><b>Peça preparada</b></header><dl><div><dt>Recorregut</dt><dd>{detectedCircular ? "Circular" : "Normal"}</dd></div><div><dt>Expedicions</dt><dd>{importedTrips}</dd></div><div><dt>Horari</dt><dd>{useFrequency ? "Freqüències" : "Exacte"}</dd></div><div><dt>Sortida</dt><dd>{pages.length} {pages.length === 1 ? "pàgina" : "pàgines"}</dd></div></dl>{importWarnings.length > 0 && <ul>{importWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}</section>
            </>}
            {dataset && gtfsStatus === "error" && <p className="import-message error" role="alert">{gtfsMessage}</p>}
          </>}

          {activeTab === "stops" && <>
            <div className="toggle-row">
              <div><h3 id="emma-stop-design-title">Disseny per parada</h3><small id="emma-stop-design-help">Genera una versió per a cada parada, amb l’indicador “Ets aquí”.</small></div>
              <button type="button" role="switch" className={`switch ${generalView ? "" : "on"}`} aria-labelledby="emma-stop-design-title" aria-describedby="emma-stop-design-help" aria-checked={!generalView} onClick={() => setGeneralView((overview) => !overview)}><i aria-hidden="true" /></button>
            </div>
            <div className="stop-editor-head">
              {generalView ? <b>Parades del recorregut</b> : <label htmlFor="emma-preview-stop">Parada a previsualitzar</label>}
              <span>{stops.length} {stops.length === 1 ? "parada" : "parades"}</span>
            </div>
            {!generalView && <select id="emma-preview-stop" value={String(current)} onChange={(event) => setCurrent(Number(event.target.value))}>
              {stops.map((stop, index) => <option key={stop.sourceKey || `${stop.code}-${index}`} value={index}>{stop.name}{stop.code ? ` · ${stop.code}` : ""}</option>)}
            </select>}
            {stops.map((stop, i) => <div
              className={`stop-editor-group${draggedStop === i ? " is-dragging" : ""}${dragOverStop === i && draggedStop !== i ? " is-drag-over" : ""}`}
              key={stop.sourceKey || `${stop.code}-${i}`}
              data-stop-index={i}
            >
              <div className={`stop-editor${generalView ? " is-overview" : i === current ? " current" : ""}`}>
                <button
                  className="stop-drag-handle"
                  onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); dragTargetRef.current = i; setDraggedStop(i); setDragOverStop(i); }}
                  onPointerMove={trackStopDrag}
                  onPointerUp={(event) => { const target = dragTargetRef.current; if (target !== null) reorderStop(i, target); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); finishStopDrag(); }}
                  onPointerCancel={finishStopDrag}
                  aria-label={`Arrossega per reordenar ${stop.name}`}
                  title="Arrossega per reordenar"
                ><span aria-hidden="true">{Array.from({ length: 6 }, (_, dot) => <i key={dot} />)}</span></button>
                {!generalView && <button type="button" className="select-stop" onClick={() => setCurrent(i)} aria-pressed={i === current} aria-label={`Marca ${stop.name} com a parada actual`}>{i === current ? "●" : "○"}</button>}
                <input value={stop.code} onChange={(e) => updateStop(i, "code", e.target.value)} aria-label={`Codi de ${stop.name}`} />
                <input value={stop.name} onChange={(e) => updateStop(i, "name", e.target.value)} aria-label={`Nom de la parada ${i + 1}`} />
                <div className="stop-actions">
                  <button onClick={() => moveStop(i, -1)} disabled={i === 0} aria-label={`Mou ${stop.name} amunt`} title="Mou amunt">↑</button>
                  <button onClick={() => moveStop(i, 1)} disabled={i === stops.length - 1} aria-label={`Mou ${stop.name} avall`} title="Mou avall">↓</button>
                  <button className={editingTimes === i ? "active" : ""} onClick={() => { if (editingTimes === i) { setEditingTimes(null); setTimesDraft(""); } else { setEditingTimes(i); setTimesDraft(stop.times.join(", ")); } }} aria-label={`Edita els horaris de ${stop.name}`} title="Edita els horaris">◷</button>
                  <button className="remove-stop" onClick={() => requestRemoveStop(i)} disabled={stops.length <= 1} aria-label={`Elimina la parada ${stop.name}`} title="Elimina la parada">×</button>
                </div>
              </div>
              {editingTimes === i && <label className="stop-times-editor"><span>Hores de pas, separades per comes</span><textarea value={timesDraft} onChange={(event) => { setTimesDraft(event.target.value); updateStopTimes(i, event.target.value); }} placeholder="06:20, 06:50, 07:20" /></label>}
            </div>)}
            <button className="add-stop" onClick={addStopAfterCurrent}>{generalView ? "＋ Afegeix una parada" : "＋ Afegeix parada després de l’actual"}</button>
          </>}
        </EditorSidebar>

        <section className="canvas-area">
          <div className="canvas-toolbar">
            <div className="zoom-controls">
              <button onClick={() => setZoom((value) => Math.max(40, value - 10))} disabled={zoom <= 40} aria-label="Redueix el zoom" title="Redueix el zoom">−</button>
              <span aria-live="polite">{zoom}%</span>
              <button onClick={() => setZoom((value) => Math.min(148, value + 10))} disabled={zoom >= 148} aria-label="Augmenta el zoom" title="Augmenta el zoom">＋</button>
            </div>
            <span className="canvas-format">{layoutNames[layout]} · {effectiveCircular ? "Circular" : "Normal"} · {useFrequency ? "Freqüències" : "Exacte"}</span>
          </div>
          <div ref={paperStackRef} className={`paper-stack layout-${effectiveLayout}${stops.length ? "" : " empty-project-canvas"}`} style={{ "--preview-zoom": zoom / 100, "--preview-width": `${8 * zoom}px`, "--preview-height": `${11.312 * zoom}px` } as React.CSSProperties}>
            {!stops.length ? <div className="paper-wrap empty-paper-wrap"><article className="timetable empty-timetable">
              <div className="empty-sheet-upload">
                <span className="empty-sheet-icon" aria-hidden="true">↑</span>
                <small>PROJECTE NOU</small>
                <h2>Comença amb un fitxer GTFS</h2>
                <p>Puja el <b>GTFS.zip</b> de l’operador. Emma llegirà les línies, les parades i els horaris perquè puguis preparar el pòster.</p>
                <button type="button" className="emma-ui-primary" onClick={() => fileRef.current?.click()} disabled={busyEditor}>Puja un GTFS.zip</button>
                <em>El fitxer es processa localment al navegador</em>
              </div>
            </article></div> : renderedVersions.map(({ page, stop, stopIndex, overview, periodLabel, periodNotes }, versionIndex) => <TimetablePage
              key={`${versionIndex}-${stopIndex}-${page.stopOffset}-${page.tripOffset}`}
              page={page}
              layout={effectiveLayout}
              circular={effectiveCircular}
              frequency={useFrequency}
              currentStop={stop}
              overview={overview}
              lineCode={lineCode}
              lineTitle={lineTitle}
              lineColor={lineColor}
              badgeInk={badgeInk}
              origin={origin}
              destination={destination}
              operator={operator}
              validity={validity}
              generatedOn={generatedOn}
              period={periodLabel}
              night={night}
              gradient={gradient}
              notes={periodNotes}
              infoUrl={infoUrl}
              contact={contact}
              accessible={accessible}
              leftLogo={leftLogo}
              rightLogo={rightLogo}
              onLeftLogoClick={() => { setActiveTab("brand"); leftLogoRef.current?.click(); }}
              onRightLogoClick={() => { setActiveTab("brand"); rightLogoRef.current?.click(); }}
            />)}
          </div>
        </section>
      </section>
      {accountRemoval}
      {projectConfirmation}
      {saveProjectPopup}
      {pendingRemoval && <div className="modal-backdrop editor-confirm-backdrop" role="presentation" onMouseDown={() => setPendingRemoval(null)}>
        <section className="new-project-dialog remove-stop-dialog" role="dialog" aria-modal="true" aria-labelledby="remove-stop-title" onMouseDown={(event) => event.stopPropagation()}>
          <div className="dialog-icon" aria-hidden="true">!</div>
          <small>ACCIÓ DELICADA</small>
          <h2 id="remove-stop-title">Eliminar aquesta parada?</h2>
          <p>Eliminaràs <b>{pendingRemoval.stop.name}</b> del recorregut i també totes les seves hores de pas.</p>
          <div className="dialog-actions">
            <button className="quiet" autoFocus onClick={() => setPendingRemoval(null)}>Cancel·la</button>
            <button className="danger" onClick={() => removeStop(pendingRemoval.index)}>Elimina la parada</button>
          </div>
        </section>
      </div>}
      {downloadOpen && <EmmaPanel title="Descarrega l’horari" busy={Boolean(exportProgress)} onClose={closeDownload}>
        <div className="emma-download-dialog">
          <p>Tria un format per descarregar {versionCount === 1 ? "l’horari" : `les ${versionCount} versions de l’horari`}.</p>
          <button type="button" autoFocus disabled={Boolean(exportProgress)} onClick={() => void exportDocument("pdf")}>
            <EmmaIcon name="file" /><span><b>PDF</b><small>A4 sense marques de tall, per compartir o imprimir.</small></span><EmmaIcon name="download" />
          </button>
          <button type="button" disabled={Boolean(exportProgress)} onClick={() => void exportDocument("print-pdf")}>
            <EmmaIcon name="file" /><span><b>PDF preparat per a impremta</b><small>A4 amb marques de tall i 3 mm de sagnat per costat.</small></span><EmmaIcon name="download" />
          </button>
          <button type="button" disabled={Boolean(exportProgress)} onClick={() => void exportDocument("svg")}>
            <EmmaIcon name="file" /><span><b>SVG</b><small>{pagesToExport.length > 1 ? "Un SVG vectorial per pàgina, agrupats en un ZIP." : "Horari en format vectorial."}</small></span><EmmaIcon name="download" />
          </button>
          {exportProgress && <p className="emma-download-status" role="status">{exportProgress}</p>}
          {exportError && <p className="emma-inline-error" role="alert">{exportError}</p>}
        </div>
      </EmmaPanel>}
      {lastRemoved && <div className="undo-toast" role="status"><span><b>Parada eliminada</b>{lastRemoved.stop.name}</span><button onClick={undoRemoveStop}>Desfés</button><button className="dismiss" onClick={() => setLastRemoved(null)} aria-label="Tanca">×</button></div>}
    </main>
  );
}

function EmmaSupportNavigation({ account, member, onExit }: { account: EmmaAccount; member: AdminMember; onExit: () => void }) {
  const [screen, setScreen] = useState<Exclude<EmmaScreen, "editor" | "admin">>("library");
  const shell = useRef<HTMLElement>(null);
  useEffect(() => { shell.current?.scrollTo({ top: 0 }); }, [screen]);

  return <main className="emma-personal-shell emma-support-shell" ref={shell}>
    <SiteHeader account={account} screen={screen} busy={false} onProjects={() => setScreen("library")}
      onEditor={() => setScreen("library")} editorLabel="Emma — Ves als horaris en mode de suport"
      onProfile={() => setScreen("profile")} onSupport={() => setScreen("support")} onAbout={() => setScreen("about")} onPrivacy={() => setScreen("privacy")} />
    <div hidden={screen !== "library"}>
      <EmmaSupportWorkspace account={account} member={member} renderProject={(snapshot) => <AdminTimetable snapshot={snapshot} />} />
    </div>
    {screen === "profile" && <EmmaSupportedProfile member={member} />}
    {screen === "support" && <EmmaSupport viewerEmail={member.email || ""} />}
    {screen === "about" && <EmmaAbout />}
    {screen === "privacy" && <EmmaPrivacyContent />}
    <EmmaSupportIndicator member={member} onExit={onExit} />
  </main>;
}

function AdminTimetable({ snapshot }: { snapshot: unknown }) {
  const [pageIndex, setPageIndex] = useState(0);
  const data = snapshot && typeof snapshot === "object" ? snapshot as Record<string, unknown> : {};
  const string = (value: unknown) => typeof value === "string" ? value.slice(0, 1000) : "";
  const strings = (value: unknown) => Array.isArray(value) ? value.slice(0, 1000).map(string) : [];
  const readStops = (value: unknown): Stop[] => Array.isArray(value)
    ? value.slice(0, 700).flatMap((stop) => stop && typeof stop === "object" && typeof stop.name === "string"
      ? [{ code: string(stop.code), name: string(stop.name), times: strings(stop.times), sourceKey: string(stop.sourceKey), sourceStopId: string(stop.sourceStopId) }]
      : [])
    : [];
  if (data.version !== 1 || !Array.isArray(data.stops)) return <p>Aquest projecte no té una previsualització disponible.</p>;
  const stops = readStops(data.stops);
  const layout: Layout = data.layout === "table" ? "table" : "map-table";
  const circular = data.routeShape === "circular" || (data.routeShape === "auto" && data.detectedCircular === true);
  const frequency = restoreScheduleMode(data.scheduleMode) === "frequency";
  const base = { label: string(data.period), stops, notes: strings(data.importNotes), tripStarts: strings(data.importTripStarts) };
  const variants = data.periodMode === "all" && Array.isArray(data.allPeriodImports) && data.allPeriodImports.length
    ? data.allPeriodImports.slice(0, 30).flatMap((item) => item && typeof item === "object"
      ? [{ label: string(item.period), stops: readStops(item.stops), notes: strings(item.notes), tripStarts: strings(item.tripStarts) }]
      : []) : [base];
  const selectedStop = typeof data.current === "number" ? stops[data.current] : undefined;
  const overview = restoreGeneralView(data.generalView);
  const displayed = overview ? [variants.find((variant) => variant.label === base.label) || variants[0] || base] : variants;
  const pages = displayed.flatMap((variant) => {
    if (!variant.stops.length) return [];
    const occurrence = variant.stops.findIndex((stop) => sameStopOccurrence(stop, selectedStop));
    const stopIndex = occurrence >= 0 ? occurrence : variant.stops.findIndex((stop) => samePhysicalStop(stop, selectedStop));
    return (overview ? [singlePageOverview(variant.stops, layout, frequency, variant.tripStarts)]
      : paginate(variant.stops, stopIndex, layout, frequency, variant.tripStarts))
      .map((page) => ({ page, period: variant.label, notes: variant.notes, overview: overview || stopIndex < 0 }));
  });
  if (!pages.length) return <p>Aquest projecte encara no conté cap horari.</p>;
  const selected = pages[Math.min(pageIndex, pages.length - 1)];
  const logo = (value: unknown) => typeof value === "string" && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(value) ? value : "";
  const lineColor = typeof data.lineColor === "string" && /^#[0-9a-f]{6}$/i.test(data.lineColor) ? data.lineColor : "#93D500";
  return <section className="emma-admin-preview" aria-label="Horari desat en mode de consulta">
    {pages.length > 1 && <div className="emma-form-actions">
      <button type="button" className="emma-ui-plain" disabled={pageIndex === 0} onClick={() => setPageIndex(pageIndex - 1)}>Anterior</button>
      <span>Pàgina {pageIndex + 1} de {pages.length}</span>
      <button type="button" className="emma-ui-plain" disabled={pageIndex >= pages.length - 1} onClick={() => setPageIndex(pageIndex + 1)}>Següent</button>
    </div>}
    <div className={`paper-stack layout-${layout}`} style={{ "--preview-zoom": .72, "--preview-width": "576px", "--preview-height": "815px" } as React.CSSProperties}>
      <TimetablePage page={selected.page} layout={layout} circular={circular} frequency={frequency}
        currentStop={selected.page.selectedStop} overview={selected.overview} period={selected.period} notes={selected.notes}
        lineCode={string(data.lineCode)} lineTitle={string(data.lineTitle)} lineColor={lineColor} badgeInk={data.badgeInk === "black" ? "black" : "white"}
        origin={string(data.origin)} destination={string(data.destination)} operator={string(data.operator)} validity={string(data.validity)}
        generatedOn={string(data.generatedOn)} night={data.night === true} gradient={data.gradient !== false}
        infoUrl={string(data.infoUrl)} contact={string(data.contact)} accessible={data.accessible === true}
        leftLogo={logo(data.leftLogo)} rightLogo={logo(data.rightLogo)} />
    </div>
  </section>;
}

function TimetablePage({ page, layout, circular, frequency, currentStop, overview, lineCode, lineTitle, lineColor, badgeInk, origin, destination, operator, validity, generatedOn, period, night, gradient, notes, infoUrl, contact, accessible, leftLogo, rightLogo, onLeftLogoClick, onRightLogoClick }: {
  page: PagePlan;
  layout: Layout;
  circular: boolean;
  frequency: boolean;
  currentStop?: Stop;
  overview: boolean;
  lineCode: string;
  lineTitle: string;
  lineColor: string;
  badgeInk: BadgeInk;
  origin: string;
  destination: string;
  operator: string;
  validity: string;
  generatedOn: string;
  period: string;
  night: boolean;
  gradient: boolean;
  notes: string[];
  infoUrl: string;
  contact: string;
  accessible: boolean;
  leftLogo: string;
  rightLogo: string;
  onLeftLogoClick?: () => void;
  onRightLogoClick?: () => void;
}) {
  const trips = useMemo(() => {
    const max = Math.max(...page.stops.map((stop) => stop.times.length), 0);
    return Array.from({ length: max }, (_, trip) => page.stops.map((stop) => stop.times[trip] || "—"));
  }, [page.stops]);
  const currentTimes = currentStop?.times || page.stops[0]?.times || [];
  const overviewDensity = overview ? overviewDensityClass(page.stops, trips.length) : "";
  return <div className={`paper-wrap layout-${layout}`}>
    <article className={`timetable ${night ? "night" : ""} ${gradient ? "gradient" : "red"}${overview ? ` overview-version${overviewDensity}` : ""}`} style={{ "--line": lineColor, "--line-ink": contrastText(lineColor), "--pastel": mixWithWhite(lineColor, .76), "--active-row": mixWithWhite(lineColor, .86) } as React.CSSProperties}>
      <header className="sheet-header">
        <div className="route-title"><div className="line-badge" style={{ background: lineColor, color: badgeInk === "white" ? "#ffffff" : "#111111" }}><span>{lineCode}</span></div><div><span className="operator-line"><small>OPERAT PER</small><b>{operator.toUpperCase()}</b></span><h1>{lineTitle || [origin, destination].filter(Boolean).join(" — ")}</h1><p>{[validity, generatedOn].filter(Boolean).join(" · ")}</p></div></div>
        {!overview && <div className="stop-code"><small>CODI DE PARADA</small><b>{currentStop?.code || "—"}</b></div>}
      </header>
      {page.total > 1 && <div className="continuation"><span><strong>{page.page === 1 ? "INICI" : "CONTINUACIÓ"}</strong>{page.section}</span><b>Pàgina {page.page} / {page.total}</b></div>}
      <div className="sheet-body">
        {layout !== "table" && <RouteDiagram stops={page.stops} currentStop={page.selectedStop} circle={circular} color={lineColor} />}
        <div className="schedule-area">
          {!overview && currentStop && <div className="you-are"><i className="stop-marker-icon" aria-hidden="true" /><b>{currentStop.name}</b><HereTag /></div>}
          <div className="schedule-title"><div><small>{frequency ? "FREQÜÈNCIES ORIENTATIVES" : "HORARIS DE PAS APROXIMATS"}</small><h2>{period}</h2></div><span className="service-pill"><span aria-hidden="true">{night ? "☾" : "☀"}</span><b>{night ? "Servei nocturn" : "Servei diürn"}</b></span></div>
          {frequency ? <FrequencyTable times={currentTimes} /> : <ScheduleTable stops={page.stops} trips={trips} tripStarts={page.tripStarts} currentStop={page.selectedStop} showHereLabel={!overview} />}
          <div className="notes"><b>Informació important</b><p>{notes[0] || "Els horaris estan subjectes a les incidències i contratemps de la via pública. Consulta les alteracions del servei abans de viatjar."}</p></div>
        </div>
      </div>
      <footer className="sheet-footer"><button type="button" className={`logo-slot ${leftLogo ? "has-logo" : "empty"}`} onClick={onLeftLogoClick} disabled={!onLeftLogoClick} aria-label={onLeftLogoClick ? "Puja o canvia el logo esquerre" : "Logo esquerre"}>{leftLogo ? <img src={leftLogo} alt="Logo esquerre" /> : onLeftLogoClick && <span>＋ AFEGEIX LOGO</span>}</button><p><b>{infoUrl}</b><br/>Informació: {contact}{accessible ? " · ♿ Servei accessible" : ""}</p><button type="button" className={`logo-slot right ${rightLogo ? "has-logo" : "empty"}`} onClick={onRightLogoClick} disabled={!onRightLogoClick} aria-label={onRightLogoClick ? "Puja o canvia el logo dret" : "Logo dret"}>{rightLogo ? <img src={rightLogo} alt="Logo dret" /> : onRightLogoClick && <span>＋ AFEGEIX LOGO</span>}</button></footer>
    </article>
  </div>;
}

function SiteHeader({ account, onEditor, editorLabel = "Emma — Ves al creador d’horaris", onNewProject, onProjects, onSignOut, busy, onProfile, onSupport, onAbout, onPrivacy, onDelete, onAdmin, screen }: {
  account: EmmaAccount | null; onProjects?: () => void; onSignOut?: () => void; onDelete?: () => void; busy: boolean;
  onEditor: () => void; editorLabel?: string; onNewProject?: () => void;
  onProfile?: () => void; onSupport?: () => void; onAbout?: () => void; onPrivacy?: () => void; onAdmin?: () => void; screen: EmmaScreen;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const demo = account && "demo" in account ? account : null;
  const menuLabel = account ? "Menú de perfil" : "Menú de convidat";

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      toggleRef.current?.focus();
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);
  const act = (action: () => void) => {
    setOpen(false);
    toggleRef.current?.focus();
    action();
  };

  return <header className="site-header" inert={busy}>
    <button className="site-logo" type="button" aria-label={editorLabel} title={editorLabel} aria-current={screen === "editor" ? "page" : undefined}
      disabled={busy} onClick={onEditor}><i className="emma-pulse" aria-hidden="true" /><strong>Emma</strong><span>Creador d’horaris</span></button>
    <div className="emma-site-actions">
      {onNewProject && <button className={`emma-site-new ${screen === "library" || screen === "editor" ? "emma-ui-plain" : "emma-ui-primary"}`}
        type="button" disabled={busy} onClick={onNewProject}><EmmaIcon name="plus" /> Nou projecte</button>}
      <div className="emma-user-menu" ref={menuRef} onBlur={(event) => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
      <button className={`emma-user-toggle${account ? "" : " emma-user-guest"}`} ref={toggleRef} type="button" aria-label={menuLabel} title={menuLabel}
        aria-expanded={open && !busy} aria-controls="emma-profile-menu" disabled={busy} onClick={() => setOpen(!open)}>
        {account ? <span className="emma-user-initial" aria-hidden="true">{avatarInitial(account)}</span> : <EmmaIcon name="ghost" />}
      </button>
      <nav className="emma-user-popover" id="emma-profile-menu" aria-label={menuLabel} hidden={!open || busy}>
        {demo ? <span className="emma-user-demo">Demo local</span> : !account && <span className="emma-user-demo">Mode convidat</span>}
        {(!account || onProfile) && <button type="button" disabled={!account} onClick={account && onProfile ? () => act(onProfile) : undefined}
          aria-current={account && screen === "profile" ? "page" : undefined}><EmmaIcon name="user" /> El meu compte</button>}
        {(!account || onProjects) && <button type="button" disabled={!account} onClick={account && onProjects ? () => act(onProjects) : undefined}
          aria-current={account && screen === "library" ? "page" : undefined}><EmmaIcon name="folder" /> Els meus projectes</button>}
        {onSupport && <button type="button" onClick={() => act(onSupport)} aria-current={screen === "support" ? "page" : undefined}><EmmaIcon name="help" /> Atenció i ajuda</button>}
        {onAbout && <button type="button" onClick={() => act(onAbout)} aria-current={screen === "about" ? "page" : undefined}><EmmaIcon name="about" /> El projecte</button>}
        {onPrivacy && <button type="button" onClick={() => act(onPrivacy)} aria-current={screen === "privacy" ? "page" : undefined}><EmmaIcon name="about" /> Privacitat i condicions d’ús</button>}
        {account && onAdmin && <button type="button" onClick={() => act(onAdmin)} aria-current={screen === "admin" ? "page" : undefined}><EmmaIcon name="grid" /> {demo ? "Administració (demo)" : "Administració"}</button>}
        {account ? <>
          {(onSignOut || onDelete) && <div className="emma-user-divider" />}
          {onSignOut && <button type="button" onClick={() => act(onSignOut)}><EmmaIcon name="logout" /> Tanca la sessió</button>}
          {onDelete && <button type="button" className="emma-user-danger" onClick={() => act(onDelete)}><EmmaIcon name="trash" /> Elimina el compte</button>}
        </> : cloudEnabled && <>
          <div className="emma-user-divider" />
          <a href="/"><EmmaIcon name="user" /> Inicia sessió</a>
        </>}
      </nav>
      </div>
    </div>
  </header>;
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (s: string) => void }) {
  return <label className="field"><span>{label}</span><input value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}

function RouteDiagram({ stops, currentStop, circle, color }: { stops: Stop[]; currentStop?: Stop; circle: boolean; color: string }) {
  if (circle) return <CircularRouteDiagram stops={stops} currentStop={currentStop} color={color} />;
  const stopHeight = Math.max(18, Math.min(66, 570 / Math.max(stops.length, 1)));
  const density = stops.length > 24 ? "ultra-dense" : stops.length > 12 ? "dense" : "";
  return <section className={`route-diagram ${density}`}><div className="diagram-heading"><small>RECORREGUT</small><b>{stops.length} parades</b></div><div className="route-line" style={{ "--route": color, "--stop-height": `${stopHeight}px` } as React.CSSProperties}>{stops.map((s, i) => { const isHere = samePhysicalStop(s, currentStop); const isTerminal = i === 0 || i === stops.length - 1; return <div className={`route-stop ${isHere ? "here" : ""} ${isTerminal ? "is-terminal" : ""}`} key={s.sourceKey || i}><i /><div><b>{s.name}</b>{isHere && <HereTag />}</div></div>; })}</div></section>;
}

function CircularRouteDiagram({ stops, currentStop, color }: { stops: Stop[]; currentStop?: Stop; color: string }) {
  const midpoint = Math.ceil(stops.length / 2);
  const left = stops.slice(0, midpoint).map((stop, index) => ({ stop, index }));
  const right = stops.slice(midpoint).map((stop, index) => ({ stop, index: midpoint + index })).reverse();
  const rows = Math.max(left.length, right.length);
  const rowHeight = Math.max(22, Math.min(48, 520 / Math.max(rows, 1)));
  return <section className={`route-diagram circular-diagram ${stops.length > 24 ? "ultra-dense" : stops.length > 14 ? "dense" : ""}`} style={{ "--route": color, "--loop-row": `${rowHeight}px` } as React.CSSProperties}>
    <div className="diagram-heading"><small>RECORREGUT CIRCULAR</small><b>{stops.length} parades · sentit indicat</b></div>
    <div className="circular-route">
      <div className="circular-branch left-branch">{left.map(({ stop, index }) => { const isHere = samePhysicalStop(stop, currentStop); return <div className={`circular-stop ${isHere ? "here" : ""}`} key={stop.sourceKey || index}><div><b>{stop.name}</b></div><i /></div>; })}</div>
      <div className="loop-track"><span className="arrow down" aria-hidden="true">↓</span><span className="arrow up" aria-hidden="true">↑</span></div>
      <div className="circular-branch right-branch">{right.map(({ stop, index }) => { const isHere = samePhysicalStop(stop, currentStop); return <div className={`circular-stop ${isHere ? "here" : ""}`} key={stop.sourceKey || index}><i /><div><b>{stop.name}</b></div></div>; })}</div>
    </div>
  </section>;
}

function FrequencyTable({ times, compact = false }: { times: string[]; compact?: boolean }) {
  const bands = frequencyBands(times);
  return <div className={`frequency-table ${compact ? "compact" : ""}`}>
    {bands.length ? bands.map((band) => <div className="frequency-row" key={band.label}><span><small>{band.label}</small><b>{band.range}</b></span><strong>{band.headway}</strong><em>{band.count} sortides</em></div>) : <div className="frequency-empty">No hi ha prou expedicions per calcular una freqüència.</div>}
    <p>Consulta les hores exactes al web o al codi QR de l’operador.</p>
  </div>;
}

function ScheduleTable({ stops, trips, tripStarts, currentStop, showHereLabel }: { stops: Stop[]; trips: string[][]; tripStarts: string[]; currentStop?: Stop; showHereLabel: boolean }) {
  const density = trips.length > 16 ? "hours-ultra" : trips.length > 10 ? "hours-dense" : "";
  return <div className={`table-scroll ${density}`}>
    <table className="transposed-table">
      <thead><tr>
        <th className="stop-column" scope="col"><small>RECORREGUT</small><span>Parada</span></th>
        {tripStarts.map((start, index) => <th key={index} scope="col"><span>{start}</span></th>)}
      </tr></thead>
      <tbody>{stops.map((stop, stopIndex) => {
        const isHere = samePhysicalStop(stop, currentStop);
        return <tr className={isHere ? "active-row" : ""} key={stop.sourceKey || stopIndex}>
          <th scope="row" className="stop-name">{showHereLabel && isHere && <HereTag compact />}<span>{stop.name}</span></th>
          {trips.map((trip, tripIndex) => <td key={tripIndex}><span>{trip[stopIndex] || "—"}</span></td>)}
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function HereTag({ compact = false, direction = "left", className = "", style }: { compact?: boolean; direction?: "left" | "right"; className?: string; style?: React.CSSProperties }) {
  return <span className={`here-tag points-${direction}${compact ? " is-compact" : ""}${className ? ` ${className}` : ""}`} style={style}>
    <svg viewBox="0 0 74.8 18.4" preserveAspectRatio="none" aria-hidden="true"><path d="M72.5,18.4H9.4c-.8,0-1.6-.4-2.2-1L1.5,11.3c-1.1-1.1-1.1-2.9,0-4.1L7.2,1c.6-.6,1.4-1,2.2-1h63.1c1.7,0,3,1.3,3,3v12.4c0,1.7-1.3,3-3,3Z" /></svg>
    <span>ETS AQUÍ</span>
  </span>;
}
