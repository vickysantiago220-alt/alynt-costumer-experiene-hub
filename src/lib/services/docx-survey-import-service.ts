import mammoth from "mammoth";
import { inflateRawSync } from "node:zlib";
import { parseFragment, type DefaultTreeAdapterMap } from "parse5";
import type { SurveyAudience } from "@prisma/client";
import type { TenantContext } from "@/lib/tenancy/context";
import { requirePermission } from "@/lib/permissions/policy";
import { ServiceConflictError } from "@/lib/services/errors";
import { surveyDraftSchema } from "@/lib/validations/surveys";

const MAX_COMPRESSED_SIZE = 8 * 1024 * 1024;
const MAX_UNCOMPRESSED_SIZE = 20 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 1000;

type HtmlNode = DefaultTreeAdapterMap["node"];
type ImportedQuestionType =
  | "TEXT_SHORT" | "TEXT_LONG" | "SINGLE_CHOICE" | "MULTIPLE_CHOICE"
  | "SCALE" | "STAR_RATING" | "YES_NO" | "DATE" | "MULTIPLE_CHOICE_GRID"
  | "NUMBER" | "EMAIL";
type ImportedQuestion = {
  text: string;
  type: ImportedQuestionType;
  audience: SurveyAudience;
  required: boolean;
  instructions?: string;
  minValue?: number;
  maxValue?: number;
  minSelections?: number;
  maxSelections?: number;
  options?: string[];
  settings?: { rows: string[]; columns: string[]; selectionMode: "SINGLE" | "MULTIPLE" };
};
type PendingQuestion = {
  text: string;
  required?: boolean;
  options: string[];
  hints: string[];
  explicitType?: ImportedQuestionType;
  minSelections?: number;
  maxSelections?: number;
  gridRows: string[];
  gridColumns: string[];
  gridSelectionMode: "SINGLE" | "MULTIPLE";
};
type HtmlBlock = { tag: string | null; text: string; isListItem: boolean };

function assertSafeDocxArchive(buffer: Buffer) {
  if (buffer.length < 22 || buffer.length > MAX_COMPRESSED_SIZE) {
    throw new ServiceConflictError("O arquivo Word deve ter no máximo 8 MB.");
  }
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b || buffer[2] !== 0x03 || buffer[3] !== 0x04) {
    throw new ServiceConflictError("O arquivo enviado não é um documento DOCX válido.");
  }
  const searchStart = Math.max(0, buffer.length - 65_557);
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= searchStart; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) { eocdOffset = offset; break; }
  }
  if (eocdOffset < 0) throw new ServiceConflictError("O arquivo DOCX está incompleto ou inválido.");
  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const centralDisk = buffer.readUInt16LE(eocdOffset + 6);
  const entriesOnDisk = buffer.readUInt16LE(eocdOffset + 8);
  const entriesTotal = buffer.readUInt16LE(eocdOffset + 10);
  const centralSize = buffer.readUInt32LE(eocdOffset + 12);
  let offset = buffer.readUInt32LE(eocdOffset + 16);
  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entriesTotal || entriesTotal === 0xffff ||
      centralSize === 0xffffffff || offset === 0xffffffff || entriesTotal > MAX_ZIP_ENTRIES || offset + centralSize > eocdOffset) {
    throw new ServiceConflictError("O arquivo DOCX usa uma estrutura compactada não suportada ou excede os limites de segurança.");
  }
  let totalUncompressedSize = 0;
  let hasDocumentXml = false;
  for (let index = 0; index < entriesTotal; index += 1) {
    if (offset + 46 > eocdOffset || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new ServiceConflictError("O arquivo DOCX contém uma estrutura ZIP inválida.");
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    if (nameEnd + extraLength + commentLength > eocdOffset || uncompressedSize === 0xffffffff || compressedSize === 0xffffffff ||
        localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new ServiceConflictError("O arquivo DOCX contém uma entrada ZIP inválida.");
    }
    const name = buffer.toString("utf8", nameStart, nameEnd).replace(/\\/g, "/");
    if (name === "word/document.xml") hasDocumentXml = true;
    if (flags & 0x0001) throw new ServiceConflictError("Documentos Word criptografados não são aceitos.");
    const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > offset || (compressionMethod !== 0 && compressionMethod !== 8)) {
      throw new ServiceConflictError("O arquivo DOCX contém dados compactados inválidos.");
    }
    let uncompressed: Buffer;
    try {
      uncompressed = compressionMethod === 0
        ? buffer.subarray(dataStart, dataEnd)
        : inflateRawSync(buffer.subarray(dataStart, dataEnd), { maxOutputLength: MAX_UNCOMPRESSED_SIZE - totalUncompressedSize + 1 });
    } catch {
      throw new ServiceConflictError("O arquivo DOCX está corrompido ou excede o limite de descompactação.");
    }
    if (uncompressed.length !== uncompressedSize) throw new ServiceConflictError("O arquivo DOCX contém tamanhos de entrada inconsistentes.");
    totalUncompressedSize += uncompressed.length;
    if (totalUncompressedSize > MAX_UNCOMPRESSED_SIZE) throw new ServiceConflictError("O conteúdo descompactado do DOCX excede 20 MB.");
    offset = nameEnd + extraLength + commentLength;
  }
  if (!hasDocumentXml) throw new ServiceConflictError("O arquivo não contém um documento Word válido.");
}

