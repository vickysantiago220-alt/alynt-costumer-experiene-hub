import { del, put } from "@vercel/blob";
import { DOMParser, type Element as SvgElement, type Node as SvgNode } from "@xmldom/xmldom";
import { randomUUID } from "node:crypto";

export const MAX_SURVEY_LOGO_BYTES = 2 * 1024 * 1024;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

const elements = new Set([
  "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask",
  "text", "tspan", "title", "desc",
]);
const commonAttributes = new Set([
  "id", "fill", "fill-rule", "fill-opacity", "stroke", "stroke-width", "stroke-opacity",
  "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset",
  "stroke-miterlimit", "opacity", "transform", "clip-path", "mask",
]);
const attributesByElement: Record<string, ReadonlySet<string>> = {
  svg: new Set(["viewBox", "width", "height", "preserveAspectRatio"]),
  g: new Set(),
  path: new Set(["d", "pathLength"]),
  rect: new Set(["x", "y", "width", "height", "rx", "ry"]),
  circle: new Set(["cx", "cy", "r"]),
  ellipse: new Set(["cx", "cy", "rx", "ry"]),
  line: new Set(["x1", "y1", "x2", "y2"]),
  polyline: new Set(["points"]),
  polygon: new Set(["points"]),
  defs: new Set(),
  linearGradient: new Set(["x1", "y1", "x2", "y2", "gradientUnits", "gradientTransform", "spreadMethod"]),
  radialGradient: new Set(["cx", "cy", "r", "fx", "fy", "fr", "gradientUnits", "gradientTransform", "spreadMethod"]),
  stop: new Set(["offset", "stop-color", "stop-opacity"]),
  clipPath: new Set(["clipPathUnits"]),
  mask: new Set(["maskUnits", "maskContentUnits", "x", "y", "width", "height"]),
  text: new Set(["x", "y", "dx", "dy", "font-size", "font-weight", "font-family", "text-anchor", "letter-spacing"]),
  tspan: new Set(["x", "y", "dx", "dy", "font-size", "font-weight", "font-family", "text-anchor", "letter-spacing"]),
  title: new Set(),
  desc: new Set(),
};

function escapeXml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
}

function isSafeNumber(value: string) {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?(?:px|em|rem|pt|pc|mm|cm|in)?$/i.test(value);
}

