export type FooterLogos = { left: string; right: string };
export const emptyFooterLogos: FooterLogos = { left: "", right: "" };
export const maxLogoBytes = 1024 * 1024;
export const logoMimeTypes = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];

const logoDataUrl = /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/;

export function validFooterLogo(value: unknown): value is string {
  return typeof value === "string" && (value === "" ||
    (value.length <= 4 * Math.ceil(maxLogoBytes / 3) + 32 && logoDataUrl.test(value)));
}

export function checkedFooterLogos(value: unknown): FooterLogos {
  const logos = value as Partial<FooterLogos> | null;
  if (!logos || !validFooterLogo(logos.left) || !validFooterLogo(logos.right)) throw new Error("Els logos per defecte no tenen un format compatible.");
  return { left: logos.left, right: logos.right };
}
