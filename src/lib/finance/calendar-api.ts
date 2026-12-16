import { supabase } from "@/lib/supabase";
import { getMyWorkspaceId } from "./api";
import { calendarMonthRange, commitmentBills, type Compromisso } from "./calendar";

export async function loadCalendarCommitments(userId: string, year: number, monthIndex: number) {
  if (!supabase) throw new Error("Não foi possível conectar à sua conta.");
  const { data: session } = await supabase.auth.getSession();
  if (session.session?.user.id !== userId) throw new Error("Sua sessão mudou. Atualize o calendário.");
  const workspaceId = await getMyWorkspaceId();
  if (!workspaceId) throw new Error("Não foi possível identificar sua conta.");
  const { start, end } = calendarMonthRange(year, monthIndex);
  const { data, error } = await supabase.from("finan_compromissos")
    .select("id, workspace_id, tipo, nome, valor, data, status, observacao")
    .eq("workspace_id", workspaceId).gte("data", start).lt("data", end).order("data");
  if (error) throw new Error("Não foi possível carregar os compromissos. Tente novamente.");
  return commitmentBills((data ?? []) as Compromisso[], workspaceId, year, monthIndex);
}