function validateAttribute(name: string, value: string) {
  if (value.length > 200_000) throw new Error("SVG attribute is too large.");
  if (name === "viewBox") {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:[\s,]+[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?){3}$/i.test(value)) {
      throw new Error("SVG viewBox is invalid.");
    }
    return;
  }
  if (["fill-rule", "clip-rule"].includes(name) && !["nonzero", "evenodd"].includes(value)) {
    throw new Error("SVG fill rule is invalid.");
  }
  if (name === "stroke-linecap" && !["butt", "round", "square"].includes(value)) {
    throw new Error("SVG line cap is invalid.");
  }
  if (name === "stroke-linejoin" && !["miter", "round", "bevel"].includes(value)) {
    throw new Error("SVG line join is invalid.");
  }
  if (["fill", "stroke", "stop-color"].includes(name)) {
    if (!/^(?:none|currentColor|#[0-9a-f]{3,8}|[a-z]{1,24}|url\(#[A-Za-z0-9_.:-]+\))$/i.test(value)) {
      throw new Error("SVG paint attribute is not allowed.");
    }
    return;
  }
  if (["clip-path", "mask"].includes(name)) {
    if (!/^url\(#[A-Za-z0-9_.:-]+\)$/i.test(value)) throw new Error("SVG reference is not allowed.");
    return;
  }
  if (name === "id") {
    if (!/^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/.test(value)) throw new Error("SVG identifier is invalid.");
    return;
  }
  if (name === "d" || name === "points" || name === "stroke-dasharray") {
    if (!/^[A-Za-z0-9eE+.,\-\s]*$/.test(value)) throw new Error("SVG geometry is invalid.");
    return;
  }
  if (name === "transform" || name === "gradientTransform") {
    if (!/^(?:\s*(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([0-9eE+.,\-\s]+\)\s*)+$/.test(value)) {
      throw new Error("SVG transform is invalid.");
    }
    return;
  }
  if (name === "gradientUnits" || name === "maskUnits" || name === "maskContentUnits" || name === "clipPathUnits") {
    if (!["userSpaceOnUse", "objectBoundingBox"].includes(value)) throw new Error("SVG units are invalid.");
    return;
  }
  if (name === "spreadMethod" && !["pad", "reflect", "repeat"].includes(value)) {
    throw new Error("SVG gradient method is invalid.");
  }
  if (name === "preserveAspectRatio" && !/^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)$/.test(value)) {
    throw new Error("SVG aspect ratio is invalid.");
  }
  if (name === "font-family" && !/^[A-Za-z0-9 _,-]{1,100}$/.test(value)) {
    throw new Error("SVG font family is invalid.");
  }
  if (name === "font-weight" && !/^(?:normal|bold|[1-9]00)$/.test(value)) {
    throw new Error("SVG font weight is invalid.");
  }
  if (name === "text-anchor" && !["start", "middle", "end"].includes(value)) {
    throw new Error("SVG text anchor is invalid.");
  }
  if (name === "stop-opacity" || name === "fill-opacity" || name === "stroke-opacity" || name === "opacity") {
    const opacity = Number(value);
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new Error("SVG opacity is invalid.");
    return;
  }
  if (!isSafeNumber(value)) throw new Error("SVG numeric attribute is invalid.");
}

function sanitizeSvg(source: string) {
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) {
    throw new Error("SVG declarations are not allowed.");
  }
  const document = new DOMParser({
    onError: (_level, message) => {
      throw new Error(`Invalid SVG: ${message}`);
    },
  }).parseFromString(source, "image/svg+xml");
  const root = document.documentElement;
  if (!root || root.localName !== "svg" || (root.namespaceURI && root.namespaceURI !== SVG_NAMESPACE) || document.doctype) {
    throw new Error("The file is not a valid SVG image.");
  }

  const identifiers = new Set<string>();
  const references = new Set<string>();
  function serialize(node: SvgNode, parentName: string): string {
    if (node.nodeType === 3) {
      const text = node.nodeValue ?? "";
      if (!["text", "tspan", "title", "desc"].includes(parentName) && text.trim()) {
        throw new Error("Unexpected SVG text content.");
      }
      return escapeXml(text);
    }
    if (node.nodeType === 8) return "";
    if (node.nodeType !== 1) throw new Error("Unsupported SVG node.");

    const element = node as SvgElement;
    const name = element.localName;
    if (!name || !elements.has(name) || (element.namespaceURI && element.namespaceURI !== SVG_NAMESPACE) || element.prefix) {
      throw new Error("SVG element is not allowed.");
    }
    const allowed = new Set([...commonAttributes, ...attributesByElement[name]]);
    const outputAttributes: string[] = [];
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.value === null) throw new Error("SVG attribute value is missing.");
      if (attribute.name === "xmlns" && name === "svg") {
        if (attribute.value !== SVG_NAMESPACE) throw new Error("SVG namespace is invalid.");
        continue;
      }
      if (!allowed.has(attribute.name)) throw new Error("SVG attribute is not allowed.");
      validateAttribute(attribute.name, attribute.value);
      if (attribute.name === "id") {
        if (identifiers.has(attribute.value)) throw new Error("SVG identifiers must be unique.");
        identifiers.add(attribute.value);
      }
      if (["fill", "stroke", "clip-path", "mask"].includes(attribute.name)) {
        const match = attribute.value.match(/^url\(#([A-Za-z0-9_.:-]+)\)$/i);
        if (match) references.add(match[1]);
      }
      outputAttributes.push(`${attribute.name}="${escapeXml(attribute.value)}"`);
    }
    const attributes = name === "svg"
      ? [`xmlns="${SVG_NAMESPACE}"`, ...outputAttributes].join(" ")
      : outputAttributes.join(" ");
    const children = Array.from(element.childNodes).map((child) => serialize(child, name)).join("");
    return `<${name}${attributes ? ` ${attributes}` : ""}>${children}</${name}>`;
  }

  const safeSvg = serialize(root, "");
  if (Array.from(references).some((reference) => !identifiers.has(reference))) {
    throw new Error("SVG contains an unresolved local reference.");
  }
  return Buffer.from(safeSvg, "utf8");
}

function validImageDimensions(width: number, height: number) {
  return width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 40_000_000;
}

function jpegDimensions(input: Buffer) {
  let offset = 2;
  while (offset + 4 <= input.length) {
    if (input[offset] !== 0xff) return null;
    while (input[offset] === 0xff) offset++;
    const marker = input[offset++];
    if (marker === undefined || marker === 0xda || marker === 0xd9) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    const segmentLength = input.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > input.length) return null;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (segmentLength < 7) return null;
      return {
        height: input.readUInt16BE(offset + 3),
        width: input.readUInt16BE(offset + 5),
      };
    }
    offset += segmentLength;
  }
  return null;
}

