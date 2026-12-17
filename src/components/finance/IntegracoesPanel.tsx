import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  KeyRound,
  Plug,
  Plus,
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
  dataHora,
  descricaoCodigo,
  descricaoOperacao,
  enderecos,
  escoposTexto,
  statusChave,
  tempoRelativo,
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
  onRevogar: (id: string) => Promise<void>;
  onFecharChaveNova: () => void;
  onCopiar: (texto: string, rotulo: string) => void;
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
  onCopiar: (texto: string, rotulo: string) => void;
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
  onRevogar,
  onFecharChaveNova,
  onCopiar,
}: IntegracoesViewProps) {
  const end = enderecos(origin);
  const [revogando, setRevogando] = useState<ChaveAgente | null>(null);
  const ativas = (chaves ?? []).filter((c) => statusChave(c) === "ativa");
  const revogadas = (chaves ?? []).filter((c) => statusChave(c) === "revogada");

  return (
    <div className="space-y-8">
      {/* Passo a passo */}
      <div className="rounded-lg border border-border bg-muted/20 p-4">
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

      {/* Chave recém-criada */}
      {chaveNova && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-500/10">
          <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="size-4" /> Chave criada: guarde agora
          </div>
          <p className="mb-3 text-xs text-amber-900/80 dark:text-amber-200/80">
            Ela aparece só desta vez. Se perder, revogue e gere outra. Quem tem esta chave opera os dados da sua conta.
          </p>
          <div className="flex items-center gap-2 rounded-md border border-amber-300/60 bg-white px-3 py-2 dark:bg-background">
            <code className="min-w-0 flex-1 break-all font-mono text-xs">{chaveNova.chave}</code>
            <Button type="button" size="sm" variant="outline" onClick={() => onCopiar(chaveNova.chave, "Chave")}>
              <Copy className="mr-1.5 size-3.5" /> Copiar
            </Button>
          </div>
          <div className="mt-3 flex justify-end">
            <Button type="button" size="sm" variant="ghost" onClick={onFecharChaveNova}>
              <Check className="mr-1.5 size-3.5" /> Já guardei
            </Button>
          </div>
        </div>
      )}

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

  const onCopiar = (texto: string, rotulo: string) => {
    navigator.clipboard
      .writeText(texto)
      .then(() => toast.success(`${rotulo} copiado.`))
      .catch(() => toast.error("Não consegui copiar. Selecione o texto e copie manualmente."));
  };

  return (
    <IntegracoesView
      origin={typeof window !== "undefined" ? window.location.origin : "https://financeiro.vexodev.com.br"}
      chaves={chaves}
      atividade={atividade}
      erro={erro}
      chaveNova={chaveNova}
      onGerar={onGerar}
      onRevogar={onRevogar}
      onFecharChaveNova={() => setChaveNova(null)}
      onCopiar={onCopiar}
    />
  );
}
