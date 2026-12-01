import { describe, expect, it } from "vitest";
import { diagnoseActionOpportunities } from "@/lib/services/action-plan-diagnosis";

describe("diagnoseActionOpportunities", () => {
  it("identifica detratores NPS", () => {
    const result = diagnoseActionOpportunities([
      {
        id: "answer-1",
        responseId: "response-1",
        value: 2,
        question: { text: "Recomendaria?", type: "NPS" }
      }
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].key).toBe("nps-detractors");
    expect(result[0].priority).toBe("MEDIUM");
    expect(result[0].responseCount).toBe(1);
  });

  it("identifica comentário negativo mesmo com NPS alto", () => {
    const result = diagnoseActionOpportunities([
      {
        id: "answer-1",
        responseId: "response-1",
        value: 10,
        question: { text: "Nota", type: "NPS" }
      },
      {
        id: "answer-2",
        responseId: "response-1",
        value: "O sistema apresenta erro e demora muito.",
        question: { text: "Comentário", type: "TEXT_LONG" }
      }
    ]);

    expect(result.some((item) => item.key === "theme-sistema")).toBe(true);
    expect(result.some((item) => item.key === "theme-prazos")).toBe(true);
    expect(result.some((item) => item.key === "nps-detractors")).toBe(false);
  });

  it("conta uma resposta apenas uma vez por oportunidade", () => {
    const result = diagnoseActionOpportunities([
      {
        id: "answer-1",
        responseId: "response-1",
        value: "O atendimento demorou e ninguém respondeu.",
        question: { text: "Comentário", type: "TEXT" }
      },
      {
        id: "answer-2",
        responseId: "response-1",
        value: "O atendimento foi demorado.",
        question: { text: "Outro comentário", type: "TEXT_LONG" }
      }
    ]);

    const atendimento = result.find((item) => item.key === "theme-atendimento");
    const prazos = result.find((item) => item.key === "theme-prazos");

    expect(atendimento?.responseCount).toBe(1);
    expect(prazos?.responseCount).toBe(1);
    expect(atendimento?.answerIds).toHaveLength(2);
  });

  it("identifica CSAT abaixo de 75% da escala", () => {
    const result = diagnoseActionOpportunities([
      {
        id: "answer-1",
        responseId: "response-1",
        value: 2,
        question: { text: "Satisfação", type: "CSAT", minValue: 1, maxValue: 5 }
      }
    ]);

    expect(result[0].key).toBe("csat-low");
  });

  it("ignora valores inválidos e não classifica CES sem regra de direção", () => {
    const result = diagnoseActionOpportunities([
      {
        id: "answer-1",
        responseId: "response-1",
        value: 11,
        question: { text: "Nota", type: "NPS" }
      },
      {
        id: "answer-2",
        responseId: "response-2",
        value: 0,
        question: { text: "Esforço", type: "CES", minValue: 1, maxValue: 5 }
      }
    ]);

    expect(result).toHaveLength(0);
  });

  it("normaliza acentos nos comentários", () => {
    const result = diagnoseActionOpportunities([
      {
        id: "answer-1",
        responseId: "response-1",
        value: "Tive dificuldade para acessar a plataforma.",
        question: { text: "Comentário", type: "TEXT" }
      }
    ]);

    expect(result.some((item) => item.key === "theme-processo")).toBe(true);
  });
});

  it("ignora comentários positivos e neutros", () => {
    const result = diagnoseActionOpportunities([
      {
        id: "answer-1",
        responseId: "response-1",
        value: "O sistema funciona muito bem e o atendimento foi excelente.",
        question: { text: "Comentário", type: "TEXT" }
      }
    ]);

    expect(result).toHaveLength(0);
  });

  it("ignora problemas negados pelo cliente", () => {
    const result = diagnoseActionOpportunities([
      {
        id: "answer-1",
        responseId: "response-1",
        value: "Não tive dificuldade e não tive problema com o sistema.",
        question: { text: "Comentário", type: "TEXT" }
      }
    ]);

    expect(result).toHaveLength(0);
  });
