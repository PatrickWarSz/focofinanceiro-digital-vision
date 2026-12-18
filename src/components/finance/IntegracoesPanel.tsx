import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Plug,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  chavesDoAssistente,
  conectarAssistente,
  copiarParaAreaDeTransferencia,
  dataHora,
  descricaoCodigo,
  descricaoOperacao,
  enderecos,
  escoposTexto,
  statusChave,
  tempoRelativo,
  textoProntoAssistente,
  MENSAGEM_FALHA_CONECTAR,
  type AtividadeAgente,
  type ChaveAgente,
} from "@/lib/finance/integracoes";
import {
  gerarChave,
  listarAtividade,
  listarChaves,
  revogarChave,
  type ChaveNova,
} from "@/lib/finance/integracoes-api";

// ---------------------------------------------------------------------------
// Visão (sem acesso a banco): recebe tudo por props, o que facilita testar.
// ---------------------------------------------------------------------------
export interface IntegracoesViewProps {
  origin: string;
  chaves: ChaveAgente[] | null;
  atividade: AtividadeAgente[] | null;
  erro?: string | null;
  chaveNova?: ChaveNova | null;
  agora?: Date;
  onGerar: (nome: string, podeLancar: boolean) => Promise<void>;
  /** Botão "Conectar meu assistente". Com trocar=true, a chave anterior do assistente é revogada. */
  onConectar: (opcoes?: { trocar?: boolean }) => Promise<void>;
  onRevogar: (id: string) => Promise<void>;
  onFecharChaveNova: () => void;
  /** Devolve false se não conseguiu copiar; qualquer outro retorno conta como copiado. */
  onCopiar: (texto: string, rotulo: string) => void | boolean | Promise<boolean | void>;
}

function Passo({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
        {n}
      </span>
      <span className="text-sm text-foreground">{children}</span>
    </li>
  );
}

