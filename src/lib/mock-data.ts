export type CompanyKey = "all" | "evolutionsoft" | "evolutionmkt";

export const companies = [
  { key: "evolutionsoft" as const, name: "EvolutionSoft", short: "ES", color: "#635bdb" },
  { key: "evolutionmkt" as const, name: "Evolution MKT", short: "MKT", color: "#0e9f8a" },
];

export const metrics = {
  all: { nps: 62, csat: 4.6, responses: 128, responseRate: 74, trend: "+8 pts" },
  evolutionsoft: { nps: 58, csat: 4.5, responses: 84, responseRate: 71, trend: "+6 pts" },
  evolutionmkt: { nps: 70, csat: 4.8, responses: 44, responseRate: 81, trend: "+11 pts" },
};

export const monthlyNps = [
  { month: "Jun", evolutionsoft: 42, evolutionmkt: 48 },
  { month: "Jul", evolutionsoft: 46, evolutionmkt: 55 },
  { month: "Ago", evolutionsoft: 49, evolutionmkt: 58 },
  { month: "Set", evolutionsoft: 51, evolutionmkt: 61 },
  { month: "Out", evolutionsoft: 54, evolutionmkt: 66 },
  { month: "Nov", evolutionsoft: 58, evolutionmkt: 70 },
];

export const recentResponses = [
  { client: "GDBR", company: "EvolutionSoft", service: "Sistema de gestão", score: 9, status: "Promotor", date: "25/11/2026" },
  { client: "Grupo Horizonte", company: "Evolution MKT", service: "Marketing digital", score: 10, status: "Promotor", date: "24/11/2026" },
  { client: "Calegari", company: "EvolutionSoft", service: "Portal imobiliário", score: 6, status: "Detrator", date: "22/11/2026" },
  { client: "Nova Vida", company: "EvolutionSoft", service: "Integração", score: 8, status: "Neutro", date: "21/11/2026" },
];

export const actionItems = [
  { title: "Revisar tempo de retorno das solicitações", client: "Calegari", company: "EvolutionSoft", owner: "Customer Success", priority: "Alta", status: "Em andamento" },
  { title: "Apresentar relatório de performance mensal", client: "Grupo Horizonte", company: "Evolution MKT", owner: "Marketing", priority: "Média", status: "Pendente" },
  { title: "Validar melhorias na integração", client: "GDBR", company: "EvolutionSoft", owner: "Produto", priority: "Alta", status: "Concluído" },
];
