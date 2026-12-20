import { comTravaLocal } from './trava-local.js';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const motor = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const raiz = path.resolve(motor, '..');
const pasta = path.resolve(motor, '../local/data');
const comando = 'node core/src/chat-dia.js';
const objetivo = 'Siga o roteiro completo da instalação. Colete, integre, percorra a fila anterior e as novas entradas, prepare e revise. Envie uma vez somente com aval vigente para a vaga e versão. Registre comprovantes, avance pelos bloqueios e reúna perguntas literais com respostas propostas no fechamento. Termine quando não houver ação autorizada disponível.';
const falhar = codigo => { throw new Error(codigo); };
const idValido = id => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
const dataLocal = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');

function apresentar(r, acao) {
  const titulo = 'JobRelay · ' + r.dia.split('-').reverse().join('/') + ' · Público';
  // Não encaminhar comentários da origem, dados do lote ou respostas da fila.
  const pedido = acao === 'criar'
    ? 'Destino da rodada ' + titulo + '. Entre em ' + JSON.stringify(raiz) +
      ', leia AGENTS.md e o roteiro desta instalação. Execute ' + comando + ' assumir ' + r.chave +
      '. Só prossiga com executar. Registre o objetivo da rodada. ' + objetivo
    : acao === 'retomar' ? 'Retome a rodada ' + r.chave + '.' : undefined;
  const link = r.provedor === 'codex' && r.chat ? 'codex://threads/' + r.chat : null;
  return { ...r, titulo, acao, pedido, link };
}

// A trava protege a transição curta. A reserva persistida protege toda a execução.
export function chatDia(acao, { dir = pasta, agora = new Date(), chave, chat, provedor = 'codex', lote, coleta } = {}) {
  if (!['codex','claude'].includes(provedor)) falhar('PROVEDOR_INCOMPATIVEL');
  const dia = dataLocal(agora);
  const arquivo = path.join(dir, 'chat-rodada.json');
  if (acao === 'consultar' && !fs.existsSync(arquivo)) return { acao:'iniciar' };
  fs.mkdirSync(dir, { recursive: true });
  const trava = path.join(fs.realpathSync(dir), 'chat-rodada.json.lock');
  return comTravaLocal(trava, 'RESERVA_EM_CURSO', () => {
    let r = fs.existsSync(arquivo) ? JSON.parse(fs.readFileSync(arquivo,'utf8')) : null;
    if (r && (!idValido(r.chave) || (r.chat && !idValido(r.chat)) || !['reservada','ativa','pausada','fechada'].includes(r.estado))) falhar('RECONCILIAR_REGISTRO');
    const salvar = resposta => {
      r.ultimaAcao = resposta;
      r.atualizadoEm = agora.toISOString();
      const tmp = arquivo + '.' + randomUUID();
      fs.writeFileSync(tmp, JSON.stringify(r), { flag:'wx', mode:0o600 });
      fs.renameSync(tmp, arquivo);
      return apresentar(r, resposta);
    };
    if (acao === 'consultar') return r ? apresentar(r, 'consultar') : { acao:'iniciar' };
    // Exigir a chave original e uma reconciliação explícita quando o provedor
    // confirmou que a criação falhou ou a conversa deixou de existir.
    if (acao === 'recuperar') {
      if (!r || chave !== r.chave || lote !== 'ausencia-confirmada' || (r.estado === 'ativa' && coleta !== 'executor-encerrado'))
        falhar('RECONCILIAR_REGISTRO');
      r = { ...r, anterior: r.chat, solicitante: idValido(chat) ? chat : null, dia, chave:randomUUID(), chat:null, estado:'reservada', provedor };
      return salvar('criar');
    }
    if (acao === 'iniciar' || acao === 'agendada') {
      if (r && (r.dia === dia || r.estado !== 'fechada')) {
        if (r.provedor !== provedor) return apresentar(r, 'outro_provedor');
        if (r.dia !== dia) return apresentar(r, 'transferir');
        if (r.estado === 'reservada') return apresentar(r, 'reconciliar');
        if (r.estado === 'ativa' || (acao === 'agendada' && r.estado === 'pausada')) return apresentar(r, 'abrir');
        return apresentar(r, 'retomar');
      }
      if (r && dia < r.dia) falhar('RECONCILIAR_DATA');
      const anterior = r;
      if (anterior) fs.writeFileSync(path.join(dir, 'chat-rodada-' + anterior.chave + '.json'), JSON.stringify(anterior), { mode:0o600 });
      r = { dia, provedor, chave:randomUUID(), estado:'reservada', chat:null, objetivo, coletas:[],
        anterior: anterior?.chat ?? null, lote: anterior?.lote ?? null, origem: acao, solicitante: idValido(chat) ? chat : null };
      return salvar('criar');
    }
    if (!r || chave !== r.chave || r.provedor !== provedor || !idValido(chat)) falhar('DESTINO_INVALIDO');
    if ((!r.chat && chat === r.solicitante) || chat === r.anterior || (r.chat && chat !== r.chat)) falhar('OUTRO_CHAT');
    if (acao === 'reconciliar' && r.chat === chat && r.estado === 'ativa' && lote === 'executor-encerrado') {
      r.chave = randomUUID();
      r.estado = 'pausada';
      return salvar('pausar');
    }
    if (acao === 'assumir') {
      if (r.estado === 'ativa') return apresentar(r, 'abrir');
      if (dia !== r.dia) {
        if (r.estado !== 'reservada' || dia < r.dia) falhar('TRANSFERENCIA_NECESSARIA');
        r.chat = chat;
        r.estado = 'fechada';
        return salvar('transferir');
      }
      r.chat = chat;
      r.estado = 'ativa';
      return salvar('executar');
    }
    if (acao === 'fechar' && r.chat && r.estado === 'pausada' && dia > r.dia) {
      r.estado = 'fechada';
      return salvar('transferir');
    }
    if (!r.chat || r.estado !== 'ativa' || !['progresso','pausar','fechar'].includes(acao)) falhar('TRANSICAO_INVALIDA');
    for (const id of [lote, coleta]) if (id && !/^[\w.:-]{1,150}$/.test(id)) falhar('ID_INVALIDO');
    if (lote) r.lote = lote;
    if (coleta && !r.coletas.includes(coleta)) r.coletas.push(coleta);
    // Pedidos já encaminhados perdem validade ao encerrar a passagem.
    if (acao !== 'progresso') r.chave = randomUUID();
    r.estado = { progresso:'ativa', pausar:'pausada', fechar:'fechada' }[acao];
    return salvar(acao);
  });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , acao, chave, lote, coleta] = process.argv;
  try {
    console.log(JSON.stringify(chatDia(acao, { chave, lote, coleta, provedor:process.env.JOBRELAY_CHAT || 'codex',
      chat:process.env.JOBRELAY_CHAT_ID || process.env.CODEX_THREAD_ID })));
  } catch (e) {
    console.error(e.code === 'EEXIST' ? 'RESERVA_EM_CURSO' : /^[A-Z_]+$/.test(e.message) ? e.message : 'RECONCILIAR_REGISTRO');
    process.exitCode = 1;
  }
}
