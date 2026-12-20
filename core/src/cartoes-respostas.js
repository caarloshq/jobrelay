import { createHash } from 'node:crypto';
const normalizar = t => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[*✱_`]/g, ' ').replace(/\s+/g, ' ').trim();
const CONSENTIMENTO = /nao autorizo|\bautorizo\b|concordo|\bconsent|aceito (os )?termos|politica de privacidade|privacy (policy|notice)|lgpd|compartilhamento dos meus dados|i (agree|acknowledge|consent|confirm|certify|declare)|terms (and|&) conditions|termos de uso|declaro|\bconfirmo\b|certifico/;
const PADRAO = /apresente[- ]se|fale sobre voce|conte sobre voce|sua trajetoria|tell (us |me )?about yourself|introduce yourself|\babout you\b|resum[ao].*(experiencia|trajetoria)|experience summary|professional summary|resumo profissional|summarize your (background|experience)/;
const MOTIVACAO_PT = /\b(?:por que|porque|por qual motivo) (?:voce )?(?:se interess|gostaria|quer|deseja|pretende|busca|escolh|tem interesse)|\bo que (?:voce )?espera (?:dessa|desta|da|de uma) (?:oportunidade|vaga|empresa|posicao)/;
const HISTORIA = /\bwhy (are|do|would|should|did)\b|\bwhy\b.{0,40}\b(interest\w*|want|join|apply|role|company)\b|\bwhy (us|this|our)\b|por que (voce )?(quer|tem interesse|escolheu|se candidat)|what (is it about|interests|excites|draws|attracts|motivat)|o que (te |lhe )?(atrai|motiva|interessa|chamou)|tell (us|me) about a time|describe a time|share an example|give (us )?an example|\bconte (um|uma)\b|walk me through|proud|orgulh|biggest (challenge|failure|win)|cover letter|carta de apresentacao|mensagem (privada|direta)|private message|strong fit|fit for (this|the) role|conflict|disagree|discordan|failure|mistake|decisao que|decision that|improved a (product )?metric|projeto de que mais|desafio de produto|transformou em|project from research to launch|\ba time (you|when)\b|uma vez que|motivation|motivacao|tell (us|me) why|me conte|nos conte|fale sobre (sua|seu) experiencia|tell us about your experience|tell us about the most|most relevant (one|project|example)|conte (sobre )?(o|a) (mais|principal)/;
const TECNICA = /how do you (validate|ensure|approach|measure|prioriti[sz]e|work with|collaborate|handle|use)|which .{0,30}tools|what .{0,30}tools|quais ferramentas|have you (ever )?(built|worked|led|created|used|maintained|designed|run)|do you have .{0,40}experience|voce ja (utilizou|trabalhou|liderou|criou|usou|construiu)|\bdescribe\b|\bdescreva\b|\bexplain\b|\bexplique\b|briefly|experience (with|in|working|leading)|experiencia (com|em)|como voce (usa|trabalha|valida|garante|colabora)|link (one|to|a)\b|please (link|share|mention)|which projects|quais projetos|portfolio.*(project|demonstrat)|\bhow (have|did) you\b/;
const DADO_SENSIVEL = /social handles?|social media|redes sociais|\bhandles?\b|salar|pretens|compensation|notice period|aviso previo|disabilit|deficien|veteran|\bvisa\b|sponsorship|\bgenero\b|gender|ethnic|\braca\b|relocat|birth|data de nascimento|fluent|fluente|languages|idiomas?\b|proficien/;
const DADO_FORTE = /salar|pretens|compensation|\bpay\b|telefone|phone|whatsapp|e-?mail|data de nascimento|birth|\bcpf\b|\bgenero\b|gender|\braca\b|ethnic|pronoun|deficien|disabilit|veteran|work authori[sz]ation|autorizacao de trabalho|\bvisa\b|sponsorship|notice period|aviso previo|disponibilidade|availability|start date|data de inicio|quando (pode|poderia) comecar|how did you (hear|find)|where did you (find|hear)|como (voce )?(soube|ficou sabendo|conheceu)|referral|indicacao|anos de experiencia|years of experience|how many years|quantos anos|nivel de ingles|english (level|proficiency)|regime|contratacao|clt|\bpj\b|modelo de trabalho|work (model|arrangement)|relocat|mudar de cidade|atualmente (voce )?(esta )?trabalh|currently (employed|working)|areas? de atuacao|which position|qual (cargo|vaga)|\bidade\b|\bage\b|nome completo|full name|first name|last name|sobrenome|endereco|address|\bcep\b|zip|postal/;
const DADO_FRACO = /\bcidade\b|\bcity\b|\blocation\b|localizacao|\bestado\b|\buf\b|\bpais\b|country|linkedin|github|website|\burl\b|portfolio|remote|hibrid|hybrid/;

/**
 * Ordem: o que pede história ou método vai ao chat mesmo que cite salário ou portfólio; consentimento e apresentação padrão
 * vêm depois; dado fica por último. Em dúvida, texto livre vai ao chat e campo curto usa o Perfil.
 * @returns {{tipo: string, motivo: string}}
 */
export function classificarPergunta(pergunta, { longo = false } = {}) {
  const t = normalizar(pergunta).replace(/^\d+\s*[.)]\s*/, '');
  if (!t) return { tipo: longo ? 'historia' : 'dado', motivo: 'pergunta vazia ou ilegível' };
  if (MOTIVACAO_PT.test(t) || HISTORIA.test(t)) return { tipo: 'historia', motivo: 'história ou motivação' };
  if (CONSENTIMENTO.test(t) && t.length < 400) return { tipo: 'consentimento', motivo: 'consentimento ou declaração' };
  if (PADRAO.test(t)) return { tipo: 'padrao', motivo: 'apresentação: texto padrão das Respostas' };
  if (DADO_SENSIVEL.test(t)) return { tipo: 'dado', motivo: 'dado sensível ou do Perfil, mesmo pedindo explicação' };
  if (/^(?:how many years|quantos anos|quanto tempo)\b/.test(t) && !/\b(and|descreva|explique|describe|explain|como|how you)\b/.test(t)) return { tipo: 'dado', motivo: 'tempo de experiência' };
  if (TECNICA.test(t)) return { tipo: 'tecnica', motivo: 'experiência ou método' };
  if (DADO_FORTE.test(t)) return { tipo: 'dado', motivo: 'dado do Perfil' };
  if (DADO_FRACO.test(t)) return { tipo: 'dado', motivo: 'dado do Perfil' };
  return longo ? { tipo: 'historia', motivo: 'texto livre não reconhecido: em dúvida, vai ao chat' }
    : { tipo: 'dado', motivo: 'campo curto não reconhecido: usa o Perfil ou vira pendência da vaga' };
}

export function camposAbertos(entrega) {
  if (!entrega?.pacoteRespostas) return [];
  return entrega.pacoteRespostas.campos.flatMap((c, indice) => {
    const tipo = classificarPergunta(c.pergunta, { longo: c.texto.length >= 120 }).tipo;
    if (!c.aberta && !['historia','tecnica'].includes(tipo) &&
        !/como (voce )?(prioriza|resolve|aborda)|qual (a )?sua (maior|principal) contribuicao/.test(normalizar(c.pergunta))) return [];
    const id = createHash('sha256').update(JSON.stringify([entrega.entregaId, entrega.hash, indice, c.pergunta, c.texto])).digest('hex');
    return [{ id, indice, pergunta:c.pergunta, texto:c.texto }];
  });
}

export function cartoes(estado) {
  return Object.values(estado.tarefas).flatMap(t => {
    const e = estado.entregas[t.entregaId];
    if (t.estado !== 'revisada' || e?.estado !== 'revisada' || !e.pacoteRespostas) return [];
    return camposAbertos(e).filter(c => !e.decisoes?.[c.id]).map(c => ({
      ...c, chave:e.chave, entregaId:e.entregaId, versao:e.revisaoNumero,
      empresa:e.pacoteRespostas.contexto.empresa, vaga:e.pacoteRespostas.contexto.vaga,
      opcoes:['aprovar','ajustar','recusar']
    }));
  });
}

export function decidirCartao(estado, args) {
  const c = cartoes(estado).find(c => c.id === args.id && c.entregaId === args.entregaId);
  if (!c || c.versao !== args.versao) throw new Error('CARTAO_SUPERADO');
  if (!c.opcoes.includes(args.decisao) || typeof args.referencia !== 'string' || !/^[\w.-]+:[\w.:-]+$/.test(args.referencia))
    throw new Error('DECISAO_CARTAO_INVALIDA');
  if (args.textoFinal !== undefined || args.texto !== undefined) throw new Error('CARTAO_EXIGE_NOVA_VERSAO');
  const e = estado.entregas[c.entregaId];
  e.decisoes ??= {};
  e.decisoes[c.id] = { decisao:args.decisao, referencia:args.referencia, em:new Date().toISOString() };
  if (args.decisao !== 'aprovar') {
    estado.tarefas[c.chave].estado = args.decisao === 'recusar' ? 'terminal' : 'reservada';
    e.estado = args.decisao === 'recusar' ? 'recusada' : 'ajustar';
  }
  return { decisao:args.decisao, entregaId:c.entregaId, liberadoClique:false };
}

export function exigirCartoes(e) {
  for (const campo of camposAbertos(e)) {
    if (e.decisoes?.[campo.id]?.decisao !== 'aprovar') throw new Error('TEXTO_ABERTO_SEM_APROVACAO');
  }
}

export function conferirFormulario(e, campos) {
  if (!e.pacoteRespostas) return;
  const respostas = e.pacoteRespostas.campos;
  if (!respostas.length && campos === undefined) return;
  if (!Array.isArray(campos) || campos.length !== respostas.length ||
      respostas.some((c,i) => campos[i]?.pergunta !== c.pergunta || campos[i]?.texto !== c.texto))
    throw new Error('FORMULARIO_DIVERGENTE_DA_REVISAO');
}
