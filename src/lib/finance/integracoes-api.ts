import { supabase as supabaseClient } from "@/lib/supabase";
import {
  mapAtividade,
  mapChave,
  mensagemErroChave,
  type AtividadeAgente,
  type ChaveAgente,
} from "./integracoes";

// Mesmo guard do api.ts: se as variáveis do Supabase faltarem, falha de forma clara.
if (!supabaseClient) {
  throw new Error("Supabase não configurado — verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.");
}
const supabase = supabaseClient;

// Chamadas da tela de Integrações. Tudo passa por funções do banco que só
// enxergam o workspace do usuário logado (finan_agent_*, ver db/20261217).

export interface ChaveNova {
  id: string;
  nome: string;
  chave: string;
  prefixo: string;
  escopos: string[];
}

export async function listarChaves(): Promise<ChaveAgente[]> {
  const { data, error } = await supabase.rpc("finan_agent_listar_chaves");
  if (error) throw new Error(mensagemErroChave(error));
  return ((data as unknown[]) ?? []).map((r) => mapChave(r as Record<string, unknown>));
}

export async function gerarChave(nome: string, podeLancar: boolean): Promise<ChaveNova> {
  const { data, error } = await supabase.rpc("finan_agent_nova_chave", {
    p_nome: nome,
    p_escopos: podeLancar ? ["read", "write"] : ["read"],
  });
  if (error) throw new Error(mensagemErroChave(error));
  return data as ChaveNova;
}

export async function revogarChave(id: string): Promise<void> {
  const { data, error } = await supabase.rpc("finan_agent_revogar_minha_chave", { p_id: id });
  if (error) throw new Error(mensagemErroChave(error));
  if ((data as { ok?: boolean } | null)?.ok === false) throw new Error("Chave não encontrada.");
}

export async function listarAtividade(limite = 15): Promise<AtividadeAgente[]> {
  const { data, error } = await supabase.rpc("finan_agent_atividade", { p_limite: limite });
  if (error) throw new Error(mensagemErroChave(error));
  return ((data as unknown[]) ?? []).map((r) => mapAtividade(r as Record<string, unknown>));
}
