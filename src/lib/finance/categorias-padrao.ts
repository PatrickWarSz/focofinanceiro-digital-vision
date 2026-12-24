import { norm } from "../agent/resolve";
import type { Category } from "./types";

// Categorias padrão do FocoFinanceiro: a SEMENTE (nasce com a conta) e o CATÁLOGO OPCIONAL
// (o usuário ou o assistente adiciona quando precisar). Sem nenhuma duplicidade de nome-base.
// A mesma lista está em db/20261223_categorias_tela_semente.sql (há teste de paridade).

export type GrupoSemente = Category["grupo"];

export const SEMENTE: Record<GrupoSemente, string[]> = {
  entrada: ["Salário", "Prestação de serviço", "Extra"],
  essencial: [
    "Aluguel",
    "Luz",
    "Água",
    "Internet",
    "Telefone / Celular",
    "Mercado",
    "Saúde",
    "Combustível",
    "Transporte",
    "Higiene e limpeza",
  ],
  nao_essencial: [
    "Lazer",
    "Streaming",
    "Delivery",
    "Compras",
    "Roupas",
    "Viagens e passeios",
    "Academia / Esportes",
    "Assinaturas e apps",
    "Presentes",
  ],
  pagamento: ["Pix", "Dinheiro", "Boleto", "Débito"],
  contribuicao: ["Reserva de Emergência", "Investimentos"],
};

/** Legítimas mas de nicho: ficam fora da semente e entram só quando a pessoa precisa. */
export const CATALOGO_OPCIONAL: Record<"entrada" | "essencial" | "nao_essencial", string[]> = {
  entrada: [],
  essencial: [
    "Condomínio",
    "IPTU",
    "Gás",
    "Prestação da casa (financiamento)",
    "Manutenção da casa",
    "Plano de saúde",
    "Odontologia",
    "Seguro carro",
    "IPVA / Licenciamento",
    "Faculdade",
    "Escola",
    "Creche / Babá",
    "Pensão / Ajuda familiar",
    "Impostos e taxas",
    "Seguro de vida",
    "Previdência / INSS",
    "Parcelas de dívidas e empréstimos",
  ],
  nao_essencial: [
    "Calçados",
    "Maquiagens",
    "Acessórios",
    "Livros",
    "Cursos",
    "Manutenção do carro",
    "Doações",
    "Eletrônicos",
    "Decoração pra casa",
    "Uber / Táxi",
    "Ingressos para eventos",
    "Pessoal (salão, manicure, skin care)",
    "Bares e happy hour",
    "Cafeteria / Lanches fora",
    "Jogos e hobbies",
    "Pets (petiscos, banho e tosa)",
    "Bebidas e cigarro",
    "Festas e comemorações",
  ],
};

/** O banco (finan_seed_categorias_padrao) já criava este tanto; a semente enxuta o substitui. */
export const TAMANHO_SEMENTE_ANTIGA_DO_BANCO = 18;

/** Nome sem acento, sem caixa e sem o texto entre parênteses: a mesma chave de duplicidade da API. */
export const nomeBase = (nome: string) => norm(nome.replace(/\(.*?\)/g, " "));

export interface ItemCatalogo {
  nome: string;
  grupo: "entrada" | "essencial" | "nao_essencial";
}

/** Itens do catálogo opcional que ainda NÃO existem na conta (por nome-base, no mesmo grupo). */
export function catalogoDisponivel(categorias: Pick<Category, "nome" | "grupo">[]): ItemCatalogo[] {
  const existentes = new Set(categorias.map((c) => `${c.grupo}|${nomeBase(c.nome)}`));
  const out: ItemCatalogo[] = [];
  for (const grupo of ["essencial", "nao_essencial", "entrada"] as const) {
    for (const nome of CATALOGO_OPCIONAL[grupo]) {
      if (!existentes.has(`${grupo}|${nomeBase(nome)}`)) out.push({ nome, grupo });
    }
  }
  return out;
}

/** Nomes da semente (de um grupo) que ainda não existem na conta (por nome-base). */
export function sementeFaltante(grupo: GrupoSemente, categorias: Pick<Category, "nome" | "grupo">[]): string[] {
  const existentes = new Set(categorias.filter((c) => c.grupo === grupo).map((c) => nomeBase(c.nome)));
  return SEMENTE[grupo].filter((n) => !existentes.has(nomeBase(n)));
}
