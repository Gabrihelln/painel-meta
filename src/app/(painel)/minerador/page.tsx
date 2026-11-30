import MineradorBoard from "@/components/MineradorBoard";
import { dateTimeBR } from "@/lib/format";
import { loadMinerador } from "@/lib/minerador";
import { requireSession } from "@/lib/session";

export default async function MineradorPage() {
  await requireSession();
  const m = await loadMinerador();

  if (m.needsMigration) {
    return (
      <div className="err-msg">
        Para usar o Minerador, falta atualizar o banco: no Supabase, abra <b>SQL Editor → New query</b>, cole o arquivo
        <code> supabase/schema.sql</code> inteiro e clique em <b>Run</b>. Depois rode <code>node enviar-painel.mjs</code> na pasta
        do minerador.
      </div>
    );
  }

  const horas = m.enviadoEm ? (Date.parse(new Date().toISOString()) - Date.parse(m.enviadoEm)) / 3600000 : null;

  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <h1>Minerador de ofertas</h1>
          <p className="faint">
            {m.enviadoEm ? `Última atualização: ${dateTimeBR(m.enviadoEm)}` : "Nenhuma oferta enviada ainda"} · {m.ofertas.length} ofertas
            {m.ultimaRodada ? ` · última rodada: ${m.ultimaRodada.novas ?? 0} novas, ${m.ultimaRodada.atualizadas ?? 0} atualizadas` : ""}
          </p>
        </div>
      </div>
      {horas !== null && horas > 13 ? (
        <p className="err-msg">
          As ofertas não são atualizadas há mais de 12 horas. O minerador roda no seu PC às 8h, 14h e 20h: confira se o app do
          Claude está aberto.
        </p>
      ) : null}
      {m.ofertas.length === 0 ? (
        <p className="muted small">
          Nenhuma oferta ainda. Na pasta do minerador, rode <code>node enviar-painel.mjs</code> para enviar as ofertas atuais.
        </p>
      ) : (
        <MineradorBoard ofertas={m.ofertas} marcacoes={m.marcacoes} bloqueios={m.bloqueios} />
      )}
      <p className="faint">
        <b>⭐ Bom potencial</b> aparece primeiro no modelador (<code>node modelar.mjs</code>) no seu PC. Modelada, Descartada e
        Bloquear anunciante ficam só aqui no painel: o minerador continua coletando essas ofertas normalmente.
      </p>
    </div>
  );
}
