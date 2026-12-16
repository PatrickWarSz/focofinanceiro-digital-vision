import { beforeEach, expect, mock, test } from "bun:test";

const filters: Array<[string, unknown, unknown?]> = [];
let workspace: string | null = "workspace-atual";
let sessionUser = "usuario-logado";
let failure = false;
const query = {
  select: (fields: string) => { filters.push(["select", fields]); return query; },
  eq: (field: string, value: string) => { filters.push(["eq", field, value]); return query; },
  gte: (field: string, value: string) => { filters.push(["gte", field, value]); return query; },
  lt: (field: string, value: string) => { filters.push(["lt", field, value]); return query; },
  order: async (field: string) => { filters.push(["order", field]); return { data: [], error: failure ? { message: "falha" } : null }; },
};
mock.module("../src/lib/supabase", () => ({ supabase: {
  auth: { getSession: async () => ({ data: { session: { user: { id: sessionUser } } } }) },
  from: (table: string) => { filters.push(["from", table]); return query; },
} }));
mock.module("../src/lib/finance/api", () => ({ getMyWorkspaceId: async () => workspace }));
const { loadCalendarCommitments } = await import("../src/lib/finance/calendar-api");

beforeEach(() => { filters.length = 0; workspace = "workspace-atual"; sessionUser = "usuario-logado"; failure = false; });
test("consulta somente a tabela de compromissos pelo workspace logado e intervalo do mês", async () => {
  await loadCalendarCommitments("usuario-logado", 2026, 11);
  expect(filters).toContainEqual(["from", "finan_compromissos"]);
  expect(filters).toContainEqual(["eq", "workspace_id", "workspace-atual"]);
  expect(filters).toContainEqual(["gte", "data", "2026-12-01"]);
  expect(filters).toContainEqual(["lt", "data", "2027-01-01"]);
});
test("não consulta dados sem workspace", async () => {
  workspace = null;
  await expect(loadCalendarCommitments("usuario-logado", 2026, 11)).rejects.toThrow("identificar sua conta");
  expect(filters).toEqual([]);
});
test("troca de usuário não reaproveita a consulta da sessão anterior", async () => {
  sessionUser = "outro-usuario";
  await expect(loadCalendarCommitments("usuario-logado", 2026, 11)).rejects.toThrow("Sua sessão mudou");
  expect(filters).toEqual([]);
});
test("falha de leitura não é apresentada como lista vazia", async () => {
  failure = true;
  await expect(loadCalendarCommitments("usuario-logado", 2026, 11)).rejects.toThrow("carregar os compromissos");
});