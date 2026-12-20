import path from 'node:path';
import { lerJsonSeguro } from '../src/persistencia.js';
import fs from 'node:fs';
import { DIR_DADOS } from '../src/config.js';
import { configuracaoFeed } from '../src/linkedin-feed-config.js';
import { consultar } from '../src/linkedin-feed-sessao.js';
import { registrarBloco } from '../src/linkedin-blocos.js';

try {
  const [rodada, rota, modo] = process.argv.slice(2);
  if (!configuracaoFeed().habilitado) throw new Error('FEED_DESABILITADO');
  if (modo && modo !== '--consultar') throw new Error('MODO_INVALIDO');
  if (!modo) {
    const lote = lerJsonSeguro(path.join(DIR_DADOS, 'rodada-lote.json'), null);
    if (lote?.estado !== 'ativa' || lote.origem !== 'manual' || lote.coleta2?.estado !== 'aceita' ||
        !lote.coleta2.aceiteRef || lote.coleta2.feedRunId !== rodada) throw new Error('ACEITE_AUSENTE');
    const sessao = consultar({dirDados: DIR_DADOS, fuso: process.env.VAGAS_FUSO || Intl.DateTimeFormat().resolvedOptions().timeZone});
    if (sessao?.estado !== 'ativa' || sessao.runId !== rodada || !sessao.aceiteRef) throw new Error('SESSAO_INATIVA');
  }
  const bloco = modo ? null : JSON.parse(fs.readFileSync(0, 'utf8'));
  if (!modo && !bloco) throw new Error('BLOCO_INVALIDO');
  console.log(JSON.stringify(registrarBloco(DIR_DADOS, rodada, rota, bloco)));
} catch (e) {
  console.error(/^[A-Z_]+$/.test(e.message) ? e.message : 'FALHA_BLOCO_LINKEDIN');
  process.exitCode = 1;
}
