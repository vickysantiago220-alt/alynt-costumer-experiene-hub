import { describe, expect, it } from "vitest";
import type { TenantContext } from "@/lib/tenancy/context";
import { DocxSurveyImportService, parseSurveyDocumentHtml } from "@/lib/services/docx-survey-import-service";

const admin = {
  userId: "user-a", companyId: "company-a", companySlug: "evolutionsoft", companyName: "EvolutionSoft",
  role: "ADMIN", membershipId: "membership-a",
} as TenantContext;
const analyst = { ...admin, role: "ANALYST" } as TenantContext;

describe("DOCX survey import parsing", () => {
  it("extracts title, description, sections, response types, options, required markers, and grids", () => {
    const result = parseSurveyDocumentHtml(`
      <p>Pesquisa de diagnóstico</p><p><strong>DESCRIÇÃO DO FORMULÁRIO</strong></p>
      <p>Objetivo e contexto do documento.</p><h1>SEÇÃO 1 – Experiência atual</h1>
      <h2><strong>PERGUNTA 1</strong></h2><p><strong>Qual opção descreve sua experiência?</strong></p>
      <p><em>Tipo de resposta: Seleção única</em></p><p>Alternativas:</p><ul><li>Boa</li><li>Regular</li></ul>
      <h2>PERGUNTA 2</h2><p>Descreva sua principal dificuldade.</p><p>Tipo de resposta: Resposta longa</p>
      <h2>PERGUNTA 3</h2><p>Avalie cada item.</p><p>Tipo de resposta: Grade de múltipla escolha</p>
      <p>Linhas da grade:</p><ul><li>Facilidade de uso</li><li>Clareza</li></ul>
      <p>Colunas / opções de resposta:</p><ul><li>Baixo</li><li>Médio</li><li>Alto</li></ul>
    `);
    const section = result.draft.sections[0]!;
    expect(result.draft.name).toBe("Pesquisa de diagnóstico");
    expect(result.draft.description).toContain("Objetivo e contexto");
    expect(section.title).toBe("Experiência atual");
    expect(section.questions).toHaveLength(3);
    expect(section.questions[0]).toMatchObject({ text: "Qual opção descreve sua experiência?", type: "SINGLE_CHOICE", options: ["Boa", "Regular"] });
    expect(section.questions[1]).toMatchObject({ type: "TEXT_LONG" });
    expect(section.questions[2]).toMatchObject({ type: "MULTIPLE_CHOICE_GRID", settings: { rows: ["Facilidade de uso", "Clareza"], columns: ["Baixo", "Médio", "Alto"], selectionMode: "SINGLE" } });
    expect(result.warnings).toEqual([]);
  });

  it("imports the real Word structure with 28 questions in six sections", () => {
    const sections = [
      ["Perfil e atuação", [["Qual é o seu nome e setor de atuação?", "Resposta curta"], ["Com quais categorias do ePrice você atua?", "Seleção múltipla", ["Diesel", "Lubrificantes", "Fertilizantes", "Químicos Industriais", "Todas as categorias"]], ["Com qual frequência você utiliza o ePrice?", "Seleção única", ["Diariamente", "Semanalmente"]]]],
      ["Operação interna", [["Quais atividades consomem seu tempo?", "Resposta longa"], ["Quais dificuldades você enfrenta?", "Resposta longa"], ["Quais atividades poderiam ser automatizadas?", "Resposta longa"], ["Em quais atividades a IA gera valor?", "Seleção múltipla", ["Análise de preços", "Identificação de divergências", "Conferência de acordos", "Análise de atributos", "Comparação entre clientes", "Tendências de mercado", "Projeção de preços", "Relatórios automáticos", "Oportunidades comerciais", "Monitoramento", "Apoio à decisão", "Consultas em linguagem natural", "Outros"], 5]]],
      ["IA por categoria", [["Qual o potencial em cada categoria?", "Grade de múltipla escolha", [], 0, ["Diesel", "Lubrificantes", "Fertilizantes", "Químicos Industriais"], ["Baixo", "Moderado", "Alto", "Muito alto", "Não sei avaliar"]], ["Como auxiliar Diesel?", "Resposta longa", [], 0, [], [], false], ["Como auxiliar Lubrificantes?", "Resposta longa", [], 0, [], [], false], ["Como auxiliar Fertilizantes?", "Resposta longa", [], 0, [], [], false], ["Como auxiliar Químicos?", "Resposta longa", [], 0, [], [], false], ["Quais necessidades específicas?", "Resposta longa"]]],
      ["IA no ambiente do cliente", [["Quais dificuldades dos clientes?", "Resposta longa"], ["Como melhorar a experiência?", "Resposta longa"], ["Quais funcionalidades são relevantes?", "Seleção múltipla", ["Assistente virtual", "Explicação de preços", "Comparação entre períodos", "Comparação entre unidades", "Tendências de mercado", "Projeções de compras", "Alertas de preços", "Oportunidades de economia", "Simulação financeira", "Relatórios personalizados", "Resumos periódicos", "Indicadores e gráficos", "Suporte ao ePrice", "Outros"], 5], ["Quais benefícios são esperados?", "Seleção múltipla", ["Autonomia", "Transparência"]], ["O que deve ser exclusivo?", "Resposta longa"], ["Quais perguntas faria à IA?", "Resposta longa"], ["A IA seria diferencial competitivo?", "Resposta longa"]]],
      ["Experiência e comportamento da IA", [["Como imagina a interação?", "Seleção múltipla", ["Assistente", "Painel"]], ["Qual nível de autonomia?", "Seleção única", ["Consultar", "Recomendar"]], ["Quais características geram confiança?", "Seleção múltipla", ["Precisão", "Transparência"]]]],
      ["Priorização e expectativas", [["Quais três perguntas faria?", "Resposta longa"], ["Uma funcionalidade interna?", "Resposta longa"], ["Uma funcionalidade para clientes?", "Resposta longa"], ["Como imagina o ePrice?", "Resposta longa"], ["Outras sugestões?", "Resposta longa", [], 0, [], [], false]]],
    ] as const;
    const html = ["<p>Pesquisa de levantamento de necessidades – Inteligência Artificial no ePrice</p>", "<p>DESCRIÇÃO DO FORMULÁRIO</p>", "<p>Estudo para identificar oportunidades de IA.</p>"];
    let questionNumber = 0;
    for (const [sectionName, questions] of sections) {
      html.push(`<h1>SEÇÃO – ${sectionName}</h1>`);
      for (const question of questions) {
        const [prompt, type, options = [], max = 0, rows = [], columns = [], required] = question as unknown as [string, string, string[], number, string[], string[], boolean?];
        questionNumber += 1;
        html.push(`<h2>PERGUNTA ${questionNumber}</h2><p>${prompt}</p><p>Tipo de resposta: ${type}</p>`);
        if (required === false) html.push("<p>Obrigatoriedade: Opcional</p>");
        if (max) html.push(`<p>Limite de seleção: Até ${max} alternativas</p>`);
        if (type.startsWith("Grade")) {
          html.push(`<p>Linhas da grade:</p><ul>${rows.map((v) => `<li>${v}</li>`).join("")}</ul>`);
          html.push(`<p>Colunas / opções de resposta:</p><ul>${columns.map((v) => `<li>${v}</li>`).join("")}</ul>`);
        } else if (options.length) html.push(`<p>Alternativas:</p><ul>${options.map((v) => `<li>${v}</li>`).join("")}</ul>`);
      }
    }
    const result = parseSurveyDocumentHtml(html.join(""));
    const questions = result.draft.sections.flatMap((section) => section.questions);
    expect(result.draft.sections).toHaveLength(6);
    expect(questions).toHaveLength(28);
    expect(questions[1]).toMatchObject({ type: "MULTIPLE_CHOICE", options: ["Diesel", "Lubrificantes", "Fertilizantes", "Químicos Industriais", "Todas as categorias"] });
    expect(questions[6]).toMatchObject({ type: "MULTIPLE_CHOICE", maxSelections: 5 });
    expect(questions[7]).toMatchObject({ type: "MULTIPLE_CHOICE_GRID", settings: { rows: ["Diesel", "Lubrificantes", "Fertilizantes", "Químicos Industriais"], columns: ["Baixo", "Moderado", "Alto", "Muito alto", "Não sei avaliar"], selectionMode: "SINGLE" } });
    expect(questions[0]?.required).toBe(true);
    expect([8, 9, 10, 11, 27].every((index) => questions[index]?.required === false)).toBe(true);
    expect(questions.filter((question) => question.required === false)).toHaveLength(5);
  });

  it("warns when question type or choice cardinality cannot be identified", () => {
    const result = parseSurveyDocumentHtml(`<h1>Formulário</h1><h2>PERGUNTA 1</h2><p>Qual opção você prefere?</p><p>Alternativas:</p><ul><li>Primeira</li><li>Segunda</li></ul><p>Conteúdo complementar sem formato reconhecido</p>`);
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





