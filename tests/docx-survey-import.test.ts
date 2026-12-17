import { describe, expect, it } from "vitest";
import type { TenantContext } from "@/lib/tenancy/context";
import { DocxSurveyImportService, parseSurveyDocumentHtml } from "@/lib/services/docx-survey-import-service";

const admin = {
  userId: "user-a",
  companyId: "company-a",
  companySlug: "evolutionsoft",
  companyName: "EvolutionSoft",
  role: "ADMIN",
  membershipId: "membership-a",
} as TenantContext;

const analyst = { ...admin, role: "ANALYST" } as TenantContext;

describe("DOCX survey import parsing", () => {
  it("extracts title, description, sections, response types, options, required markers, and grids", () => {
    const result = parseSurveyDocumentHtml(`
      <h1>Pesquisa de diagnóstico</h1>
      <p>Objetivo e contexto do documento.</p>
      <h2>Experiência atual</h2>
      <p>1. Qual opção descreve sua experiência? (obrigatória)</p>
      <p>Selecione apenas uma opção.</p>
      <p>a) Boa</p>
      <p>b) Regular</p>
      <p>2. Descreva sua principal dificuldade.</p>
      <p>Resposta longa</p>
      <p>3. Avalie cada item.</p>
      <table>
        <tr><th>Item</th><th>Baixo</th><th>Médio</th><th>Alto</th></tr>
        <tr><td>Facilidade de uso</td><td></td><td></td><td></td></tr>
        <tr><td>Clareza</td><td></td><td></td><td></td></tr>
      </table>
    `);
    const section = result.draft.sections[0]!;

    expect(result.draft.name).toBe("Pesquisa de diagnóstico");
    expect(result.draft.description).toBe("Objetivo e contexto do documento.");
    expect(section.title).toBe("Experiência atual");
    expect(section.questions).toHaveLength(3);
    expect(section.questions[0]).toMatchObject({
      text: "Qual opção descreve sua experiência?",
      type: "SINGLE_CHOICE",
      required: true,
      options: ["Boa", "Regular"],
    });
    expect(section.questions[1]).toMatchObject({ type: "TEXT_LONG" });
    expect(section.questions[2]).toMatchObject({
      type: "MULTIPLE_CHOICE_GRID",
      settings: {
        rows: ["Facilidade de uso", "Clareza"],
        columns: ["Baixo", "Médio", "Alto"],
        selectionMode: "SINGLE",
      },
    });
    expect(result.warnings).toEqual([]);
  });

  it("warns when question type or choice cardinality cannot be identified", () => {
    const result = parseSurveyDocumentHtml(`
      <h1>Formulário</h1>
      <p>1. Qual opção você prefere?</p>
      <p>A) Primeira</p>
      <p>B) Segunda</p>
      <p>Conteúdo complementar sem formato reconhecido</p>
    `);

    expect(result.draft.sections[0]?.questions[0]?.type).toBe("SINGLE_CHOICE");
    expect(result.warnings.some((warning) => warning.includes("não declara se aceita várias respostas"))).toBe(true);
    expect(result.draft.sections[0]?.questions[0]?.instructions).toContain("Conteúdo complementar");
  });

  it("does not invent questions when the source has no confidently recognized prompts", () => {
    const result = parseSurveyDocumentHtml("<h1>Pesquisa</h1><p>Texto sem pergunta explícita.</p>");
    expect(result.draft.sections).toEqual([]);
    expect(result.warnings.some((warning) => warning.includes("Nenhuma pergunta"))).toBe(true);
  });

  it("requires management permission and validates the DOCX extension and archive", () => {
    const service = new DocxSurveyImportService();
    expect(() => service.import(analyst, "survey.docx", Buffer.from("data"))).toThrow("Permission denied");
    expect(() => service.import(admin, "survey.pdf", Buffer.from("data"))).toThrow(".docx");
    expect(() => service.import(admin, "survey.docx", Buffer.alloc(22))).toThrow("DOCX válido");
  });
});
