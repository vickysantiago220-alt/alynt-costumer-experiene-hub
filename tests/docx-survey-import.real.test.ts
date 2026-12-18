import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSurveyDocumentHtml } from "../src/lib/services/docx-survey-import-service";

describe("Importação do HTML original ePrice", () => {
  it("preserva as 28 perguntas, seções e configurações originais", () => {
    const html = readFileSync(
      resolve(process.cwd(), "HTML_IMPORTADOR_ALYNT.html"),
      "utf-8"
    );

    const result = parseSurveyDocumentHtml(html);
    const sections = result.draft.sections;
    const questions = sections.flatMap((section) => section.questions);

    expect(sections).toHaveLength(6);
    expect(questions).toHaveLength(28);

    expect(questions[6]).toMatchObject({
      type: "MULTIPLE_CHOICE",
      maxSelections: 5,
    });
    expect(questions[6]?.options).toHaveLength(13);

    expect(questions[7]).toMatchObject({
      type: "MULTIPLE_CHOICE_GRID",
      settings: {
        rows: ["Diesel", "Lubrificantes", "Fertilizantes", "Químicos Industriais"],
        columns: ["Baixo", "Moderado", "Alto", "Muito alto", "Não sei avaliar"],
        selectionMode: "SINGLE",
      },
    });

    expect(questions[15]).toMatchObject({
      type: "MULTIPLE_CHOICE",
      maxSelections: 5,
    });
    expect(questions[15]?.options).toHaveLength(14);

    expect([8, 9, 10, 11, 27].every(
      (index) => questions[index]?.required === false
    )).toBe(true);

    expect(questions.filter((question) => question.required === false))
      .toHaveLength(5);

    expect(questions.every(
      (question, index) =>
        [8, 9, 10, 11, 27].includes(index) || question.required === true
    )).toBe(true);

    console.log("Perguntas:", questions.length);
    console.log("Seções:", sections.length);
    console.log("Alternativas Q7:", questions[6]?.options?.length);
    console.log("Alternativas Q16:", questions[15]?.options?.length);
    console.log("Linhas Q8:", questions[7]?.settings?.rows.length);
    console.log("Colunas Q8:", questions[7]?.settings?.columns.length);
    console.log("Avisos:", result.warnings);
  });
});
