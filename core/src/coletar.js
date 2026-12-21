import { revisarFontes } from './revisao-fontes.js';
import * as historico from './historico.js';
// Orquestrador da rodada. Node puro, zero LLM: se o Claude falhar depois,
// o dado do dia ja esta coletado.
import { entradaFeed } from './linkedin-feed-entrada.js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as apify from './fontes/apify.js';
import { contarNovasUnicas, indiceIdentidade, metricasPorFonte, vagaNaLinhaDeBase } from './metricas-coleta.js';
import { consultarCota } from './cota-apify.js';
import { criarFontes } from './fontes-registro.js';
import { verificarVersaoGit, formatarVersaoGit } from './versao-git.js';
import * as ddg from './busca/ddg.js';
import { validar, aplicarValidacao } from './liveness.js';
import { juntar, reconciliarCache, idCanonico } from './dedupe.js';
import { avaliar } from './filtro.js';
import { calcular, compatibilidade, faixa } from './score.js';
import { janela, ROTULO, idadeEmDias } from './frescor.js';
import { resolver as resolverSalario, formatar as formatarSalario } from './salario.js';
import * as cache from './cache.js';
import * as semantico from './semantico.js';
import * as arquivo from './arquivo.js';
import * as filaNotion from './fila-notion.js';
import { contarTitulosForaDaArea } from './descartes.js';
import { configuracao as fonteEstado } from './fonte-estado.js';
import { readFileSync } from 'node:fs';
import { perfil, palavras, linkedin, DIR_DADOS, RAIZ, DIR_CONFIG } from './config.js';
import { hoje, dormir } from './util.js';
import { fontesAtivas } from './mercado.js';
import { conferirLeitura, estadosDaFonte, avisosDasFontes } from './estado-fontes.js';
import { entrarEscritor } from './entrada-operacao.js';

// ATS internacional entra como fonte normal, so precisa da lista de empresas.
// Os agregadores internacionais (Himalayas, Remotive) ficaram de fora: medido
// em 2026-07-30, nenhum dos dois honra `search` nem `category`, e o feed
// publico da Remotive tem 35 vagas no total. Ver src/fontes/ats.js.
const empresasAts = JSON.parse(readFileSync(join(DIR_CONFIG, 'empresas-ats.json'), 'utf8')).empresas;

// Camada 4: LinkedIn via Apify. So precisa de APIFY_TOKEN no `.env` (ver
// .env.example): sem APIFY_TASK, dispara o Actor de config/linkedin.json com a
// busca de la; com APIFY_TASK, a Task da conta manda. A ausencia do token NAO
// derruba a rodada. A primeira tentativa paga do dia reserva a cota; as demais
// reutilizam o ultimo run por GET.
const apifyOpcoes = { token: process.env.APIFY_TOKEN, task: process.env.APIFY_TASK, linkedin };
const apifyFonte = {
  NOME: apify.NOME,
  coletar: async () => apify.coletar({ ...apifyOpcoes, usarUltimo: consultarCota({ dirDados: DIR_DADOS }).usado }),
};

// Todas as fontes que existem. Quais entram e decisao do perfil (mercado e
// fontes_desligadas), em src/mercado.js — nunca comentando linha aqui.
const TODAS = criarFontes({ empresasAts, perfil, palavras });
if (apify.modo(apifyOpcoes) !== 'desligado') {
  TODAS.push(apifyFonte);
} else {
  console.log('\n[camada 4] LinkedIn fora desta rodada: falta APIFY_TOKEN no vagas/.env (veja .env.example).');
}
const FONTES = fontesAtivas(TODAS, perfil);
if (perfil._configurado !== true) {
  throw new Error('PERFIL_NAO_CONFIGURADO: conclua o onboarding humano no HTML e a preparação do currículo com o assistente.');
}
const forcar = process.argv.includes('--forcar');
// O DuckDuckGo NAO esta morto: ele rate-limita. Entrega nas 2-3 primeiras
// consultas e depois bloqueia. Com 3 consultas por rodada, rende — na medicao de
// 2026-07-30 trouxe 4 links, 3 deles que a camada 1 nao tinha. O caminho
// confiavel para volume e o WebSearch do Claude via scripts/enriquecer.mjs.
const semDdg = process.argv.includes('--sem-ddg');