function LinhaEndereco({
  rotulo,
  valor,
  onCopiar,
}: {
  rotulo: string;
  valor: string;
  onCopiar: IntegracoesViewProps["onCopiar"];
}) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{rotulo}</div>
        <div className="truncate font-mono text-xs">{valor}</div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Copiar ${rotulo}`}
        onClick={() => onCopiar(valor, rotulo)}
      >
        <Copy className="size-4" />
      </Button>
    </div>
  );
}


function useCopiar(onCopiar: IntegracoesViewProps["onCopiar"]) {
  const [estado, setEstado] = useState<"idle" | "copiado" | "falhou">("idle");
  useEffect(() => {
    if (estado !== "copiado") return;
    const t = setTimeout(() => setEstado("idle"), 3500);
    return () => clearTimeout(t);
  }, [estado]);
  const copiar = async (texto: string, rotulo: string) => {
    try {
      const r = await onCopiar(texto, rotulo);
      setEstado(r === false ? "falhou" : "copiado");
    } catch {
      setEstado("falhou");
    }
  };
  return { estado, copiar };
}

function ConectarAssistente({
  origin,
  conectado,
  mostrarTexto,
  onConectar,
  onCopiar,
}: {
  origin: string;
  conectado: boolean;
  mostrarTexto: boolean;
  onConectar: IntegracoesViewProps["onConectar"];
  onCopiar: IntegracoesViewProps["onCopiar"];
}) {
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [trocando, setTrocando] = useState(false);
  const texto = textoProntoAssistente(origin);
  const { estado, copiar } = useCopiar(onCopiar);

  const conectar = async (trocar: boolean) => {
    setBusy(true);
    setErro(null);
    try {
      await onConectar({ trocar });
    } catch (e) {
      setErro(e instanceof Error && e.message ? e.message : MENSAGEM_FALHA_CONECTAR);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="conectar-titulo"
      className="rounded-xl border border-primary/30 bg-primary/5 p-5 sm:p-6"
    >
      <h3 id="conectar-titulo" className="flex items-center gap-2 text-xl font-semibold">
        <Sparkles className="size-5 text-primary" /> Conectar meu assistente
      </h3>
      <p className="mt-2 text-base text-foreground/90">
        Seu assistente lança seus gastos por você. Você só conversa com ele, por texto ou áudio, e os lançamentos
        aparecem aqui.
      </p>

      {!mostrarTexto && (
        <Button
          type="button"
          size="lg"
          className="mt-5 h-14 w-full text-base font-semibold sm:w-auto sm:px-10"
          onClick={() => conectar(false)}
          disabled={busy}
          aria-busy={busy}
        >
          {busy ? (
            <>
              <Loader2 className="mr-2 size-5 animate-spin" /> Conectando...
            </>
          ) : (
            "Conectar meu assistente"
          )}
        </Button>
      )}

      {erro && (
        <p role="alert" className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {erro}
        </p>
      )}

      {mostrarTexto && (
        <div className="mt-5 space-y-3">
          {conectado && (
            <p className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-4" /> Seu assistente já tem uma chave de acesso.
            </p>
          )}
          <ol className="space-y-1.5 text-sm text-foreground">
            <li>
              <strong>1.</strong> Toque em <strong>Copiar texto</strong>.
            </li>
            <li>
              <strong>2.</strong> Cole na conversa com o seu assistente.
            </li>
            <li>
              <strong>3.</strong> Quando ele pedir a chave, guarde no cofre dele (ela aparece logo abaixo).
            </li>
          </ol>
          <label htmlFor="texto-assistente" className="block text-sm font-medium">
            Texto para colar na conversa
          </label>
          <textarea
            id="texto-assistente"
            readOnly
            rows={11}
            value={texto}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full resize-y rounded-md border border-border bg-background p-3 text-sm leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button
            type="button"
            size="lg"
            className="h-14 w-full text-base font-semibold sm:w-auto sm:px-10"
            onClick={() => copiar(texto, "Texto")}
          >
            {estado === "copiado" ? (
              <>
                <Check className="mr-2 size-5" /> Texto copiado!
              </>
            ) : (
              <>
                <Copy className="mr-2 size-5" /> Copiar texto
              </>
            )}
          </Button>
          <p aria-live="polite" className="min-h-5 text-sm">
            {estado === "copiado" && (
              <span className="text-emerald-700 dark:text-emerald-400">Pronto. Agora cole na conversa com o seu assistente.</span>
            )}
            {estado === "falhou" && (
              <span className="text-destructive">
                Não consegui copiar sozinho. Toque dentro da caixa, selecione todo o texto e copie.
              </span>
            )}
          </p>

          <div className="border-t border-border/60 pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-10 text-muted-foreground"
              onClick={() => setTrocando(true)}
              disabled={busy}
            >
              <RefreshCw className="mr-1.5 size-3.5" /> Trocar a chave do meu assistente
            </Button>
            <p className="px-3 text-xs text-muted-foreground">Use se perdeu a chave ou vai conectar outro assistente.</p>
          </div>
        </div>
      )}

      <AlertDialog open={trocando} onOpenChange={setTrocando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Trocar a chave do seu assistente?</AlertDialogTitle>
            <AlertDialogDescription>
              Vamos gerar uma chave nova. A chave anterior para de funcionar na hora, e o seu assistente vai precisar
              guardar a nova no cofre dele. Os lançamentos que ele já fez continuam aqui.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => conectar(true)}>Trocar a chave</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function NovaChaveDialog({ onGerar }: { onGerar: IntegracoesViewProps["onGerar"] }) {
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("Meu assistente");
  const [podeLancar, setPodeLancar] = useState(true);
  const [busy, setBusy] = useState(false);

  const enviar = async () => {
    if (!nome.trim()) return;
    setBusy(true);
    try {
      await onGerar(nome.trim(), podeLancar);
      setAberto(false);
      setNome("Meu assistente");
      setPodeLancar(true);
    } catch {
      // o container já mostra o erro
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="mr-1.5 size-4" /> Gerar nova chave
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Gerar nova chave</DialogTitle>
          <DialogDescription>
            Cada agente deve ter a sua chave, assim você revoga uma sem afetar as outras.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="nome-chave">Nome da chave</Label>
            <Input
              id="nome-chave"
              value={nome}
              maxLength={60}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Muse no WhatsApp"
            />
          </div>
          <div className="space-y-2">
            <Label>O que esse agente pode fazer?</Label>
            <div className="flex items-start gap-2 rounded-md border border-border p-3">
              <Checkbox id="perm-ler" checked disabled />
              <label htmlFor="perm-ler" className="text-sm">
                <span className="font-medium">Consultar</span>
                <span className="block text-xs text-muted-foreground">
                  Ver planejamento, categorias, dívidas e metas.
                </span>
              </label>
            </div>
            <div className="flex items-start gap-2 rounded-md border border-border p-3">
              <Checkbox
                id="perm-lancar"
                checked={podeLancar}
                onCheckedChange={(v) => setPodeLancar(v === true)}
              />
              <label htmlFor="perm-lancar" className="text-sm">
                <span className="font-medium">Lançar e alterar</span>
                <span className="block text-xs text-muted-foreground">
                  Criar, editar e apagar lançamentos, pagar dívidas, aportar em metas e cadastrar compromissos.
                </span>
              </label>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={enviar} disabled={busy || !nome.trim()}>
            {busy ? "Gerando..." : "Gerar chave"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function IntegracoesView({
  origin,
  chaves,
  atividade,
  erro,
  chaveNova,
  agora,
  onGerar,
  onConectar,
  onRevogar,
  onFecharChaveNova,
  onCopiar,
}: IntegracoesViewProps) {
  const end = enderecos(origin);
  const conectado = chavesDoAssistente(chaves).length > 0;
  const copiarChave = useCopiar(onCopiar);
  const [revogando, setRevogando] = useState<ChaveAgente | null>(null);
  const ativas = (chaves ?? []).filter((c) => statusChave(c) === "ativa");
  const revogadas = (chaves ?? []).filter((c) => statusChave(c) === "revogada");

  return (
    <div className="space-y-8">
      {/* Bloco principal para leigos */}
      <ConectarAssistente
        origin={origin}
        conectado={conectado}
        mostrarTexto={conectado || Boolean(chaveNova)}
        onConectar={onConectar}
        onCopiar={onCopiar}
      />

      {/* Chave recém-criada */}
      {chaveNova && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-500/10">
          <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="size-4" /> Chave criada: guarde agora
          </div>
          <p className="mb-3 text-sm text-amber-900 dark:text-amber-100">
            Esta é sua chave. Guarde no cofre do seu assistente quando ele pedir. Não cole em conversa nem mande foto
            dela. Ela aparece só desta vez; se perder, é só trocar por uma nova.
          </p>
          <div className="flex items-center gap-2 rounded-md border border-amber-300/60 bg-white px-3 py-2 dark:bg-background">
            <code className="min-w-0 flex-1 select-all break-all font-mono text-xs">{chaveNova.chave}</code>
            <Button
              type="button"
              variant="outline"
              className="h-11 shrink-0 px-4"
              onClick={() => copiarChave.copiar(chaveNova.chave, "Chave")}
            >
              {copiarChave.estado === "copiado" ? (
                <>
                  <Check className="mr-1.5 size-4" /> Chave copiada!
                </>
              ) : (
                <>
                  <Copy className="mr-1.5 size-4" /> Copiar chave
                </>
              )}
            </Button>
          </div>
          {copiarChave.estado === "falhou" && (
            <p className="mt-2 text-sm text-destructive">
              Não consegui copiar sozinho. Toque na chave, selecione e copie.
            </p>
          )}
          <div className="mt-3 flex justify-end">
            <Button type="button" size="sm" variant="ghost" onClick={onFecharChaveNova}>
              <Check className="mr-1.5 size-3.5" /> Já guardei
            </Button>
          </div>
        </div>
      )}

      {/* Passo a passo técnico (recolhido) */}
      <details className="group rounded-lg border border-border bg-muted/20 p-4">
        <summary className="flex cursor-pointer select-none items-center gap-2 text-sm font-medium text-muted-foreground">
          <Plug className="size-4" /> Para quem entende de tecnologia
        </summary>
        <div className="mt-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Plug className="size-4 text-primary" /> Conecte seu agente de IA
        </div>
        <ol className="space-y-2.5">
          <Passo n={1}>
            Gere uma chave abaixo. Escolha <strong>Lançar e alterar</strong> se o agente for registrar seus gastos.
          </Passo>
          <Passo n={2}>
            Guarde a chave no cofre de segredos do seu agente. <strong>Nunca</strong> cole a chave em conversas ou
            imagens.
          </Passo>
          <Passo n={3}>
            Entregue ao agente o endereço do manual abaixo: ele aprende sozinho como operar o programa. Se o seu
            agente usa MCP, configure também o endereço MCP.
          </Passo>
          <Passo n={4}>
            Teste pedindo um gasto de R$ 1,00 e confira no mês. Depois, apague o lançamento de teste.
          </Passo>
        </ol>
        <div className="mt-4 grid gap-2 md:grid-cols-2">
          <LinhaEndereco rotulo="Endereço da API" valor={end.api} onCopiar={onCopiar} />
          <LinhaEndereco rotulo="Endereço MCP" valor={end.mcp} onCopiar={onCopiar} />
          <LinhaEndereco rotulo="Manual para o agente" valor={end.manual} onCopiar={onCopiar} />
          <LinhaEndereco rotulo="Manual em texto (llms.txt)" valor={end.llms} onCopiar={onCopiar} />
        </div>
        <a
          href="/agentes"
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
        >
          <BookOpen className="size-3.5" /> Ler o manual do agente
        </a>
      </div>
      </details>

      {/* Chaves */}
      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="size-4 text-primary" /> Suas chaves
          </div>
          <NovaChaveDialog onGerar={onGerar} />
        </div>

        {erro && <p className="mb-3 text-sm text-destructive">{erro}</p>}
        {chaves === null && !erro && <p className="text-sm text-muted-foreground">Carregando chaves...</p>}

        {chaves !== null && ativas.length === 0 && (
          <div className="rounded-md border border-dashed border-border p-6 text-center">
            <KeyRound className="mx-auto mb-2 size-6 text-muted-foreground" />
            <p className="text-sm font-medium">Nenhuma chave ativa</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Gere uma chave para conectar o seu primeiro agente.
            </p>
          </div>
        )}

        {ativas.length > 0 && (
          <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
            {ativas.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{c.nome}</span>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                      Ativa
                    </span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      {escoposTexto(c.escopos)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    <span className="font-mono">{c.prefixo}…</span> · criada em{" "}
                    {new Date(c.criadoEm).toLocaleDateString("pt-BR")} · último uso:{" "}
                    {tempoRelativo(c.ultimoUsoEm, agora)}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setRevogando(c)}
                >
                  <Trash2 className="mr-1.5 size-3.5" /> Revogar
                </Button>
              </li>
            ))}
          </ul>
        )}

        {revogadas.length > 0 && (
          <details className="mt-3 text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none">Chaves revogadas ({revogadas.length})</summary>
            <ul className="mt-2 space-y-1">
              {revogadas.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 rounded border border-border/60 px-3 py-1.5">
                  <span>
                    {c.nome} · <span className="font-mono">{c.prefixo}…</span>
                  </span>
                  <span>revogada em {new Date(c.revogadaEm as string).toLocaleDateString("pt-BR")}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {/* Atividade */}
      <div>
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Activity className="size-4 text-primary" /> Atividade recente dos agentes
        </div>
        {atividade === null && !erro && <p className="text-sm text-muted-foreground">Carregando atividade...</p>}
        {atividade !== null && atividade.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhuma atividade ainda. Quando um agente usar uma chave, aparece aqui.</p>
        )}
        {atividade !== null && atividade.length > 0 && (
          <ul className="divide-y divide-border overflow-hidden rounded-md border border-border text-sm">
            {atividade.map((a) => {
              const detalhe = descricaoCodigo(a.codigo);
              return (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                  <div className="min-w-0">
                    <span className={a.status === "erro" ? "text-destructive" : undefined}>
                      {descricaoOperacao(a.operacao)}
                    </span>
                    {detalhe && (
                      <span className={a.status === "erro" ? "text-xs text-destructive/80" : "text-xs text-muted-foreground"}>
                        {" "}
                        — {detalhe}
                      </span>
                    )}
                    {a.chaveNome && <span className="text-xs text-muted-foreground"> · {a.chaveNome}</span>}
                  </div>
                  <span className="text-xs tabular-nums text-muted-foreground">{dataHora(a.criadoEm)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <AlertDialog open={revogando !== null} onOpenChange={(o) => !o && setRevogando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revogar a chave "{revogando?.nome}"?</AlertDialogTitle>
            <AlertDialogDescription>
              O agente que usa essa chave perde o acesso na hora. Os lançamentos que ele já fez continuam no programa.
              Essa ação não pode ser desfeita; para voltar a usar, gere uma chave nova.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                const alvo = revogando;
                setRevogando(null);
                if (alvo) await onRevogar(alvo.id);
              }}
            >
              Revogar chave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Container: busca e grava no banco.
// ---------------------------------------------------------------------------
export function IntegracoesPanel() {
  const [chaves, setChaves] = useState<ChaveAgente[] | null>(null);
  const [atividade, setAtividade] = useState<AtividadeAgente[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [chaveNova, setChaveNova] = useState<ChaveNova | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([listarChaves(), listarAtividade(15)]);
      setChaves(c);
      setAtividade(a);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui carregar as integrações.");
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const onGerar = async (nome: string, podeLancar: boolean) => {
    try {
      const nova = await gerarChave(nome, podeLancar);
      setChaveNova(nova);
      toast.success("Chave criada. Copie e guarde agora.");
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não consegui gerar a chave.");
      throw e;
    }
  };

  const onRevogar = async (id: string) => {
    try {
      await revogarChave(id);
      toast.success("Chave revogada.");
      if (chaveNova?.id === id) setChaveNova(null);
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não consegui revogar a chave.");
    }
  };

  const onConectar = async (opcoes?: { trocar?: boolean }) => {
    // erros já chegam em português simples; a tela mostra a mensagem no próprio bloco
    const r = await conectarAssistente(chaves, { gerar: gerarChave, revogar: revogarChave }, opcoes);
    setChaveNova(r.nova);
    await carregar();
    if (r.falhasRevogacao.length > 0) {
      toast.message("Chave nova criada. Uma chave antiga não saiu da lista: revogue na lista \"Suas chaves\".");
    } else {
      toast.success("Pronto! Agora copie o texto e cole na conversa com o seu assistente.");
    }
  };

  const onCopiar = async (texto: string, rotulo: string): Promise<boolean> => {
    const ok = await copiarParaAreaDeTransferencia(
      texto,
      typeof navigator !== "undefined" ? navigator.clipboard : null,
    );
    if (ok) toast.success(`${rotulo} copiado.`);
    else toast.error("Não consegui copiar. Selecione o texto e copie manualmente.");
    return ok;
  };

  return (
    <IntegracoesView
      origin={typeof window !== "undefined" ? window.location.origin : "https://financeiro.vexodev.com.br"}
      chaves={chaves}
      atividade={atividade}
      erro={erro}
      chaveNova={chaveNova}
      onGerar={onGerar}
      onConectar={onConectar}
      onRevogar={onRevogar}
      onFecharChaveNova={() => setChaveNova(null)}
      onCopiar={onCopiar}
    />
  );
}
