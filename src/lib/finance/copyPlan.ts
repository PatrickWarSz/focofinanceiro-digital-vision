import type { Category, MonthData } from "./types";

export type EstimateGroup = "entradas" | "essenciais" | "naoEssenciais";
export type EstimateGroups = Pick<MonthData, EstimateGroup>;

export interface EstimateChange {
  grupo: EstimateGroup;
  categoriaId: string;
  estimado: number;
}

export interface CopiedPlan {
  month: MonthData;
  changes: EstimateChange[];
  /** Quantidade de categorias com uma estimativa maior que zero na origem. */
  copiedCount: number;
}

const GROUP_CATEGORY: Record<EstimateGroup, Category["grupo"]> = {
  entradas: "entrada",
  essenciais: "essencial",
  naoEssenciais: "nao_essencial",
};

/**
 * Replica somente o planejamento. Movimentações, faturas pagas, aportes e notas
 * do mês de destino permanecem intactos. Categorias sem valor na origem ficam
 * zeradas, para que o destino represente exatamente o plano copiado.
 */
export function buildCopiedPlan(
  current: MonthData,
  previous: EstimateGroups,
  categories: Category[],
): CopiedPlan {
  const month: MonthData = { ...current };
  const changes: EstimateChange[] = [];
  let copiedCount = 0;

  for (const grupo of ["entradas", "essenciais", "naoEssenciais"] as const) {
    const previousByCategory = new Map(
      previous[grupo].map((row) => [row.categoriaId, row.estimado]),
    );
    const currentByCategory = new Map(
      current[grupo].map((row) => [row.categoriaId, row.estimado]),
    );
    const rows = categories
      .filter((category) => category.grupo === GROUP_CATEGORY[grupo])
      .map((category) => ({
        categoriaId: category.id,
        estimado: previousByCategory.get(category.id) ?? 0,
      }));

    month[grupo] = rows;
    for (const row of rows) {
      if (row.estimado > 0) copiedCount += 1;
      if ((currentByCategory.get(row.categoriaId) ?? 0) !== row.estimado) {
        changes.push({ grupo, categoriaId: row.categoriaId, estimado: row.estimado });
      }
    }
  }

  return { month, changes, copiedCount };
}
