// A extensão entrega apenas cartões públicos selecionados, nunca a página inteira.
import path from 'node:path';
import { lerJsonSeguro, gravarJsonAtomico } from './persistencia.js';

const tetos = { jobs: 900, postagens: 720, feed: 180 };
const exigir = (ok, codigo) => { if (!ok) throw new Error(codigo); };
const diaMs = 86400000;

export function idadeDoItem({ data, idade }, agora) {
  if (data) {
    if (typeof data !== 'string' || !/^\d{4}-\d\d-\d\d(?:T.*(?:Z|[+-]\d\d:\d\d))?$/.test(data)) return 'incerta';
    const inicio = Date.parse(data);
    const hoje = data.length === 10 ? Date.parse(new Date(agora).toISOString().slice(0, 10)) : agora;
    if (!Number.isFinite(inicio) || inicio > hoje) return 'incerta';
    return hoje - inicio <= 7 * diaMs ? 'recente' : 'antiga';
  }
  const rotulo = String(idade ?? '').toLowerCase().trim().replace(/^há\s+/, '').replace(/\s+ago$/, '');
  if (/^(agora|hoje|ontem|now|just now|today|yesterday)$/.test(rotulo)) return 'recente';
  const m = /^(\d+)\s*(s|sec|seconds?|segundos?|m|min|minutes?|minutos?|h|hours?|horas?|d|days?|dias?|w|weeks?|sem\.?|semanas?|mo|months?|mês|meses|y|years?|anos?)$/.exec(rotulo);
  if (!m) return 'incerta';
  const unidade = m[2];
  const limite = /^(w|sem)/.test(unidade) ? 1 : /^d/.test(unidade) ? 7 :
    /^h/.test(unidade) ? 168 : /^(m$|min)/.test(unidade) ? 10080 : /^s/.test(unidade) ? 604800 : 0;
  return Number(m[1]) <= limite ? 'recente' : 'antiga';
}

function link(valor) {
  exigir(typeof valor === 'string' && URL.canParse(valor), 'LINK_INVALIDO');
  const u = new URL(valor);
  exigir(['http:', 'https:'].includes(u.protocol) && !u.username && !u.password &&
    !/\/(messaging|inbox|messages)(\/|$)/i.test(u.pathname), 'LINK_NAO_PUBLICO');
  for (const chave of [...u.searchParams.keys()]) {
    if (/^(utm_.*|trk|trackingId|referralSearchId)$/i.test(chave)) u.searchParams.delete(chave);
  }
  return u.href;
}

const campos = new Set(['texto','postLink','linksOferta','linksComentarios','idade','data','recolhido','encerrada']);
function lerItem(item) {
  exigir(item && Object.keys(item).every(k => campos.has(k)) && typeof item.texto === 'string' &&
    item.texto.trim() && !/^(?:Messaging|Mensagens)\s*$/im.test(item.texto), 'ITEM_NAO_FILTRADO');
  exigir([item.idade,item.data].every(v => v === undefined || typeof v === 'string'), 'DATA_INVALIDA');
  exigir([item.recolhido,item.encerrada].every(v => v === undefined || typeof v === 'boolean'), 'ESTADO_INVALIDO');
  const postLink = item.postLink ? link(item.postLink) : null;
  const linksOferta = [...new Set([...(item.linksOferta ?? []), ...(item.linksComentarios ?? [])].map(link))];
  exigir(postLink || linksOferta.length, 'ITEM_SEM_LINK');
  return { texto: item.texto.trim(), postLink, linksOferta, data: item.data, idade: item.idade };
}

export function registrarBloco(dirDados, rodada, rota, bloco, agora = Date.now()) {
  exigir(/^[a-z0-9][a-z0-9_-]{0,119}$/i.test(rodada ?? '') && Object.hasOwn(tetos, rota), 'ROTA_INVALIDA');
  const caminho = path.join(dirDados, 'linkedin-blocos', rodada, rota + '.json');
  const estado = lerJsonSeguro(caminho, { rodada, rota, blocos: 0, segundos: 0, antigas: 0, repetidas: 0,
    encerradas: 0, semData: 0, recolhidas: 0, semNovidade: 0, itens: [], parar: false });
  if (!bloco) return estado;
  exigir(!estado.parar, 'ROTA_ENCERRADA');
  exigir(bloco.filtrado === true && Array.isArray(bloco.itens) && Number.isFinite(bloco.segundos) &&
    bloco.segundos >= 0 && (bloco.fim === undefined || typeof bloco.fim === 'boolean'), 'BLOCO_INVALIDO');
  const vistos = new Map(estado.itens.map(i => [i.postLink || i.linksOferta[0], i]));
  let recentes = 0, novas = 0, antigas = 0;
  for (const bruto of bloco.itens) {
    const item = lerItem(bruto);
    const chave = item.postLink || item.linksOferta[0];
    estado.ultimoLink = chave;
    const idade = idadeDoItem(item, agora);
    if (idade === 'antiga') { antigas++; continue; }
    if (idade === 'incerta') { estado.semData++; continue; }
    recentes++;
    if (bruto.encerrada) { estado.encerradas++; vistos.delete(chave); continue; }
    if (bruto.recolhido) { estado.recolhidas++; continue; }
    const anterior = vistos.get(chave);
    if (anterior) {
      estado.repetidas++;
      item.linksOferta = [...new Set([...anterior.linksOferta, ...item.linksOferta])];
      if (anterior.texto.length > item.texto.length) item.texto = anterior.texto;
      if (item.linksOferta.length > anterior.linksOferta.length) novas++;
    } else novas++;
    vistos.set(chave, item);
  }
  estado.itens = [...vistos.values()];
  estado.blocos++;
  estado.segundos += bloco.segundos;
  estado.antigas += antigas;
  estado.semNovidade = novas ? 0 : estado.semNovidade + 1;
  estado.motivo = bloco.fim ? 'fim' : estado.segundos >= tetos[rota] ? 'tempo' :
    !recentes && antigas === bloco.itens.length && antigas ? 'janela' :
    estado.semNovidade >= 3 ? 'sem_novidade' : null;
  estado.parar = Boolean(estado.motivo);
  estado.parcial = Boolean(estado.semData || estado.recolhidas || estado.motivo === 'sem_novidade');
  estado.total = estado.itens.length;
  gravarJsonAtomico(caminho, estado);
  const { itens, ...resumo } = estado;
  return resumo;
}
