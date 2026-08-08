import { useEffect, useState } from "react";
import { CloudOff, RefreshCw, WifiOff } from "lucide-react";

import { subscribeSync, drainOutbox, type SyncStatus } from "@/lib/offline/outbox";
import { cn } from "@/lib/utils";

/**
 * Selo discreto de estado da sincronização. Só aparece quando há algo a
 * comunicar: sem conexão, envios pendentes ou sincronização em andamento.
 * Quando tudo está no lugar, some — silêncio é sinal de sucesso.
 */
export function SyncStatusBadge({ className }: { className?: string }) {
  const [status, setStatus] = useState<SyncStatus | null>(null);

  useEffect(() => subscribeSync(setStatus), []);

  if (!status) return null;
  const { online, pending, syncing } = status;
  if (online && !pending && !syncing) return null;

  const label = !online
    ? pending
      ? `Offline — ${pending} para enviar`
      : "Offline — salvando no aparelho"
    : syncing
      ? "Sincronizando..."
      : `${pending} para enviar`;

  return (
    <button
      type="button"
      onClick={() => void drainOutbox()}
      title="Toque para tentar sincronizar agora"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
        online
          ? "border-primary/30 bg-primary/10 text-primary"
          : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
        className,
      )}
    >
      {!online ? (
        <WifiOff className="size-3.5" />
      ) : syncing ? (
        <RefreshCw className="size-3.5 animate-spin" />
      ) : (
        <CloudOff className="size-3.5" />
      )}
      <span>{label}</span>
    </button>
  );
}
