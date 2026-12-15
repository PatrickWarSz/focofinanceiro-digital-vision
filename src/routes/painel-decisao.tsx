import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { EmptyState } from "@/components/ui-extra/EmptyState";
import { useFinance, monthSummary } from "@/lib/finance/store";
import { itensDecisaoApi } from "@/lib/finance/api";
import {
  parcelaOf,
  TIPO_ITEM_DECISAO_LABEL,
  RISCO_DE_ADIAR_LABEL,
  MONTHS,
  type ItemDecisao,
  type TipoItemDecisao,
  type RiscoDeAdiar,
  type MonthKey,
} from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { formatBRL } from "@/lib/finance/format";
import { Plus, Trash2, Check, AlertTriangle, Snowflake, Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export const Route = createFileRoute("/painel-decisao")({
  head: () => ({
    meta: [
      { property: "og:title", content: "Painel de Decisão · FocoFinanceiro" },
      { property: "og:description", content: "Compare dívidas, necessidades e desejos para priorizar seu orçamento." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Painel de Decisão · FocoFinanceiro" },
      {
        name: "description",
        content:
          "Quando o dinheiro não dá pra tudo: veja lado a lado dívidas, necessidades e desejos, e o que acontece se você adiar cada um.",
      },
    ],
  }),
  component: PainelDecisaoPage,
});

// Peso pra ordenar por prioridade: risco alto pesa mais, e necessidade pesa
// mais que desejo — mas é só uma ordenação sugerida, a pessoa decide.
interface LinhaPainel {
  id: string;
  titulo: string;
  tipo: TipoItemDecisao;
  custoEstimado: number;
  riscoDeAdiar: RiscoDeAdiar;
  isDivida: boolean;
  notas?: string;
}

const PESO_RISCO: Record<RiscoDeAdiar, number> = { alto: 3, medio: 2, baixo: 1 };
const PESO_TIPO: Record<TipoItemDecisao, number> = {
  necessidade: 3,
  necessidade_preventiva: 3,
  desejo: 1,
};

function PainelDecisaoPage() {
  const { state } = useFinance();
  const mesAtual: MonthKey = MONTHS[new Date().getMonth()].key;
  const summary = monthSummary(state, mesAtual);
  const [itens, setItens] = useState<ItemDecisao[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    titulo: "",
    tipo: "necessidade" as TipoItemDecisao,
    custoEstimado: "",
    riscoDeAdiar: "medio" as RiscoDeAdiar,
    notas: "",
  });

  useEffect(() => {
    itensDecisaoApi.listar().then((data) => {
      setItens(data);
      setLoading(false);
    });
  }, []);

  // Dívidas em aberto entram automaticamente como itens de decisão — não
  // precisa cadastrar de novo o que já está na Bola de Neve.
  const itensDividas = useMemo<LinhaPainel[]>(
    () =>
      state.snowball
        .filter((d) => d.valorAtual > 0)
        .map((d) => {
          const pctSobreInicial = d.valorInicial > 0 ? d.valorAtual / d.valorInicial : 0;
          const rotativoNoTeto = d.tipoCredor === "cartao" && pctSobreInicial >= 0.8;
          return {
            id: `divida-${d.id}`,
            titulo: d.nome,
            tipo: "necessidade" as TipoItemDecisao,
            custoEstimado: parcelaOf(d),
            // Negativada ou rotativo perto do teto = risco alto de adiar (juros
            // correndo ou nome sujo); em negociação com prazo = risco alto
            // (perder o desconto); resto = médio, já que é dívida "normal".
            riscoDeAdiar: (d.negativada || rotativoNoTeto || (d.emNegociacao && d.dataLimiteAcordo)
              ? "alto"
              : "medio") as RiscoDeAdiar,
            isDivida: true,
          };
        }),
    [state.snowball],
  );

  const itensAbertos = itens.filter((i) => !i.resolvido);
  const todosOsItens: LinhaPainel[] = [
    ...itensDividas,
    ...itensAbertos.map((i) => ({
      id: i.id,
      titulo: i.titulo,
      tipo: i.tipo,
      custoEstimado: i.custoEstimado,
      riscoDeAdiar: i.riscoDeAdiar,
      isDivida: false,
      notas: i.notas,
    })),
  ].sort((a, b) => {
    const pa = PESO_RISCO[a.riscoDeAdiar] * PESO_TIPO[a.tipo];
    const pb = PESO_RISCO[b.riscoDeAdiar] * PESO_TIPO[b.tipo];
    return pb - pa;
  });

  const totalCompetindo = todosOsItens.reduce((a, i) => a + i.custoEstimado, 0);
  const sobra = summary.saldoReal;
  const insustentavel = totalCompetindo > sobra && sobra >= 0;

  const handleAdd = async () => {
    const custo = parseFloat(form.custoEstimado.replace(",", "."));
    if (!form.titulo.trim() || !custo || custo <= 0) {
      toast.error("Informe o título e o custo estimado.");
      return;
    }
    const id = crypto.randomUUID();
    const novo: ItemDecisao = {
      id,
      titulo: form.titulo.trim(),
      tipo: form.tipo,
      custoEstimado: custo,
      riscoDeAdiar: form.riscoDeAdiar,
      notas: form.notas.trim() || undefined,
      resolvido: false,
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
    };
    setItens((prev) => [novo, ...prev]);
    const { error } = await itensDecisaoApi.inserir(id, {
      titulo: novo.titulo,
      tipo: novo.tipo,
      custoEstimado: novo.custoEstimado,
      riscoDeAdiar: novo.riscoDeAdiar,
      notas: novo.notas,
    });
    if (error) {
      console.error(error);
      toast.error("Não deu pra salvar — tente de novo.");
    }
    setForm({ titulo: "", tipo: "necessidade", custoEstimado: "", riscoDeAdiar: "medio", notas: "" });
    setShowForm(false);
  };

  const handleResolver = async (id: string) => {
    setItens((prev) => prev.map((i) => (i.id === id ? { ...i, resolvido: true } : i)));
    await itensDecisaoApi.update(id, { resolvido: true, resolvido_em: new Date().toISOString() });
  };

  const handleRemover = async (id: string) => {
    setItens((prev) => prev.filter((i) => i.id !== id));
    await itensDecisaoApi.remover(id);
  };

  return (
    <AppShell>
      <PageHeader
        eyebrow="Quando tudo compete pelo mesmo dinheiro"
        title="Painel de Decisão"
        description="Coloque lado a lado o que está disputando seu orçamento — dívidas entram sozinhas, o resto você cadastra. A ideia não é decidir por você, é te dar clareza."
        action={
          <Button onClick={() => setShowForm((v) => !v)} className="gap-1.5">
            <Plus className="size-4" /> Adicionar item
          </Button>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Sobra do mês (real)</div>
          <div className={cn("num mt-1 text-xl font-semibold", sobra < 0 && "text-destructive")}>
            {formatBRL(sobra)}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Competindo por esse dinheiro</div>
          <div className="num mt-1 text-xl font-semibold">{formatBRL(totalCompetindo)}</div>
        </div>
      </div>

      {insustentavel && (
        <div className="mb-6 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/[0.05] p-4 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            O que está competindo ({formatBRL(totalCompetindo)}) passa da sua sobra do mês (
            {formatBRL(sobra)}). Não dá pra tudo de uma vez — os itens abaixo estão ordenados pelo
            que tem mais risco de virar um problema maior se você adiar, pra ajudar a escolher por
            onde começar.
          </span>
        </div>
      )}

      {showForm && (
        <Section title="Novo item" className="mb-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label className="mb-1.5 block text-xs">O que é?</Label>
              <Input
                value={form.titulo}
                onChange={(e) => setForm({ ...form, titulo: e.target.value })}
                placeholder="Ex.: Trocar celular, Consertar o carro"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Custo estimado</Label>
              <Input
                value={form.custoEstimado}
                onChange={(e) => setForm({ ...form, custoEstimado: e.target.value })}
                placeholder="0,00"
                className="num"
                inputMode="decimal"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Tipo</Label>
              <Select value={form.tipo} onValueChange={(v) => setForm({ ...form, tipo: v as TipoItemDecisao })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(TIPO_ITEM_DECISAO_LABEL) as TipoItemDecisao[]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {TIPO_ITEM_DECISAO_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label className="mb-1.5 block text-xs">Se eu adiar isso, o que acontece?</Label>
              <Select
                value={form.riscoDeAdiar}
                onValueChange={(v) => setForm({ ...form, riscoDeAdiar: v as RiscoDeAdiar })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="baixo">Baixo — pode esperar sem problema</SelectItem>
                  <SelectItem value="medio">Médio — incomoda, mas não piora muito</SelectItem>
                  <SelectItem value="alto">Alto — risco de virar um problema bem maior</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label className="mb-1.5 block text-xs">Notas (opcional)</Label>
              <Textarea
                value={form.notas}
                onChange={(e) => setForm({ ...form, notas: e.target.value })}
                placeholder="Qualquer contexto que ajude a lembrar depois"
                rows={2}
              />
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Button onClick={handleAdd}>Salvar</Button>
            <Button variant="ghost" onClick={() => setShowForm(false)}>
              Cancelar
            </Button>
          </div>
        </Section>
      )}

      {!loading && todosOsItens.length === 0 ? (
        <EmptyState
          icon={<Scale className="size-6" />}
          title="Nada competindo agora"
          description="Quando surgir uma necessidade ou desejo disputando espaço com suas dívidas, adicione aqui pra ver tudo lado a lado."
        />
      ) : (
        <div className="grid gap-2">
          {todosOsItens.map((item) => (
            <div
              key={item.id}
              className={cn(
                "flex items-start gap-3 rounded-lg border bg-card p-4",
                item.riscoDeAdiar === "alto" ? "border-destructive/30" : "border-border",
              )}
            >
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {item.isDivida && <Snowflake className="size-3.5 text-primary" />}
                    {item.titulo}
                  </span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                    {TIPO_ITEM_DECISAO_LABEL[item.tipo]}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide",
                      item.riscoDeAdiar === "alto"
                        ? "bg-destructive/15 text-destructive"
                        : item.riscoDeAdiar === "medio"
                          ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    Risco de adiar: {RISCO_DE_ADIAR_LABEL[item.riscoDeAdiar]}
                  </span>
                </div>
                <div className="num mt-1 text-sm text-muted-foreground">
                  {formatBRL(item.custoEstimado)}
                  {item.isDivida ? " /mês" : ""}
                </div>
                {item.notas && (
                  <div className="mt-1 text-xs text-muted-foreground">{item.notas}</div>
                )}
              </div>
              {!item.isDivida && (
                <div className="flex shrink-0 gap-1">
                  <button
                    onClick={() => handleResolver(item.id)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-600"
                    title="Marcar como resolvido"
                  >
                    <Check className="size-4" />
                  </button>
                  <button
                    onClick={() => handleRemover(item.id)}
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    title="Remover"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
