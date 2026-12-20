// Translate the laid-out poster to native SVG shapes and text. Keep this
// limited to the timetable's styling so the file needs no website or HTML.
type Box = { x: number; y: number; width: number; height: number };

const xml = (value: string) => value.replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!
).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "");
const n = (value: number) => +(value.toFixed(3));
const numeric = (value: string) => parseFloat(value) || 0;
const visibleInk = (value: string) => Boolean(value && value !== "transparent" && value !== "rgba(0, 0, 0, 0)");
const attributes = ({ x, y, width, height }: Box) => `x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}"`;
const rectangle = (box: Box, fill: string, radius = 0, stroke = "") =>
  `<rect ${attributes(box)} rx="${n(Math.max(0, radius))}" fill="${xml(fill)}"${stroke}/>`;
const inset = (box: Box, pixels: number): Box => ({
  x: box.x + pixels, y: box.y + pixels, width: Math.max(0, box.width - 2 * pixels), height: Math.max(0, box.height - 2 * pixels),
});

export function renderTimetableSvg(root: HTMLElement) {
  const origin = root.getBoundingClientRect();
  const boxOf = ({ left, top, width, height }: DOMRect): Box => ({ x: left - origin.left, y: top - origin.top, width, height });
  const bounds = boxOf(origin);
  if (!bounds.width || !bounds.height) throw new Error("No s’ha pogut preparar el full SVG.");
  const definitions: string[] = [];
  const context = document.createElement("canvas").getContext("2d");
  const range = document.createRange();
  const fontMetrics = new Map<string, { ascent: number; descent: number }>();

  function drawText(node: Text, style: CSSStyleDeclaration) {
    if (!node.data.trim() || !visibleInk(style.color)) return "";
    const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    let metrics = fontMetrics.get(font);
    if (!metrics) {
      if (context) context.font = font;
      const sample = context?.measureText("Hg");
      metrics = { ascent: sample?.fontBoundingBoxAscent ?? numeric(style.fontSize) * .8, descent: sample?.fontBoundingBoxDescent ?? numeric(style.fontSize) * .2 };
      fontMetrics.set(font, metrics);
    }
    const { ascent, descent } = metrics;
    const drawRun = (content: string, rect: DOMRect) => {
      if (!content.trim() || !rect.width) return "";
      const baseline = rect.top - origin.top + (rect.height - ascent - descent) / 2 + ascent;
      const text = style.textTransform === "uppercase" ? content.toLocaleUpperCase("ca") : content;
      return `<text x="${n(rect.left - origin.left)}" y="${n(baseline)}" xml:space="preserve" fill="${xml(style.color)}" font-family="${xml(style.fontFamily)}" font-size="${numeric(style.fontSize)}" font-weight="${xml(style.fontWeight)}" font-style="${xml(style.fontStyle)}" letter-spacing="${numeric(style.letterSpacing)}" textLength="${n(rect.width)}" lengthAdjust="spacingAndGlyphs">${xml(text)}</text>`;
    };
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()];
    if (lines.length <= 1) return lines.length ? drawRun(node.data, lines[0]) : "";
    // Keep wrapping chosen by the browser; group wrapped characters by line.
    const runs: { start: number; end: number; top: number }[] = [];
    for (let offset = 0; offset < node.length;) {
      const end = offset + (node.data.codePointAt(offset)! > 0xffff ? 2 : 1);
      range.setStart(node, offset);
      range.setEnd(node, end);
      const rect = range.getBoundingClientRect();
      const previous = runs.at(-1);
      if (rect.width && previous?.top === rect.top) previous.end = end;
      else if (rect.width) runs.push({ start: offset, end, top: rect.top });
      offset = end;
    }
    return runs.map(({ start, end }) => {
      range.setStart(node, start);
      range.setEnd(node, end);
      return drawRun(node.data.slice(start, end), range.getBoundingClientRect());
    }).join("");
  }

  function paint(node: Element): string {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || node.matches(".logo-slot.empty")) return "";
    const box = boxOf(node.getBoundingClientRect());
    const { x, y, width, height } = box;
    if (node instanceof SVGSVGElement) {
      // HereTag is native SVG in the editor; preserve its measured transforms.
      return [...node.querySelectorAll("path")].map((path) => {
        const m = path.getScreenCTM();
        return m ? `<path d="${xml(path.getAttribute("d") || "")}" fill="${xml(getComputedStyle(path).fill)}" transform="matrix(${[m.a, m.b, m.c, m.d, m.e - origin.left, m.f - origin.top].map(n).join(" ")})"/>` : "";
      }).join("");
    }
    if (node instanceof HTMLImageElement) {
      // Footer logos must be self-contained. SVG images are embedded as images.
      const src = node.getAttribute("src") || "";
      return /^data:image\/(?:svg\+xml|png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(src)
        ? `<image ${attributes(box)} xlink:href="${src}" preserveAspectRatio="xMidYMid meet"/>` : "";
    }

    const radius = Math.min(style.borderTopLeftRadius.includes("%") ? width * numeric(style.borderTopLeftRadius) / 100 : numeric(style.borderTopLeftRadius), width / 2, height / 2);
    let surface = "";
    let border = "";
    if (width > 0 && height > 0) {
      if (node.matches(".sheet-header") && style.backgroundImage.startsWith("linear-gradient(")) {
        const centerX = x + width / 2, centerY = y + height / 2, offset = (width + height) / 4;
        definitions.push(`<linearGradient id="header-gradient" gradientUnits="userSpaceOnUse" x1="${n(centerX - offset)}" y1="${n(centerY + offset)}" x2="${n(centerX + offset)}" y2="${n(centerY - offset)}"><stop stop-color="#008c81"/><stop offset="1" stop-color="#b7dc28"/></linearGradient>`);
        surface = rectangle(box, "url(#header-gradient)");
      } else if (visibleInk(style.backgroundColor)) {
        surface = rectangle(box, style.backgroundColor, radius);
      }

      const widths = [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].map(numeric);
      const colors = [style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor];
      if (widths[0] && widths.every((value) => value === widths[0]) && colors.every((color) => color === colors[0]) && visibleInk(colors[0])) {
        border = rectangle(inset(box, widths[0] / 2), "none", radius - widths[0] / 2, ` stroke="${xml(colors[0])}" stroke-width="${widths[0]}"`);
      } else {
        const [top, right, bottom, left] = widths;
        const sides = [{ x, y, width, height: top }, { x: x + width - right, y, width: right, height },
          { x, y: y + height - bottom, width, height: bottom }, { x, y, width: left, height }];
        border = sides.map((side, index) => widths[index] && visibleInk(colors[index]) ? rectangle(side, colors[index]) : "").join("");
      }
    }
    if (node.matches(".route-stop.here > i, .circular-stop.here > i")) surface = rectangle(inset(box, -3), "#e30613", radius + 3) + surface;
    if (node.matches(".route-stop")) {
      const rule = getComputedStyle(node, "::before");
      if (rule.display !== "none" && visibleInk(rule.backgroundColor)) {
        const top = numeric(rule.top), lineWidth = numeric(rule.width);
        const left = rule.left === "auto" ? width - numeric(rule.right) - lineWidth : numeric(rule.left);
        surface += rectangle({ x: x + left, y: y + top, width: lineWidth, height: height - top - numeric(rule.bottom) }, rule.backgroundColor);
      }
    }
    if (node.matches(".loop-track .arrow")) {
      const color = getComputedStyle(node, "::before").borderRightColor;
      const centerX = n(x + width / 2), centerY = n(y + height / 2);
      const direction = node.classList.contains("down") ? 1 : -1;
      return `<path d="M${centerX - 4} ${centerY - direction * 2}l4 ${direction * 4} 4 ${-direction * 4}" fill="none" stroke="${xml(color)}" stroke-width="3"/>`;
    }
    if (node.matches(".stop-marker-icon")) {
      return `<svg ${attributes(box)} viewBox="0 0 16 16"><path fill="#071a33" d="M11.73 2.29H5.71a.49.49 0 0 0-.49.49v9.94h-.95a.49.49 0 1 0 0 .99h2.92a.49.49 0 1 0 0-.99H6.2V3.27h5.04v4.3H7.29a.49.49 0 1 0 0 .98h4.44a.49.49 0 0 0 .49-.49V2.78a.49.49 0 0 0-.49-.49Z"/></svg>`;
    }

    let children = [...node.childNodes].map((child) =>
      child instanceof Element ? paint(child) : child instanceof Text ? drawText(child, style) : "",
    ).join("");
    if (children && width > 0 && height > 0 && /^(auto|hidden|clip|scroll)$/.test(style.overflowX)) {
      const id = `clip-${definitions.length}`;
      definitions.push(`<clipPath id="${id}">${rectangle(box, "#fff", radius)}</clipPath>`);
      children = `<g clip-path="url(#${id})">${children}</g>`;
    }
    return node.matches(".loop-track") ? surface + border + children : surface + children + border;
  }

  const drawing = paint(root);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" role="img" width="210mm" height="297mm" viewBox="0 0 ${n(bounds.width)} ${n(bounds.height)}"><title>${xml(root.querySelector("h1")?.textContent || "Horari")}</title><defs>${definitions.join("")}</defs>${drawing}</svg>`;
}