export function prepareSurveyLogo(fileName: string, declaredType: string, input: Buffer) {
  if (input.length === 0 || input.length > MAX_SURVEY_LOGO_BYTES) {
    throw new Error("O logotipo deve ter entre 1 byte e 2 MB.");
  }
  const extension = fileName.toLowerCase().split(".").pop();
  const png = input.length >= 24 &&
    input.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    input.subarray(12, 16).toString("ascii") === "IHDR";
  const jpeg = input.length >= 3 && input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff;

  if (png && extension === "png" && (!declaredType || declaredType === "image/png")) {
    const width = input.readUInt32BE(16);
    const height = input.readUInt32BE(20);
    if (!validImageDimensions(width, height)) throw new Error("As dimensões do logotipo excedem os limites permitidos.");
    return { bytes: input, contentType: "image/png", extension: "png" };
  }
  if (jpeg && ["jpg", "jpeg"].includes(extension ?? "") && (!declaredType || ["image/jpeg", "image/jpg"].includes(declaredType))) {
    const dimensions = jpegDimensions(input);
    if (!dimensions || !validImageDimensions(dimensions.width, dimensions.height)) {
      throw new Error("A imagem JPEG é inválida ou excede os limites de dimensão.");
    }
    return { bytes: input, contentType: "image/jpeg", extension: extension === "jpg" ? "jpg" : "jpeg" };
  }
  if (extension === "svg" && (!declaredType || declaredType === "image/svg+xml")) {
    let source: string;
    try {
      source = new TextDecoder("utf-8", { fatal: true }).decode(input);
    } catch {
      throw new Error("O SVG deve estar codificado em UTF-8.");
    }
    return { bytes: sanitizeSvg(source), contentType: "image/svg+xml", extension: "svg" };
  }
  throw new Error("Formato de logotipo inválido. Envie um PNG, JPG, JPEG ou SVG válido.");
}

function requireBlobToken() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("O armazenamento de logotipos não está configurado.");
  }
}

export async function uploadSurveyLogo(surveyId: string, logo: ReturnType<typeof prepareSurveyLogo>) {
  requireBlobToken();
  try {
    const blob = await put(`survey-branding/${surveyId}/${randomUUID()}.${logo.extension}`, logo.bytes, {
      access: "public",
      contentType: logo.contentType,
      cacheControlMaxAge: 31_536_000,
    });
    return blob.url;
  } catch {
    throw new Error("Não foi possível salvar o logotipo no armazenamento.");
  }
}

export async function deleteSurveyLogo(url: string) {
  requireBlobToken();
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return false;
  }
  if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname.endsWith(".public.blob.vercel-storage.com")) {
    return false;
  }
  try {
    await del(url);
    return true;
  } catch {
    throw new Error("O logotipo foi removido da pesquisa, mas o arquivo antigo não pôde ser excluído do armazenamento.");
  }
}
