import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createSurveyCsv, createSurveyXlsx, SURVEY_EXPORT_HEADERS } from "@/lib/services/survey-analytics-export";

describe("survey analytics spreadsheet export", () => {
  it("keeps CSV headers, grid labels, and protects cells from formula injection", () => {
    const csv = createSurveyCsv([{
      Pesquisa: "Pesquisa",
      "Tipo de pesquisa": "CUSTOM",
      Projeto: "",
      Cliente: "Cliente A",
      "Público respondente": "CLIENTE",
      Seção: "Atendimento",
      Pergunta: "Como avalia?",
      Linha: "Suporte",
      Resposta: "=HYPERLINK(\"https://example.invalid\")",
      "Data de envio": "2026-12-17T15:00:00.000Z",
    }]);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Linha"');
    expect(csv).toContain('"Suporte"');
    expect(csv).toContain(`"'=HYPERLINK(""https://example.invalid"")"`);
  });

  it("preserves grid row and answer in their dedicated columns", async () => {
    const bytes = await createSurveyXlsx([{
      Pesquisa: "Pesquisa de satisfação",
      "Tipo de pesquisa": "CUSTOM",
      Projeto: "",
      Cliente: "Cliente A",
      "Público respondente": "CLIENTE",
      Seção: "Atendimento",
      Pergunta: "Como avalia?",
      Linha: "Suporte",
      Resposta: "Excelente",
      "Data de envio": "2026-12-17T15:00:00.000Z",
    }]);
    const archive = unzipSync(bytes);
    const sheet = strFromU8(archive["xl/worksheets/sheet1.xml"]);
    expect(strFromU8(archive["xl/workbook.xml"])).toContain('name="Respostas"');
    expect(sheet).toContain('r="A1" s="1" t="inlineStr"');
    expect(sheet).toContain("Pesquisa de satisfação");
    expect(sheet).toContain(">Suporte</t>");
    expect(sheet).toContain(">Excelente</t>");
  });
});