async function main() {
  // Coleta usa estado operacional local; GUI e candidatura mantêm seu preflight próprio.
  arquivo.carregarOperacional();
  entrarEscritor('coleta');
  console.log(formatarVersaoGit(await verificarVersaoGit({ cwd: RAIZ })));
  const inicio = Date.now();
  const dia = hoje();
  const arqRodada = join(DIR_DADOS, `rodada-${dia}.json`);

  if (existsSync(arqRodada) && !forcar) {
    console.log(`Ja rodou hoje (${dia}). O resultado esta em data/rodada-${dia}.json`);
    console.log('Use --forcar para rodar de novo.');
    return;
  }

  console.log(`\nJobRelay — rodada de ${dia}\n${'='.repeat(52)}`);

  // ---------- Camada 1: API ----------
  console.log('\n[camada 1] API');
  const contadores = [];
  const estadoFontes = [];
  const brutas = [];
  const cacheAnterior = cache.carregar();
  const linhaDeBase = Number.isFinite(Date.parse(cacheAnterior.atualizadoEm))
    ? Object.values(cacheAnterior.vagas) : undefined;

  const resultados = await Promise.allSettled(FONTES.map(async (fonte) => {
    try {
      const resultado = await fonte.coletar();
      conferirLeitura(resultado);
      const parcial = resultado.contador?.erro || resultado.contador?.falhas > 0;
      console.log(`    ${fonte.NOME}: ${resultado.vagas.length} registros${parcial ? ' (consulta parcial)' : ''}`);
      return resultado;
    } catch (erro) {
      console.log(`    ${fonte.NOME}: ${erro?.message || erro}`);
      throw erro;
    }
  }));
  resultados.forEach((r, i) => {
    const nome = FONTES[i].NOME;
    if (r.status === 'fulfilled') {
      brutas.push(...r.value.vagas);
      estadoFontes.push(...estadosDaFonte(nome, r.value));
      contadores.push(r.value.contador);
      if (r.value.contador?.status) console.log(`    ${nome}: ${r.value.contador.status}`);
      for (const aviso of r.value.contador?.avisos || []) console.log(`    ${nome}: ${aviso}`);
      for (const estado of r.value.contador?.fontes || []) console.log(`    ${estado.fonte || estado.nome || 'Importação'}: ${estado.status}${estado.erro ? '; ' + estado.erro : ''}`);
      if (r.value.porFonte) for (const [fonte, estado] of Object.entries(r.value.porFonte)) {
        console.log(`    ${fonte}: ${estado.estado || 'coleta'}; ${estado.brutas ?? 0} itens${estado.erro ? '; ' + estado.erro : ''}${estado.aviso ? '; ' + estado.aviso : ''}`);
      }
    } else {
      const contador = { fonte: nome, consultadas: 0, brutas: 0, falhas: 1, erro: String(r.reason?.message || r.reason) };
      contadores.push(contador);
      estadoFontes.push(...estadosDaFonte(nome, { contador }));
      console.log(`  ${nome.padEnd(16)} FALHOU: ${r.reason?.message || r.reason}`);
    }
  });

  let zumbisBarrados = 0;
  // APIs de listagem comprovam presença no quadro oficial, mas snippets,
  // portais agregadores e anúncios sem descrição exigem a origem individual.
  const aValidar = brutas.filter(v => v.link && !v.encerrada &&
    (v.validada !== true || !v.descricao || v.descricaoPendente || janela(v) === 'parada') &&
    avaliar(v).passa);
  const bloqueados = new Set();
  const consultas = new Map();
  for (let i = 0; i < aValidar.length; i += 6) {
    await Promise.all(aValidar.slice(i, i + 6).map(async v => {
      let host;
      try { host = new URL(v.link).hostname; } catch { host = null; }
      if (bloqueados.has(host)) { aplicarValidacao(v, { validada: false, motivo: 'fonte bloqueada nesta rodada' }); return; }
      if (!consultas.has(v.link)) consultas.set(v.link, validar(v.link, { tituloEsperado: v.titulo, empresaEsperada: v.empresa }));
      const prova = await consultas.get(v.link);
      if ([403, 429, 999].includes(prova.http)) bloqueados.add(host);
      aplicarValidacao(v, prova);
      if (v.encerrada) zumbisBarrados++;
    }));
    await dormir(250);
  }
  if (aValidar.length) console.log(`  ${aValidar.length} anúncios consultados na origem; ${aValidar.filter(v => v.validada).length} com estado comprovado`);

  const { vagas: unicas, colisoes } = juntar(brutas, { identidadeEstrita: true });

  // ---------- Camada 2: busca site: ----------
  let achadosBusca = [];
  let contadorBusca = null;
  let estadoBusca;
  if (!semDdg) {
    console.log('\n[camada 2] busca site: via DuckDuckGo');
    try {
      const r = await ddg.coletar();
      contadorBusca = r.contador;
      estadoBusca = { fonte: 'Busca site:', lidas: r.achados.length,
        estado: r.bloqueado || contadorBusca.falhas ? 'parcial' : 'lida' };
      const conhecidos = new Set(unicas.map((v) => v.idExterno));
      achadosBusca = r.achados.filter((a) => !conhecidos.has(a.idExterno));
      console.log(`  ${r.contador.consultadas} consultas, ${r.contador.brutas} links com id, ${achadosBusca.length} que a camada 1 nao tinha`);
      if (r.bloqueado) console.log('  rate-limit do DDG no meio. Para mais volume: node scripts/enriquecer.mjs com URLs do WebSearch.');
    } catch (e) {
      estadoBusca = { fonte: 'Busca site:', lidas: 0, estado: 'falhou' };
      console.log(`  FALHOU: ${e.message}. A camada 1 nao depende disto.`);
    }
  } else {
    console.log('\n[camada 2] desligada por --sem-ddg');
  }

  // ---------- Camada 3: portao de vida ----------
  console.log('\n[camada 3] portao de vida');
  const novasDaBusca = [];

  for (const a of achadosBusca.slice(0, 25)) {
    const v = await validar(a.link);
    const vaga = {
      idExterno: a.idExterno,
      fonte: a.fonte,
      camada: 'Busca site:',
      dork: a.dork,
      titulo: v.titulo || null,
      empresa: a.empresa,
      descricao: null,
      link: a.link,
      cidade: null, estado: null, pais: null,
      modelo: null, remoto: null,
      publicadaEm: v.publicadaEm || null,
      atualizadaEm: null, prazo: null,
      salarioBruto: null,
      statusFonte: v.statusFonte || null,
      encerrada: v.encerrada === true,
      validada: v.validada === true,
      descricaoPendente: true,
    };
    aplicarValidacao(vaga, v);
    if (vaga.encerrada) zumbisBarrados++;
    novasDaBusca.push(vaga);
    await dormir(500);
  }
  console.log(`  ${novasDaBusca.length} validadas, ${zumbisBarrados} com inscricao encerrada`);

  // ---------- Filtro e score ----------
  const julgamentos = semantico.carregar();
  const notion = arquivo.carregarOperacional();
  const todas = [...unicas, ...novasDaBusca];
  const aprovadas = [];
  const descartadas = [];

  for (const v of todas) {
    const f = avaliar(v);
    if (!f.passa) { descartadas.push({ titulo: v.titulo, fonte: v.fonte, motivo: f.motivo }); continue; }

    v.score = calcular(v);
    v.senioridade = v.score.nivel;
    v.janela = janela(v);
    v.janelaRotulo = ROTULO[v.janela];
    v.idadeDias = idadeEmDias(v);
    v.salario = resolverSalario(v);
    v.salarioTexto = formatarSalario(v.salario);

    // Cola o julgamento semantico guardado, se existir. E o que faz o numero
    // final ser o numero final, e nao metade dele.
    semantico.aplicar(v, julgamentos);
    // O que o quadro ja sabe desta vaga. Concluida sai do radar; ja publicada
    // deixa de ser novidade. O quadro guarda o estado; isto e o espelho local.
    arquivo.aplicar(v, notion, { identidadeEstrita: true });
    v.compatibilidade = compatibilidade(v, v.semantico);
    v.faixa = faixa(v.compatibilidade);

    // Parada so entra com score alto. Sem semantico ainda, usamos o deterministico
    // projetado: se nem com os 40 pontos semanticos chegaria ao minimo, cai fora.
    if (v.janela === 'parada' && v.score.determinado + perfil.pesos.semantico_max < perfil.frescor.parada_exige_score_minimo) {
      descartadas.push({ titulo: v.titulo, fonte: v.fonte, motivo: 'parada sem score para justificar' });
      continue;
    }
    aprovadas.push(v);
  }

  // Ordena pelo indice FINAL. Ordenar pelo deterministico escondia vaga boa:
  // a Nomad era a 5a com 51,5 e virou a 4a melhor com 85 depois de lida.
  // Cura as chaves que mudaram de id porque o dedupe elegeu outro vencedor.
  const chavesMigradas = semantico.migrarChaves(aprovadas);
  if (chavesMigradas) console.log(`\n  ${chavesMigradas} julgamento(s) remapeado(s): o dedupe trocou o id vencedor.`);

  const ativas = aprovadas.filter((v) => !v.concluida);
  ativas.sort((a, b) => b.compatibilidade - a.compatibilidade);

  const memoriaHistorico = historico.atualizarHistorico(historico.carregar(), aprovadas, dia);
  historico.salvar(memoriaHistorico);
  historico.avisarReaparecimento(aprovadas, memoriaHistorico, dia);

  // ---------- Cache e saida ----------
  const c = cache.carregar();
  const metricasFontes = metricasPorFonte({ contadores, unicas, anteriores: linhaDeBase });
  const novas = contarNovasUnicas(aprovadas, linhaDeBase);
  const indiceAnterior = indiceIdentidade(Object.values(c.vagas));
  const fechadas = new Set(todas.filter(v => v.encerrada && v.validada === true)
    .flatMap(v => [idCanonico(v), v.idExterno, ...(v.idsAlternativos || [])]).filter(Boolean));
  for (const v of Object.values(c.vagas)) {
    if ([idCanonico(v), v.idExterno, ...(v.idsAlternativos || [])].some(id => fechadas.has(id))) v.encerrada = true;
  }
  for (const v of aprovadas) {
    if (!c.vagas[v.idExterno]) v.encontradaEm = vagaNaLinhaDeBase(v, indiceAnterior)?.encontradaEm ?? new Date().toISOString();
    c.vagas[v.idExterno] = { ...(c.vagas[v.idExterno] || {}), ...v };
  }

  // Expurgo: entrada antiga que nao passa mais no filtro atual sai do cache.
  // Sem isto, mudar uma regra deixa lixo vivo para sempre. Foi o que aconteceu
  // com uma vaga presencial em Blumenau, que sobreviveu a regra de "so remoto".
  let expurgadas = 0;
  for (const [id, v] of Object.entries(c.vagas)) {
    const f = avaliar(v);
    if (!f.passa) { delete c.vagas[id]; expurgadas++; }
  }

  // Quinta camada: reconcilia o cache inteiro, nao so o que esta rodada
  // pescou. Pega a vaga que entrou solta numa chamada anterior (ex.: `npm run
  // apify` isolado) e so agora encontra a duplicata de fonte mais forte.
  const { vagas: reconciliadas, removidos } = reconciliarCache(c.vagas, { identidadeEstrita: true });
  const listaReconciliada = Object.values(reconciliadas);
  const julgamentosAtuais = semantico.carregar();
  for (const v of listaReconciliada) semantico.aplicar(v, julgamentosAtuais);
  historico.avisarReaparecimento(listaReconciliada, memoriaHistorico, dia);
  const migradas = semantico.migrarChaves(listaReconciliada);
  c.vagas = reconciliadas;
  if (removidos.length) console.log(`\n  ${removidos.length} entrada(s) do cache reconciliada(s) com uma duplicata de outra chamada (${migradas} julgamento(s) migrado(s)).`);

  cache.salvar(c);

  // Local primeiro, preservando a escolha de destino e qualquer status terminal conhecido.
  const candidatas = aprovadas.filter(v => !v.concluida).map(v => {
    const validacaoPendente = v.validada !== true || !v.descricao || v.descricaoPendente === true;
    return { ...v, validacaoPendente, status: validacaoPendente ? 'Revisar' : 'Avaliar' };
  });
  const usaNotion = fonteEstado().fonte === 'notion';
  const antesQuadro = arquivo.carregarOperacional();
  arquivo.mesclar(candidatas.map(v => ({ ...v, url: v.link })), { pendenteNotion: usaNotion });
  let sincronizacaoNotion = null;
  if (usaNotion) {
    try { filaNotion.enfileirar(candidatas); sincronizacaoNotion = { ...filaNotion.resumoFila(), destinoConfirmado: false, referencia: 'data/fila-notion.json' }; }
    catch (erro) { sincronizacaoNotion = { destinoConfirmado: false, erro: String(erro.message), referencia: 'data/quadro.json', proximaAcao: 'Reconciliar a fila de sincronização a partir das vagas locais marcadas pendenteNotion.' }; }
  }
  const aposQuadro = arquivo.carregarOperacional();
  const noQuadro = { novas: Object.keys(aposQuadro.vagas).filter(id => !Object.hasOwn(antesQuadro.vagas, id)).length };

  const porFonte = {};
  for (const v of aprovadas) porFonte[v.fonte] = (porFonte[v.fonte] || 0) + 1;

  const rodada = {
    dia,
    maquina: process.env.HOSTNAME || 'local',
    duracaoSegundos: Math.round((Date.now() - inicio) / 1000),
    contadores,
    metricasFontes,
    estadoFontes,
    avisosFontes: avisosDasFontes(estadoFontes),
    contadorBusca,
    colisoesEntreFontes: colisoes,
    zumbisBarrados,
    totais: {
      brutas: brutas.length,
      unicasAposDedupe: unicas.length,
      novasDaCamada2: novasDaBusca.length,
      aprovadas: aprovadas.length,
      descartadas: descartadas.length,
      novasNoCache: novas,
      expurgadasDoCache: expurgadas,
      totalNoCache: Object.keys(c.vagas).length,
      lidas: ativas.filter((v) => v.lida).length,
      aguardandoLeitura: ativas.filter((v) => !v.lida).length,
      concluidas: aprovadas.filter((v) => v.concluida).length,
      jaNoNotion: aprovadas.filter((v) => v.noNotion && !v.concluida).length,
      novasNoQuadro: noQuadro.novas,
    },
    titulosDescartadosForaDaArea: contarTitulosForaDaArea(descartadas),
    sincronizacaoNotion,
    conflitosStatus: aposQuadro.conflitosStatus,
    reaparecimentos: listaReconciliada.flatMap(v => (Array.isArray(v.gaps) ? v.gaps : []).filter(g => typeof g === 'string' && g.startsWith('Reaparecimento: mesma empresa e cargo registrados por ')).map(aviso => ({ idExterno: v.idExterno, aviso }))),
    porFonte,
    porJanela: contarPor(aprovadas, 'janelaRotulo'),
    motivosDeDescarte: contarPor(descartadas, 'motivo'),
    aguardandoSemantico: aprovadas.slice(0, perfil.limites.max_semantico_por_rodada).map((v) => v.idExterno),
  };
  cache.salvarRodada(`rodada-${dia}.json`, rodada);
  try {
    const revisao = revisarFontes(DIR_DADOS, estadoBusca ? [...estadoFontes, estadoBusca] : estadoFontes, new Date(inicio));
    if (revisao) console.log('Revisão semanal de fontes:', revisao.nome, 'Conferir:', revisao.revisar.join(', ') || 'nenhuma falha detectada');
  } catch (e) {
    console.warn('Revisão semanal pendente. Confira a gravação local.', e.code);
  }

  rodada.resumoNotion = arquivo.resumo(notion);
  imprimir(rodada, ativas);
}

