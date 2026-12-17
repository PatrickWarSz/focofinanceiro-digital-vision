import { supabase as supabaseClient } from "@/lib/supabase";
import { inicioDoProximoMes, mapCompromisso, type Compromisso } from "./compromissos";

if (!supabaseClient) {
  throw new Error("Supabase não configurado — verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.");
}
const supabase = supabaseClient;

/**
 * Compromissos de um mês ("AAAA-MM"). O RLS já limita ao workspace do usuário.
 * Se a tabela ainda não existir (migração não aplicada) ou der erro, devolve
 * lista vazia: o calendário continua funcionando com recorrências e dívidas.
 */
export async function listarCompromissosDoMes(periodo: string): Promise<Compromisso[]> {
  const { data, error } = await supabase
    .from("finan_compromissos")
    .select("id, tipo, nome, valor, data, status, observacao")
    .gte("data", `${periodo}-01`)
    .lt("data", inicioDoProximoMes(periodo))
    .neq("status", "cancelado")
    .order("data", { ascending: true });
  if (error) {
    console.warn("[compromissos] não consegui carregar", error.message);
    return [];
  }
  return (data ?? []).map((r) => mapCompromisso(r as Record<string, unknown>));
}
