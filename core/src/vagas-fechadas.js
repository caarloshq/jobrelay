import { validar, interpretarPagina } from './liveness.js';
import { extrair } from './busca/extrair-id.js';
import { get } from 'node:https';
import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import { lerFichas, salvarQuadroEmFichas, usaFichas } from './fichas-vagas.js';
import { comEscritaCentral } from './operacao.js';

const FECHADA = /no longer (accepting|available|open)|position (has been|is) (filled|closed)|job (is )?(closed|expired|not found|no longer)|this job (has )?expired|vaga (encerrada|n[aã]o est[aá] mais|expirada|indispon[ií]vel)|n[aã]o est[aá] mais (aceitando|dispon[ií]vel)|inscri[cç][oõ]es (encerradas|finalizadas)|page not found|p[aá]gina n[aã]o encontrada|opportunity is no longer|posting (has been )?(closed|removed)|not accepting applications|candidaturas encerradas/i;

/** @returns {{estado:'fechada'|'aberta'|'desconhecida', motivo:string|null}} */
export function classificarPagina({ http, corpo = '', url = null }) {
  if (http === 404 || http === 410) return { estado: 'fechada', motivo: `a página devolveu ${http}` };
  if (!Number.isInteger(http) || http !== 200) return { estado: 'desconhecida', motivo: http ? `o site respondeu ${http}` : 'sem resposta do site' };
  // HTML bruto não comprova visibilidade. Só aceitar um aviso isolado em
  // marcação simples. Scripts, atributos, CSS e páginas compostas exigem conferência.
  const texto = corpo.replace(/<\/?(?:html|body|main|section|article|h[1-6]|p|div|span|strong|br)\s*\/?>/gi, ' ').trim().replace(/\s+/g, ' ');
  if (url) {
    const prova = interpretarPagina(corpo, url);
    if (prova.validada) return { estado: prova.encerrada ? 'fechada' : 'aberta', motivo: prova.motivo };
  }
  if (!FECHADA.test(corpo)) return !url && /^(?:apply|candidate-se|candidatar-se|inscrever-se)(?: agora| now)?[.!]?$/i.test(texto)
    ? { estado: 'aberta', motivo: 'ação de inscrição explícita' } : { estado: 'desconhecida', motivo: 'página sem confirmação da inscrição' };
  if (http !== 200 || texto.length > 130 || /[<>]/.test(texto) ||
      !/^(?:esta |a |essa |this |the |as )?(?:vaga (?:encerrada|expirada|indisponível)|inscrições (?:encerradas|finalizadas)|candidaturas encerradas|(?:job|position) (?:is |has been )?(?:closed|expired|filled|no longer available)|no longer accepting applications)[.!]?$/i.test(texto))
    return { estado: 'desconhecida', motivo: 'aviso sem confirmação de encerramento' };
  return { estado: 'fechada', motivo: 'a página diz "' + texto + '"' };
}

export async function verificarNaRede(link, { timeoutMs = 15000 } = {}) {
  try {
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !url.hostname.includes('.') ||
        /(?:\.local|\.internal|\.localhost|\.\d+|\.linkedin\.com|^linkedin\.com)\.?$/i.test(url.hostname)) {
      return { estado:'desconhecida', motivo:'conferir no portal' };
    }
    if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) return {estado:'desconhecida', motivo:'endereço sem domínio'};
    const identidade = extrair(link)?.idExterno || '';
    if (/^(inhire|greenhouse|lever|ashby|workable|smartrecruiters|gupy):/.test(identidade)) {
      const prova = await validar(link);
      if (prova.validada) return { estado: prova.encerrada ? 'fechada' : 'aberta', motivo: prova.motivo };
      // API ou página incompleta, 404 em SPA e slug inválido não comprovam encerramento.
      return { estado: 'desconhecida', motivo: prova.motivo };
    }
    // Só HTTPS em domínio público, sem credenciais, redirecionamento ou resolução interna.
    const resposta = await new Promise((resolve,reject) => {
      get(url, { agent:false, family:4, signal:AbortSignal.timeout(timeoutMs),
        lookup(host, _, pronto) {
          lookup(host, {family:4}, (erro, ip) => {
            if (erro) return pronto(erro);
            const [a,b] = ip.split('.').map(Number);
            if ([0,10,127].includes(a) || a >= 224 || (a===100 && b>=64 && b<=127) ||
              (a===169 && b===254) || (a===172 && b>=16 && b<=31) || (a===192 && [0,168].includes(b)) ||
              (a===198 && [18,19,51].includes(b)) || (a===203 && b===0)) return pronto(new Error('ENDERECO_RESTRITO'));
            pronto(null,ip,4);
          });
        }
      }, resolve).on('error',reject);
    });
    const http = resposta.statusCode;
    if (http !== 200) {
      resposta.destroy();
      return classificarPagina({http});
    }
    const partes = [];
    let tamanho = 0;
    for await (const parte of resposta) {
      tamanho += parte.length;
      if (tamanho > 400000) return {estado:'desconhecida', motivo:'página extensa'};
      partes.push(parte);
    }
    return classificarPagina({http, corpo:Buffer.concat(partes).toString(), url: link});
  } catch { return { estado: 'desconhecida', motivo: 'sem resposta do site' }; }
}

function elegivel(f) {
  return f && ['Avaliar','Aplicar'].includes(f.quadro?.status) && f.quadro.url &&
    !f.quadro.recibo && !f.quadro.confirmacaoEnvio && !f.tentativas.length &&
    !f.respostas.some(r => r.contexto?.evidenciaEnvio) &&
    !Object.values(f.etapas).some(e => ['enviada','liberada','envio_incerto','envio_iniciado'].includes(e.estado)) &&
    !f.quadro.historico?.some(h => ['Já apliquei','Aplicado por IA','Entrevista'].includes(h.para));
}

export async function arquivarVagasFechadas(dirDados, { verificar = verificarNaRede, simular = false, pausaMs = 700, agora = () => new Date() } = {}) {
  const relatorio = { conferidas:0, arquivadas:[], abertas:[], semResposta:[] };
  if (!usaFichas(dirDados)) return { ...relatorio, motivo:'arquivamento disponível apenas com fichas locais ativas' };
  for (const ficha of lerFichas(dirDados).fichas.values()) {
    if (!elegivel(ficha)) continue;
    relatorio.conferidas++;
    const { estado, motivo } = await verificar(ficha.quadro.url);
    const item = { numero:ficha.numero, motivo };
    if (estado === 'fechada') {
      const ok = simular || comEscritaCentral(dirDados, () => {
        if (!usaFichas(dirDados)) return false;
        const {fichas,quadro,hash} = lerFichas(dirDados);
        const atual = fichas.get(ficha.id);
        if (!elegivel(atual) || JSON.stringify(atual) !== JSON.stringify(ficha)) return false;
        const v = quadro.vagas[ficha.id];
        const evento = {em:agora().toISOString(), de:v.status, para:'Cancelada', por:'arquivar:fechadas', motivo};
        v.status = evento.para;
        v.historico = [...(v.historico ?? []), evento];
        salvarQuadroEmFichas(dirDados, quadro, hash);
        return true;
      });
      if (ok) relatorio.arquivadas.push(item);
      else relatorio.semResposta.push({...item, motivo:'ficha alterada durante a consulta'});
    } else if (estado === 'aberta') relatorio.abertas.push(item);
    else relatorio.semResposta.push(item);
    if (pausaMs) await new Promise(resolve => setTimeout(resolve,pausaMs));
  }
  return relatorio;
}