function contarPor(lista, campo) {
  const m = {};
  for (const x of lista) {
    const k = x[campo] || 'sem motivo';
    m[k] = (m[k] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]));
}

function imprimir(r, aprovadas) {
  console.log(`\n${'='.repeat(52)}\nPor fonte\n`);
  console.log('  fonte              consultas  brutas  falhas');
  for (const c of r.contadores) {
    const nota = c.erro ? `  ERRO: ${String(c.erro).slice(0, 60)}` : '';
    console.log(`  ${String(c.fonte).padEnd(18)} ${String(c.consultadas).padStart(6)} ${String(c.brutas).padStart(8)} ${String(c.falhas ?? 0).padStart(6)}${nota}`);
  }
  if (r.contadorBusca) {
    console.log(`  ${'Busca site:'.padEnd(18)} ${String(r.contadorBusca.consultadas).padStart(6)} ${String(r.contadorBusca.brutas).padStart(8)}`);
  }

  if (r.avisosFontes.length) console.log(`\nFontes para conferir (repassar no fechamento da coleta)\n${r.avisosFontes.map(a => `  - ${a}`).join('\n')}`);

  const t = r.totais;
  if (r.metricasFontes) {
    console.log('\nPor fonte · registros brutos | vagas únicas | inéditas no cache anterior | prontas');
    const formato = valor => valor ?? 'não medido';
    for (const [nome, m] of Object.entries(r.metricasFontes)) {
      console.log(`  ${nome}: ${[m.brutas, m.unicas, m.novasUnicas, m.prontas].map(formato).join(' | ')}`);
    }
  }
  console.log(`\nTotais`);
  console.log(`  brutas ................ ${t.brutas}`);
  console.log(`  unicas apos dedupe .... ${t.unicasAposDedupe}  (${r.colisoesEntreFontes} colisoes entre fontes)`);
  console.log(`  achadas so na camada 2  ${t.novasDaCamada2}`);
  console.log(`  zumbis barrados ....... ${r.zumbisBarrados}`);
  console.log(`  aprovadas ............. ${t.aprovadas}`);
  console.log(`  descartadas ........... ${t.descartadas}`);
  console.log(`  novas no cache ........ ${t.novasNoCache ?? 'não medido'}`);
  console.log(`  expurgadas do cache ... ${t.expurgadasDoCache}  (nao passam mais no filtro atual)`);
  console.log(`  total no cache ........ ${t.totalNoCache}`);
  console.log(`  ja lidas (indice completo) ... ${t.lidas}`);
  console.log(`  aguardando leitura ........... ${t.aguardandoLeitura}  (indice pela metade ate alguem ler)`);
  console.log(`  ja no quadro ................. ${t.jaNoNotion}`);
  console.log(`  concluidas (fora do radar) ... ${t.concluidas}`);
  console.log(`  NOVAS no quadro .............. ${t.novasNoQuadro}`);
  console.log(fonteEstado().fonte === 'local' ? '\n  Quadro: npm run quadro' : '\n  Vagas salvas localmente. Confira fila:notion e grave/releia o destino antes de marcar a sincronização como concluída.');

  console.log(`\nPor janela de frescor`);
  for (const [k, v] of Object.entries(r.porJanela)) console.log(`  ${k.padEnd(14)} ${v}`);

  console.log(`\nTop 10 pelo indice final  (~ = ainda nao lida, indice pela metade)\n`);
  for (const v of aprovadas.slice(0, 10)) {
    const marca = v.lida ? ' ' : '~';
    console.log(`  ${marca}${String(v.compatibilidade).padStart(3)}%  ${v.janelaRotulo.padEnd(10)} ${String(v.titulo).slice(0, 42).padEnd(42)} ${String(v.empresa || '?').slice(0, 22).padEnd(22)} ${v.salarioTexto}`);
  }

  console.log(`\nMotivos de descarte (top 8)`);
  for (const [k, v] of Object.entries(r.motivosDeDescarte).slice(0, 8)) console.log(`  ${String(v).padStart(4)}  ${k}`);

  console.log(`\nFeito em ${r.duracaoSegundos}s. Detalhe em data/rodada-${r.dia}.json\n`);
  const capturaFinal = entradaFeed();
  console.log(JSON.stringify({ coleta2LinkedinAssistido: capturaFinal, iniciarSomenteDepoisDaAplicacaoEDoAceite: true }));
}

main().catch((e) => {
  console.error('\nRodada estourou:', e);
  process.exit(1);
});

