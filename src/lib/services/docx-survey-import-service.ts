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

type ImportedQuestion = {
  text: string;
  type: "TEXT_SHORT" | "TEXT_LONG" | "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "SCALE" | "STAR_RATING" | "YES_NO" | "DATE" | "MULTIPLE_CHOICE_GRID" | "NUMBER" | "EMAIL";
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
  grid?: ImportedQuestion["settings"];
};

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
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) throw new ServiceConflictError("O arquivo DOCX está incompleto ou inválido.");

  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const centralDisk = buffer.readUInt16LE(eocdOffset + 6);
  const entriesOnDisk = buffer.readUInt16LE(eocdOffset + 8);
  const entriesTotal = buffer.readUInt16LE(eocdOffset + 10);
  const centralSize = buffer.readUInt32LE(eocdOffset + 12);
  let offset = buffer.readUInt32LE(eocdOffset + 16);
  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entriesTotal ||
      entriesTotal === 0xffff || centralSize === 0xffffffff || offset === 0xffffffff ||
      entriesTotal > MAX_ZIP_ENTRIES || offset + centralSize > eocdOffset) {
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
    if (nameEnd + extraLength + commentLength > eocdOffset ||
        uncompressedSize === 0xffffffff || compressedSize === 0xffffffff ||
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
    if (uncompressed.length !== uncompressedSize) {
      throw new ServiceConflictError("O arquivo DOCX contém tamanhos de entrada inconsistentes.");
    }
    totalUncompressedSize += uncompressed.length;
    if (totalUncompressedSize > MAX_UNCOMPRESSED_SIZE) {
      throw new ServiceConflictError("O conteúdo descompactado do DOCX excede 20 MB.");
    }
    offset = nameEnd + extraLength + commentLength;
  }
  if (!hasDocumentXml) throw new ServiceConflictError("O arquivo não contém um documento Word válido.");
}

function readOption(value: string) {
  return value
    .replace(/^\s*(?:[A-Ha-h][).:\-]|[-*•])\s*/, "")
    .trim();
}

function extractExplicitRequirement(value: string) {
  const required = /\b(obrigat[oó]ria|obrigat[oó]rio|required)\b/i.test(value) || /\*\s*$/.test(value);
  const optional = /\b(opcional|optional)\b/i.test(value);
  return { required: required ? true : optional ? false : undefined, text: value.replace(/\s*[\[(]?\s*(?:obrigat[oó]ria|obrigat[oó]rio|required|opcional|optional)\s*[\])]?\s*/gi, " ").replace(/\s*\*\s*$/, "").trim() };
}