function childNodes(node: HtmlNode): HtmlNode[] {
  return "childNodes" in node ? node.childNodes : [];
}
function tagName(node: HtmlNode): string | null {
  return "tagName" in node ? node.tagName : null;
}
function textContent(node: HtmlNode): string {
  if ("value" in node) return node.value;
  return childNodes(node).map(textContent).join("");
}
function cleanText(value: string) {
  return value.replace(/\s+/g, " ").replace(/\u00a0/g, " ").trim();
}
function readOption(value: string) {
  return cleanText(value).replace(/^\s*(?:[A-Ha-h][).:\-]|[-*•·])\s*/, "").trim();
}
function collectBlocks(nodes: HtmlNode[]): HtmlBlock[] {
  const result: HtmlBlock[] = [];
  const visit = (node: HtmlNode) => {
    const tag = tagName(node);
    if (tag === "ul" || tag === "ol") {
      for (const child of childNodes(node)) {
        if (tagName(child) === "li") result.push({ tag: "li", text: cleanText(textContent(child)), isListItem: true });
        else visit(child);
      }
      return;
    }
    if (tag === "p" || /^h[1-6]$/.test(tag ?? "") || tag === "table") {
      result.push({ tag, text: cleanText(textContent(node)), isListItem: false });
      return;
    }
    for (const child of childNodes(node)) visit(child);
  };
  nodes.forEach(visit);
  return result;
}
function mapExplicitType(value: string): ImportedQuestionType | undefined {
  const normalized = value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/grade/.test(normalized)) return "MULTIPLE_CHOICE_GRID";
  if (/selecao multipla|multipla escolha|varias respostas/.test(normalized)) return "MULTIPLE_CHOICE";
  if (/selecao unica|escolha unica|uma resposta/.test(normalized)) return "SINGLE_CHOICE";
  if (/resposta curta|texto curto/.test(normalized)) return "TEXT_SHORT";
  if (/resposta longa|texto longo|dissertativa/.test(normalized)) return "TEXT_LONG";
  if (/estrela|star rating/.test(normalized)) return "STAR_RATING";
  if (/sim.?nao|yes.?no/.test(normalized)) return "YES_NO";
  if (/email|e-mail/.test(normalized)) return "EMAIL";
  if (/data/.test(normalized)) return "DATE";
  if (/numero|numerica/.test(normalized)) return "NUMBER";
  if (/escala/.test(normalized)) return "SCALE";
  return undefined;
}
function parseRequirement(value: string): boolean | undefined {
  const normalized = value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/\b(opcional|nao|false)\b/.test(normalized)) return false;
  if (/\b(sim|obrigatoria|obrigatorio|required|true)\b/.test(normalized)) return true;
  return undefined;
}
function inferQuestion(question: PendingQuestion, warnings: string[], number: number): ImportedQuestion {
  const hint = `${question.text} ${question.hints.join(" ")}`.toLocaleLowerCase("pt-BR");
  const base = {
    text: question.text,
    audience: "BOTH" as const,
    required: question.required ?? true,
    ...(question.hints.length ? { instructions: question.hints.join(" ").slice(0, 1000) } : {}),
  };
  if (question.explicitType === "MULTIPLE_CHOICE_GRID" || question.gridRows.length || question.gridColumns.length) {
    if (question.gridRows.length < 1 || question.gridColumns.length < 2) {
      warnings.push(`Revise a grade da pergunta ${number}; são necessárias ao menos uma linha e duas colunas.`);
      return { ...base, type: "TEXT_LONG" };
    }
    return { ...base, type: "MULTIPLE_CHOICE_GRID", settings: {
      rows: question.gridRows, columns: question.gridColumns, selectionMode: question.gridSelectionMode,
    } };
  }
  if (question.explicitType) {
    if (question.explicitType === "MULTIPLE_CHOICE" || question.explicitType === "SINGLE_CHOICE") {
      if (question.options.length < 2) {
        warnings.push(`Revise as alternativas da pergunta ${number}; foram encontradas menos de duas opções.`);
        return { ...base, type: "TEXT_LONG" };
      }
      return {
        ...base,
        type: question.explicitType,
        options: question.options,
        ...(question.explicitType === "MULTIPLE_CHOICE" && question.maxSelections ? { maxSelections: question.maxSelections } : {}),
        ...(question.explicitType === "MULTIPLE_CHOICE" && question.minSelections ? { minSelections: question.minSelections } : {}),
      };
    }
    if (question.explicitType === "SCALE") return { ...base, type: "SCALE", minValue: 1, maxValue: 5 };
    if (question.explicitType === "STAR_RATING") return { ...base, type: "STAR_RATING", minValue: 1, maxValue: 5 };
    if (question.explicitType === "YES_NO") return { ...base, type: "YES_NO", options: ["Sim", "Não"] };
    return { ...base, type: question.explicitType };
  }
  if (/e-?mail|endereço eletrônico/.test(hint)) return { ...base, type: "EMAIL" };
  if (/\b(data|dd\/mm\/aaaa|dia\/m[eê]s\/ano)\b/.test(hint)) return { ...base, type: "DATE" };
  if (/\b(sim ou n[aã]o|sim\/n[aã]o|yes or no)\b/.test(hint)) return { ...base, type: "YES_NO", options: ["Sim", "Não"] };
  if (/estrela|avalia[cç][aã]o de 1 a 5|nota de 1 a 5/.test(hint)) return { ...base, type: "STAR_RATING", minValue: 1, maxValue: 5 };
  if (/escala|nota de \d+ a \d+|de \d+ a \d+/.test(hint)) {
    const limits = hint.match(/(?:escala|nota)?\s*(?:de\s*)?(\d+)\s*(?:a|até|-)\s*(\d+)/);
    return { ...base, type: "SCALE", minValue: limits ? Number(limits[1]) : 1, maxValue: limits ? Number(limits[2]) : 5 };
  }
  if (/\b(n[uú]mero|num[eé]rica|quantidade)\b/.test(hint)) return { ...base, type: "NUMBER" };
  if (/resposta curta|texto curto/.test(hint)) return { ...base, type: "TEXT_SHORT" };
  if (/resposta longa|texto longo|dissertativa|descreva|explique/.test(hint)) return { ...base, type: "TEXT_LONG" };
  if (question.options.length >= 2) {
    warnings.push(`Revise o tipo de seleção da pergunta ${number}; as alternativas foram extraídas, mas o documento não declara se aceita várias respostas.`);
    return { ...base, type: "SINGLE_CHOICE", options: question.options };
  }
  warnings.push(`Revise o tipo de resposta da pergunta ${number}; não foi possível identificá-lo com segurança.`);
  return { ...base, type: "TEXT_LONG" };
}
function createPending(text = ""): PendingQuestion {
  return { text, options: [], hints: [], gridRows: [], gridColumns: [], gridSelectionMode: "SINGLE" };
}

