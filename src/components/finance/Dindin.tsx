import type { EstadoDindin } from "@/lib/finance/assistente";

const LEGENDAS: Record<EstadoDindin, string> = {
  trabalhando: "Dindin está trabalhando",
  lancando: "Dindin acabou de lançar",
  conferindo: "Dindin está conferindo",
  dormindo: "Dindin está descansando",
  comemorando: "Meta batida! Dindin está comemorando",
};

export function Dindin({ estado }: { estado: EstadoDindin }) {
  return (
    <figure className="flex flex-col items-center gap-1">
      <img
        key={estado}
        src={`/dindin/${estado}.webp`}
        alt=""
        width={192}
        height={192}
        className={`dindin dindin-${estado}`}
      />
      <figcaption className="text-sm text-muted-foreground">{LEGENDAS[estado]}</figcaption>
    </figure>
  );
}