function inferQuestion(question: PendingQuestion, warnings: string[], number: number): ImportedQuestion {
  const hint = `${question.text} ${question.hints.join(" ")}`.toLocaleLowerCase();
  const base = {
    text: question.text,
    audience: "BOTH" as const,
    required: question.required ?? false,
    ...(question.hints.length ? { instructions: question.hints.join(" ").slice(0, 1000) } : {}),
  };
  if (question.grid) return { ...base, type: "MULTIPLE_CHOICE_GRID", settings: question.grid };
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

  if (question.options.length) {
    if (/selecione todas|mais de uma|v[aá]rias respostas|todas as op[cç][oõ]es/.test(hint)) {
      return { ...base, type: "MULTIPLE_CHOICE", options: question.options };
    }
    if (!/apenas uma|somente uma|uma op[cç][aã]o|resposta [uú]nica/.test(hint)) {
      warnings.push(`Revise o tipo de seleção da pergunta ${number}; as alternativas foram extraídas, mas o documento não declara se aceita várias respostas.`);
    }
    return { ...base, type: "SINGLE_CHOICE", options: question.options };
  }

  warnings.push(`Revise o tipo de resposta da pergunta ${number}; não foi possível identificá-lo com segurança.`);
  return { ...base, type: "TEXT_LONG" };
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

function findDescendants(node: HtmlNode, tags: ReadonlySet<string>): HtmlNode[] {
  return childNodes(node).flatMap((child) => [
    ...(tags.has(tagName(child) ?? "") ? [child] : []),
    ...findDescendants(child, tags),
  ]);
}

export function parseSurveyDocumentHtml(html: string) {
  const blocks = parseFragment(html).childNodes;
  const warnings: string[] = [];
  let name = "";
  const description: string[] = [];
  let currentSection = { title: "Perguntas", description: "", questions: [] as ImportedQuestion[] };
  const sections: Array<typeof currentSection> = [];
  let pending: PendingQuestion | null = null;
  let detectedQuestions = 0;
  let hasExplicitSection = false;

  const flushQuestion = () => {
    if (!pending) return;
    detectedQuestions += 1;
    currentSection.questions.push(inferQuestion(pending, warnings, detectedQuestions));
    pending = null;
  };
  const flushSection = () => {
    flushQuestion();
    if (currentSection.questions.length || sections.length === 0) sections.push(currentSection);
    currentSection = { title: `Seção ${sections.length + 1}`, description: "", questions: [] };
  };

  for (const block of blocks) {
    const tag = tagName(block);
    const text = textContent(block).replace(/\s+/g, " ").trim();
    if (!text) continue;

    if (tag && ["h1", "h2", "h3"].includes(tag)) {
      const { required, text: cleanText } = extractExplicitRequirement(text);
      if (/[?？]$/.test(cleanText) || /^\d+[.)]\s*/.test(cleanText)) {
        flushQuestion();
        pending = { text: cleanText.replace(/^\d+[.)]\s*/, ""), required, options: [], hints: [] };
      } else if (!name) {
        name = cleanText;
      } else {
        flushSection();
        currentSection.title = cleanText;
        hasExplicitSection = true;
      }
      continue;
    }

    if (tag === "table") {
      const rows = findDescendants(block, new Set(["tr"])).map((row) =>
        findDescendants(row, new Set(["th", "td"])).map((cell) => textContent(cell).replace(/\s+/g, " ").trim())
      ).filter((row) => row.some(Boolean));
      if (rows.length >= 2 && rows[0]!.length >= 3 && rows.every((row) => row.length === rows[0]!.length)) {
        const columns = rows[0]!.slice(1).filter(Boolean);
        const gridRows = rows.slice(1).map((row) => row[0] ?? "").filter(Boolean);
        if (columns.length >= 2 && gridRows.length) {
          const promptQuestion = pending;
          pending = null;
          const prompt = rows[0]![0] ?? "";
          const questionText = promptQuestion?.text ?? (prompt && !/^(pergunta|quest[aã]o|item)$/i.test(prompt) ? prompt : "");
          if (!questionText) {
            warnings.push("Uma grade não foi importada porque seu enunciado não pôde ser identificado; adicione a pergunta manualmente após revisar o documento.");
            continue;
          }
          const extracted = extractExplicitRequirement(questionText || "Pergunta da grade");
          currentSection.questions.push({
            text: extracted.text,
            type: "MULTIPLE_CHOICE_GRID",
            audience: "BOTH",
            required: promptQuestion?.required ?? extracted.required ?? false,
            ...(promptQuestion?.hints.length ? { instructions: promptQuestion.hints.join(" ").slice(0, 1000) } : {}),
            settings: {
              rows: gridRows,
              columns,
              selectionMode: promptQuestion && /selecione todas|mais de uma|v[aá]rias respostas/.test(`${promptQuestion.text} ${promptQuestion.hints.join(" ")}`.toLocaleLowerCase()) ? "MULTIPLE" : "SINGLE",
            },
          });
          detectedQuestions += 1;
        } else {
          if (!pending) {
            warnings.push("Uma tabela não pôde ser associada com segurança a uma pergunta; revise-a manualmente.");
          } else {
            pending.options.push(...rows.flatMap((row) => row).map(readOption).filter(Boolean));
          }
        }
      } else if (pending && rows.length) {
        pending.options.push(...rows.flatMap((row) => row).map(readOption).filter(Boolean));
      } else {
        warnings.push("Uma tabela não pôde ser interpretada com segurança; confira o documento original.");
      }
      continue;
    }

    const { required, text: cleanText } = extractExplicitRequirement(text);
    if (!pending && /^(se[cç][aã]o|parte)\s+\d+/i.test(cleanText)) {
      flushSection();
      currentSection.title = cleanText;
      hasExplicitSection = true;
      continue;
    }
    const questionNumber = cleanText.match(/^\s*\d+\s*[.)-]\s*/);
    const isQuestion = Boolean(questionNumber || /[?？]$/.test(cleanText));
    if (isQuestion) {
      flushQuestion();
      pending = {
        text: cleanText.replace(/^\s*\d+\s*[.)-]\s*/, ""),
        required,
        options: [],
        hints: [],
      };
      continue;
    }

    const option = readOption(cleanText);
    const isOption = option !== cleanText || /^[-*•]\s*/.test(cleanText);
    if (pending && isOption) {
      pending.options.push(option);
      continue;
    }
    if (pending && /^(resposta|selecione|marque|assinale|formato|tipo de resposta|obrigat[oó]ria|opcional|apenas uma|m[uú]ltiplas?)/i.test(cleanText)) {
      pending.hints.push(cleanText);
      const explicit = extractExplicitRequirement(cleanText).required;
      if (explicit !== undefined) pending.required = explicit;
      continue;
    }
    if (pending) {
      warnings.push(`O trecho "${cleanText.slice(0, 100)}" foi anexado como instrução para revisão; não foi convertido em pergunta.`);
      pending.hints.push(cleanText);
      continue;
    }
    if (!name) name = cleanText;
    else if (hasExplicitSection && currentSection.questions.length === 0 && !currentSection.description) currentSection.description = cleanText;
    else if (description.length < 3) description.push(cleanText);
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
  const draft = { ...parsedDraft, sections: normalizedSections };
  return { draft, warnings: [...new Set(warnings)] };
}

export class DocxSurveyImportService {
  import(context: TenantContext, fileName: string, buffer: Buffer) {
    requirePermission(context.role, "surveys:write");
    if (!fileName.toLocaleLowerCase().endsWith(".docx")) {
      throw new ServiceConflictError("Envie um arquivo .docx.");
    }
    assertSafeDocxArchive(buffer);
    return mammoth.convertToHtml({ buffer }, { externalFileAccess: false })
      .then((result) => {
        const imported = parseSurveyDocumentHtml(result.value);
        const parserWarnings = result.messages
          .filter((message) => message.type === "warning")
          .map((message) => `DOCX: ${message.message}`);
        return { ...imported, warnings: [...new Set([...imported.warnings, ...parserWarnings])] };
      });
  }
}
