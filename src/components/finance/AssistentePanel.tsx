import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Sparkles, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { conexaoDoAssistente, historicoDoAssistente, textoDaAcao, estadoDoDindin } from "@/lib/finance/assistente";
import { useFinance } from "@/lib/finance/store";
import { Dindin } from "./Dindin";
import { dataHora, tempoRelativo } from "@/lib/finance/integracoes";
import { AvisoChaveNova, ConectarAssistente, type IntegracoesViewProps } from "./IntegracoesPanel";
import { useIntegracoes } from "./useIntegracoes";

export interface AssistenteViewProps {
  origin: string;
  chaves: IntegracoesViewProps["chaves"];
  atividade: IntegracoesViewProps["atividade"];
  erro: string | null;
  chaveNova: IntegracoesViewProps["chaveNova"];
  agora?: Date;
  metaBatida?: boolean;
  onConectar: IntegracoesViewProps["onConectar"];
  onRevogar: (id: string) => Promise<void>;
  onFecharChaveNova: () => void;
  onCopiar: IntegracoesViewProps["onCopiar"];
}

/** Área do assistente conectado. Funciona por completo sem assistente: aí ela só convida a conectar. */
export function AssistenteView({
  origin,
  chaves,
  atividade,
  erro,
  chaveNova,
  agora,
  metaBatida,
  onConectar,
  onRevogar,
  onFecharChaveNova,
  onCopiar,
}: AssistenteViewProps) {
  const [desconectando, setDesconectando] = useState(false);
  const [mostrarConsultas, setMostrarConsultas] = useState(false);
  const conexao = conexaoDoAssistente(chaves, agora);
  const conectado = conexao.estado !== "nao_conectado";
  const historico = historicoDoAssistente(atividade, { mostrarConsultas });

  return (
    <div className="space-y-6">
      {erro && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {erro}
        </p>
      )}

      <Dindin estado={estadoDoDindin(atividade, { conectado, metaBatida, agora })} />

      {/* Estado da conexão */}
      <section aria-labelledby="assistente-estado" className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "grid size-11 shrink-0 place-items-center rounded-full",
              conexao.estado === "conectado" && "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
              conexao.estado === "aguardando_uso" && "bg-amber-500/15 text-amber-700 dark:text-amber-300",
              conexao.estado === "nao_conectado" && "bg-muted text-muted-foreground",
            )}
          >
            {conexao.estado === "conectado" ? <CheckCircle2 className="size-5" aria-hidden /> : <Sparkles className="size-5" aria-hidden />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="assistente-estado" className="text-lg font-semibold">
              {conexao.titulo}
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">{conexao.detalhe}</p>
            {conexao.desde && (
              <p className="mt-1 text-xs text-muted-foreground">Conectado desde {dataHora(conexao.desde)}.</p>
            )}
            {conexao.outrasChaves > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                Há mais {conexao.outrasChaves} {conexao.outrasChaves === 1 ? "chave ativa" : "chaves ativas"}. Veja em{" "}
                <Link to="/configuracoes" className="text-primary underline-offset-2 hover:underline">
                  Configurações
                </Link>
                .
              </p>
            )}
          </div>
        </div>

        {conectado && conexao.chave && (
          <div className="mt-4 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              className="h-12 w-full gap-2 text-base text-destructive hover:text-destructive sm:w-auto"
              onClick={() => setDesconectando(true)}
            >
              <Unplug className="size-4" aria-hidden /> Desconectar meu assistente
            </Button>
          </div>
        )}

        {!conectado && (
          <p className="mt-4 rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
            Você não precisa de assistente para usar o FocoFinanceiro: dá para lançar tudo aqui mesmo, pelo botão
            “Novo lançamento”. O assistente é só um jeito mais rápido.
          </p>
        )}
      </section>

      {/* Chave recém-criada: aparece uma vez, fora do texto copiável */}
      {chaveNova && <AvisoChaveNova chaveNova={chaveNova} onFechar={onFecharChaveNova} onCopiar={onCopiar} />}

      {/* Convite para conectar (mesmo fluxo e mesma lógica do botão da aba Integrações) */}
      {!conectado || chaveNova ? (
        <ConectarAssistente
          origin={origin}
          conectado={conectado}
          mostrarTexto={conectado || Boolean(chaveNova)}
          onConectar={onConectar}
          onCopiar={onCopiar}
        />
      ) : (
        <details className="rounded-lg border border-border bg-muted/20 p-4">
          <summary className="cursor-pointer select-none text-sm font-medium text-muted-foreground">
            Conectar outro assistente ou trocar a chave
          </summary>
          <div className="mt-4">
            <ConectarAssistente origin={origin} conectado mostrarTexto onConectar={onConectar} onCopiar={onCopiar} />
          </div>
        </details>
      )}

      {/* Histórico de ações */}
      <section aria-labelledby="assistente-historico" className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="assistente-historico" className="text-base font-semibold">
            O que seu assistente fez
          </h2>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              className="size-4"
              checked={mostrarConsultas}
              onChange={(e) => setMostrarConsultas(e.target.checked)}
            />
            Mostrar também consultas
          </label>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          O que ele lança aparece na lista do mês com o selo “via assistente”.
        </p>

        {atividade === null ? (
          <p className="mt-4 text-sm text-muted-foreground">Carregando…</p>
        ) : historico.length === 0 ? (
          <p className="mt-4 rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            Nada ainda. Quando o seu assistente lançar ou mudar algo, aparece aqui.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {historico.map((a) => {
              const t = textoDaAcao(a);
              return (
                <li key={a.id} className="flex items-start gap-3 py-2.5">
                  {a.status === "ok" ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Deu certo" />
                  ) : (
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Não deu certo" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm">{t.titulo}</div>
                    {t.detalhe && <div className="text-xs text-muted-foreground">{t.detalhe}</div>}
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground" title={dataHora(a.criadoEm)}>
                    {tempoRelativo(a.criadoEm, agora)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <AlertDialog open={desconectando} onOpenChange={setDesconectando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar seu assistente?</AlertDialogTitle>
            <AlertDialogDescription>
              Ele deixa de conseguir consultar e lançar na hora. Tudo o que ele já lançou continua aqui. Você pode
              conectar de novo quando quiser.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => conexao.chave && onRevogar(conexao.chave.id)}
            >
              Desconectar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function AssistentePanel() {
  const i = useIntegracoes(40);
  const { state } = useFinance();
  const { carregar } = i;
  // Atualiza a atividade enquanto a aba está visível, para o Dindin mudar de estado.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") carregar();
    }, 30_000);
    return () => clearInterval(t);
  }, [carregar]);
  return (
    <AssistenteView
      origin={i.origin}
      chaves={i.chaves}
      atividade={i.atividade}
      erro={i.erro}
      metaBatida={state.metas.some((m) => m.alvo > 0 && m.guardado >= m.alvo)}
      chaveNova={i.chaveNova}
      onConectar={i.onConectar}
      onRevogar={i.onRevogar}
      onFecharChaveNova={i.fecharChaveNova}
      onCopiar={i.onCopiar}
    />
  );
}
