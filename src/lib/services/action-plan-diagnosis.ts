export type DiagnosisAnswer = {
  id: string;
  responseId: string;
  value: unknown;
  question: {
    text: string;
    type: string;
    minValue?: number | null;
    maxValue?: number | null;
  };
};

export type DiagnosisOpportunity = {
  key: string;
  title: string;
  description: string;
  priority: "LOW" | "MEDIUM" | "HIGH";
  responseCount: number;
  answerCount: number;
  responseIds: string[];
  answerIds: string[];
  evidence: string[];
  recommendation: string;
};

type Theme = {
  key: string;
  title: string;
  terms: string[];
  recommendation: string;
};

const themes: Theme[] = [
  {
    key: "atendimento",
    title: "Atendimento e comunicação",
    terms: [
      "atendimento ruim", "atendimento demorado", "atendente despreparado", "demora no retorno",
      "sem retorno", "nao retornaram", "ninguem respondeu", "atendimento foi demorado",
      "falta de suporte", "mal atendido", "nao responderam"
    ],
    recommendation: "Revisar o fluxo de atendimento, os responsáveis e o prazo de retorno ao cliente."
  },
  {
    key: "prazos",
    title: "Prazos e demora",
    terms: [
      "demora", "demorado", "atraso", "atrasado",
      "prazo nao cumprido", "fora do prazo", "muito tempo",
      "demorou", "lentidao"
    ],
    recommendation: "Mapear as etapas que geram espera, identificar gargalos e definir prazos de acompanhamento."
  },
  {
    key: "sistema",
    title: "Sistema e tecnologia",
    terms: [
      "nao funciona", "nao funcionou", "erro", "falha",
      "travou", "travamento", "instabilidade", "bug",
      "nao consigo acessar", "nao abre", "fora do ar",
      "sistema lento", "plataforma lenta"
    ],
    recommendation: "Investigar os erros relatados, medir recorrência e priorizar correções que afetam a experiência."
  },
  {
    key: "processo",
    title: "Processos e burocracia",
    terms: [
      "burocracia", "complicado", "confuso", "dificuldade",
      "dificil", "muitas etapas", "processo complexo",
      "processo demorado", "excesso de etapas"
    ],
    recommendation: "Revisar a jornada e simplificar etapas que geram esforço ou dúvidas para o cliente."
  },
  {
    key: "financeiro",
    title: "Cobrança e pagamento",
    terms: [
      "cobranca indevida", "cobrado errado", "pagamento duplicado",
      "boleto errado", "faturamento incorreto", "valor indevido",
      "cobraram a mais", "erro na cobranca"
    ],
    recommendation: "Revisar o processo financeiro e validar clareza, prazos e consistência das cobranças."
  },
  {
    key: "qualidade",
    title: "Qualidade do produto ou serviço",
    terms: [
      "ruim", "pessimo", "insatisfeito", "insatisfacao",
      "nao gostei", "decepcionado", "baixa qualidade",
      "problema", "nao atendeu as expectativas"
    ],
    recommendation: "Investigar a causa da insatisfação e validar quais entregas ou características precisam melhorar."
  }
];

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function numericValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isTextQuestion(type: string): boolean {
  return ["TEXT", "TEXT_SHORT", "TEXT_LONG"].includes(type);
}

function isNegatedMatch(comment: string, term: string): boolean {
  const index = comment.indexOf(term);
  if (index < 0) return false;

  const prefix = comment.slice(Math.max(0, index - 24), index).trim();

  return /(?:nao tive|nao tenho|sem|nunca tive|nunca houve)\s*$/.test(prefix);
}

function priorityFor(count: number, severe: boolean): "LOW" | "MEDIUM" | "HIGH" {
  if (count >= 5 || (count >= 3 && severe)) return "HIGH";
  if (count >= 2 || severe) return "MEDIUM";
  return "LOW";
}

export function diagnoseActionOpportunities(
  answers: DiagnosisAnswer[]
): DiagnosisOpportunity[] {
  const groups = new Map<string, {
    title: string;
    description: string;
    recommendation: string;
    responseIds: Set<string>;
    answerIds: Set<string>;
    evidence: Set<string>;
    severe: boolean;
  }>();

  function addEvidence(
    key: string,
    title: string,
    description: string,
    recommendation: string,
    answer: DiagnosisAnswer,
    evidence: string,
    severe: boolean
  ) {
    const group = groups.get(key) ?? {
      title,
      description,
      recommendation,
      responseIds: new Set<string>(),
      answerIds: new Set<string>(),
      evidence: new Set<string>(),
      severe: false
    };

    group.responseIds.add(answer.responseId);
    group.answerIds.add(answer.id);
    group.evidence.add(evidence);
    group.severe = group.severe || severe;
    groups.set(key, group);
  }

  for (const answer of answers) {
    const type = answer.question.type;
    const value = numericValue(answer.value);

    if (type === "NPS" && value !== null && Number.isInteger(value) && value >= 0 && value <= 6) {
      addEvidence(
        "nps-detractors",
        "Experiência de clientes detratores",
        "Respostas NPS entre 0 e 6 indicam detratores.",
        "Realizar contato de recuperação, entender o motivo da nota e registrar a causa antes de definir a ação.",
        answer,
        `NPS ${value}/10`,
        value <= 3
      );
    }

    if (type === "CSAT" && value !== null) {
      const min = answer.question.minValue;
      const max = answer.question.maxValue;

      if (
        typeof min === "number" &&
        typeof max === "number" &&
        Number.isFinite(min) &&
        Number.isFinite(max) &&
        min < max &&
        value >= min &&
        value <= max &&
        value < min + (max - min) * 0.75
      ) {
        addEvidence(
          "csat-low",
          "Satisfação abaixo do esperado",
          "Respostas CSAT abaixo de 75% da escala configurada.",
          "Investigar os pontos de insatisfação e identificar qual etapa da experiência precisa de correção.",
          answer,
          `CSAT ${value} (escala ${min}–${max})`,
          value <= min + (max - min) * 0.25
        );
      }
    }

    if (!isTextQuestion(type) || typeof answer.value !== "string") continue;

    const comment = answer.value.trim();
    if (comment.length < 3) continue;

    const normalizedComment = normalize(comment);

    for (const theme of themes) {
      const matchedTerm = theme.terms
        .map(normalize)
        .find((term) =>
          normalizedComment.includes(term) &&
          !isNegatedMatch(normalizedComment, term)
        );

      if (matchedTerm) {
        addEvidence(
          `theme-${theme.key}`,
          theme.title,
          `Comentários apresentam sinais de insatisfação relacionados a ${theme.title.toLowerCase()}.`,
          theme.recommendation,
          answer,
          comment.slice(0, 500),
          false
        );
      }
    }
  }

  return Array.from(groups.entries())
    .map(([key, group]) => ({
      key,
      title: group.title,
      description: group.description,
      priority: priorityFor(group.responseIds.size, group.severe),
      responseCount: group.responseIds.size,
      answerCount: group.answerIds.size,
      responseIds: Array.from(group.responseIds),
      answerIds: Array.from(group.answerIds),
      evidence: Array.from(group.evidence).slice(0, 10),
      recommendation: group.recommendation
    }))
    .sort((a, b) =>
      b.responseCount - a.responseCount ||
      (b.priority === "HIGH" ? 1 : 0) - (a.priority === "HIGH" ? 1 : 0)
    );
}

