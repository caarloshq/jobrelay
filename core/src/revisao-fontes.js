import { writeFileSync, linkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

// A semana começa na segunda local, mesmo na virada do ano e do horário de verão.
export function semana(data) {
  const dia = new Date(Date.UTC(data.getFullYear(), data.getMonth(), data.getDate()));
  dia.setUTCDate(dia.getUTCDate() - (dia.getUTCDay() + 6) % 7);
  return dia.toISOString().slice(0, 10);
}

export function revisarFontes(dir, estados, data = new Date()) {
  if (!estados.length) return null;
  const inicio = semana(data);
  const nome = 'fontes-semana-' + inicio + '.json';
  const alvo = join(dir, nome);
  const temp = alvo + '.' + randomUUID();
  const fontes = estados.map(({ fonte, estado, lidas, erro }) => ({
    fonte, estado, lidas,
    diagnostico: /TLS|SSL/i.test(erro || '') ? 'conexao_segura'
      : /nenhum item lido/i.test(erro || '') ? 'formato_ou_lista_vazia'
      : erro || ['falhou', 'falha', 'parcial'].includes(estado) ? 'revisar'
      : estado === 'lida' && !lidas ? 'sem_amostra' : estado,
  }));
  const revisar = fontes.filter(f => ['conexao_segura','formato_ou_lista_vazia','revisar','sem_amostra'].includes(f.diagnostico));
  const resumo = { inicio, nome, revisar: revisar.map(f => f.fonte) };
  writeFileSync(temp, JSON.stringify({ ...resumo, em: data.toISOString(), fontes }, null, 2), { mode: 0o600, flag: 'wx' });
  try {
    linkSync(temp, alvo);
    return resumo;
  } catch (e) {
    if (e.code === 'EEXIST') return null;
    throw e;
  } finally { unlinkSync(temp); }
}
