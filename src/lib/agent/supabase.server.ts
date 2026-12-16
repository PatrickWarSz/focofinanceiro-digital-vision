import process from "node:process";
import { createClient } from "@supabase/supabase-js";
import type { AgentDeps } from "./core";

// Servidor da API de agentes. Usa só a chave ANON (a mesma do app): todo acesso
// aos dados passa pelas funções finan_agent_* do banco, que validam a chave do
// agente. Não há service_role aqui de propósito.
export function createAgentDeps(): AgentDeps {
  const url = process.env.VITE_SUPABASE_URL ?? (import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const anon = process.env.VITE_SUPABASE_ANON_KEY ?? (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);
  if (!url || !anon) throw new Error("Supabase não configurado no servidor (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).");

  const client = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return {
    rpc: async (fn, args) => {
      const { data, error } = await client.rpc(fn, args);
      return { data, error: error ? { code: error.code, message: error.message } : null };
    },
  };
}