export function parseSurveyDocumentHtml(html: string) {
  const blocks = collectBlocks(parseFragment(html).childNodes);
  const warnings: string[] = [];
  let name = "";
  const description: string[] = [];
  let descriptionMode = false;
  let currentSection = { title: "Perguntas", description: "", questions: [] as ImportedQuestion[] };
  const sections: Array<typeof currentSection> = [];
  let pending: PendingQuestion | null = null;
  let detectedQuestions = 0;
  let hasExplicitSection = false;
  let collectionMode: "options" | "rows" | "columns" | null = null;

  const flushQuestion = () => {
    if (!pending) return;
    if (!pending.text.trim()) {
      warnings.push("Um identificador de pergunta foi encontrado sem enunciado; revise o documento.");
      pending = null;
      collectionMode = null;
      return;
    }
    detectedQuestions += 1;
    currentSection.questions.push(inferQuestion(pending, warnings, detectedQuestions));
    pending = null;
    collectionMode = null;
  };
  const flushSection = () => {
    flushQuestion();
    if (currentSection.questions.length) sections.push(currentSection);
    currentSection = { title: `Seção ${sections.length + 1}`, description: "", questions: [] };
  };

  for (const block of blocks) {
    const text = block.text;
    if (!text) continue;
    const tag = block.tag;

    if (tag === "table") {
      warnings.push("Uma tabela foi encontrada; confira se seu conteúdo deve ser convertido manualmente em uma grade.");
      continue;
    }
    if (tag === "h1" || /^SE[CÇ][ÃA]O\s*\d*/i.test(text)) {
      const sectionMatch = text.match(/^(?:SE[CÇ][ÃA]O|PARTE)\s*\d*\s*[–—:-]?\s*(.*)$/i);
      if (sectionMatch) {
        flushSection();
        currentSection.title = sectionMatch[1]?.trim() || text;
        hasExplicitSection = true;
        descriptionMode = false;
        continue;
      }
    }
    const questionMarker = text.match(/^PERGUNTA\s*(?:N[º°.]?\s*)?(\d+)\s*[:.–-]?\s*(.*)$/i);
    if ((tag === "h2" && questionMarker) || questionMarker) {
      flushQuestion();
      pending = createPending(questionMarker[2] ?? "");
      descriptionMode = false;
      continue;
    }

    if (/^DESCRI[CÇ][ÃA]O(?:\s+DO\s+FORMUL[ÁA]RIO)?\s*:?(?:\s*)$/i.test(text)) {
      descriptionMode = true;
      continue;
    }
    if (/^T[IÍ]TULO\s*:/i.test(text)) {
      name = text.replace(/^T[IÍ]TULO\s*:/i, "").trim();
      continue;
    }
    if (/^DESCRI[CÇ][ÃA]O\s*:/i.test(text)) {
      description.push(text.replace(/^DESCRI[CÇ][ÃA]O\s*:/i, "").trim());
      descriptionMode = true;
      continue;
    }
    if (descriptionMode && !pending) {
      if (!name) name = text;
      else description.push(text);
      continue;
    }

    if (!pending && !hasExplicitSection && !name) {
      name = text;
      continue;
    }
    if (!pending) {
      if (hasExplicitSection && currentSection.questions.length === 0 && !currentSection.description) currentSection.description = text;
      else if (description.length < 3) description.push(text);
      continue;
    }

    if (!pending.text) {
      pending.text = text;
      collectionMode = null;
      continue;
    }

    const typeMatch = text.match(/^Tipo\s+de\s+resposta\s*:\s*(.+)$/i) || text.match(/^TIPO\s*:\s*(.+)$/i);
    if (typeMatch) {
      const mapped = mapExplicitType(typeMatch[1]!);
      if (mapped) pending.explicitType = mapped;
      else warnings.push(`Tipo de resposta não reconhecido na pergunta ${detectedQuestions + 1}: ${typeMatch[1]}.`);
      collectionMode = null;
      continue;
    }
    const requiredMatch = text.match(/^(?:Obrigatoriedade|Obrigat[oó]ria)\s*:\s*(.+)$/i);
    if (requiredMatch) {
      pending.required = parseRequirement(requiredMatch[1]!);
      collectionMode = null;
      continue;
    }
    const maxMatch = text.match(/^(?:Limite|M[áa]ximo)\s+de\s+sele[cç][ãa]o(?:\s*|es\s*)\s*:\s*(?:at[eé]\s*)?(\d+)/i);
    if (maxMatch) {
      pending.maxSelections = Number(maxMatch[1]);
      collectionMode = null;
      continue;
    }
    if (/^Alternativas\s*:?$/i.test(text)) { collectionMode = "options"; continue; }
    if (/^Linhas\s+da\s+grade\s*:?$/i.test(text)) { collectionMode = "rows"; continue; }
    if (/^Colunas(?:\s*\/\s*op[cç][õo]es\s+de\s+resposta)?\s*:?$/i.test(text)) { collectionMode = "columns"; continue; }

    if (block.isListItem) {
      const option = readOption(text);
      if (collectionMode === "rows") pending.gridRows.push(option);
      else if (collectionMode === "columns") pending.gridColumns.push(option);
      else if (collectionMode === "options") pending.options.push(option);
      else pending.options.push(option);
      continue;
    }
    if (collectionMode) collectionMode = null;
    if (/^Limite de sele[cç][ãa]o/i.test(text)) {
      const limit = text.match(/(\d+)/);
      if (limit) pending.maxSelections = Number(limit[1]);
      continue;
    }
    if (/^Tipo de resposta/i.test(text)) {
      pending.hints.push(text);
      continue;
    }
    pending.hints.push(text);
  }
  flushSection();

  const normalizedSections = sections
    .filter((section) => section.questions.length)
    .map((section, index) => ({ ...section, title: section.title || `Seção ${index + 1}` }));
  if (!name) {
    name = "Pesquisa importada";
    warnings.push("O título não foi identificado; informe o título correto antes de salvar.");
  }
  if (!detectedQuestions) warnings.push("Nenhuma pergunta foi identificada com segurança. Revise o documento e adicione as perguntas manualmente.");

  const parsedDraft = surveyDraftSchema.parse({
    name,
    description: description.join("\n") || null,
    type: "CUSTOM",
    targetAudience: "BOTH",
    sections: normalizedSections,
    questions: [],
  });
  return { draft: { ...parsedDraft, sections: normalizedSections }, warnings: [...new Set(warnings)] };
}

export class DocxSurveyImportService {
  import(context: TenantContext, fileName: string, buffer: Buffer) {
    requirePermission(context.role, "surveys:write");
    if (!fileName.toLocaleLowerCase().endsWith(".docx")) throw new ServiceConflictError("Envie um arquivo .docx.");
    assertSafeDocxArchive(buffer);
    return mammoth.convertToHtml({ buffer }, { externalFileAccess: false })
      .then((result) => {
        const imported = parseSurveyDocumentHtml(result.value);
        const parserWarnings = result.messages.filter((message) => message.type === "warning").map((message) => `DOCX: ${message.message}`);
        return { ...imported, warnings: [...new Set([...imported.warnings, ...parserWarnings])] };
      });
  }
}

