import test from 'node:test';
import assert from 'node:assert/strict';
import { avaliarAderencia } from '../src/aderencia-evidencia.js';

const anuncio = { fonte: 'https://empresa.example/jobs/1', trecho: 'Trecho literal do anúncio' };
const perfil = { fonte: 'Perfil.md', trecho: 'Experiência registrada no perfil sintético' };
const base = () => ({
  responsabilidades: [{ descricao: 'Design de interfaces de produto', central: true, estado: 'atendida', evidencia: perfil, ...anuncio }],
  requisitos: [{ ...anuncio, obrigatorio: true, eliminatorio: true, estado: 'atendido', evidencia: perfil }],
  confiabilidade: { identidade: 'confirmada', origem: 'confirmada', completude: 'confirmada', atualidade: 'confirmada', evidencias: 'confirmada' },
  condicoes: Object.fromEntries(['regiao', 'modalidade', 'remuneracao', 'contrato'].map(campo => [campo, { estado: 'confirmada', ...anuncio }])),
  esforco: { estado: 'conhecido', minutos: 15 },
});

test('nota antiga não decide elegibilidade nem prioridade', () => {
  const baixa = avaliarAderencia({ ...base(), notaLegada: 42 });
  const alta = avaliarAderencia({ ...base(), notaLegada: 95 });
  assert.equal(baixa.acao, 'aplicar');
  assert.equal(alta.acao, 'aplicar');
  assert.deepEqual(baixa.prioridade, alta.prioridade);
});

test('encerramento confirmado com descrição parcial impede candidatura mesmo com nota alta', () => {
  const dados = base();
  dados.confiabilidade.completude = 'parcial';
  assert.equal(avaliarAderencia({ ...dados, encerrada: anuncio, notaLegada: 95 }).acao, 'descartar');
  dados.confiabilidade.identidade = 'conflitante';
  assert.equal(avaliarAderencia({ ...dados, encerrada: anuncio }).acao, 'verificar');
});

test('requisito eliminatório exige trecho, fonte e evidência da incompatibilidade', () => {
  const dados = base();
  dados.requisitos[0].estado = 'incompativel';
  assert.equal(avaliarAderencia(dados).acao, 'descartar');
  delete dados.requisitos[0].trecho;
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
  dados.requisitos[0].trecho = anuncio.trecho;
  delete dados.requisitos[0].evidencia;
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
});

test('desconhecimento obrigatório retém; preferência incompatível não impede', () => {
  const dados = base();
  dados.requisitos[0].estado = 'desconhecido';
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
  dados.requisitos[0] = { ...dados.requisitos[0], obrigatorio: false, eliminatorio: false, estado: 'incompativel' };
  assert.equal(avaliarAderencia(dados).acao, 'aplicar');
});

test('parcial requer decisão explícita de política; incompatibilidade central tem evidência', () => {
  const dados = base();
  dados.responsabilidades[0].estado = 'transferivel';
  assert.equal(avaliarAderencia(dados).aderencia, 'parcial');
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
  assert.equal(avaliarAderencia(dados, { aderenciaParcial: 'aplicar' }).acao, 'aplicar');
  dados.responsabilidades[0].estado = 'incompativel';
  assert.equal(avaliarAderencia(dados).acao, 'descartar');
  delete dados.responsabilidades[0].trecho;
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
  dados.responsabilidades[0].trecho = anuncio.trecho;
  delete dados.responsabilidades[0].evidencia;
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
});

test('anúncio incompleto mantém confiabilidade e ação conservadoras', () => {
  const dados = base();
  dados.confiabilidade.completude = 'parcial';
  const resultado = avaliarAderencia(dados);
  assert.equal(resultado.aderenciaPreliminar, 'alta');
  assert.equal(resultado.aderencia, 'incompleta');
  assert.equal(resultado.confiabilidade, 'baixa');
  assert.equal(resultado.acao, 'verificar');
  assert.equal(avaliarAderencia({}).acao, 'verificar');
  assert.equal(avaliarAderencia(null).acao, 'verificar');
});

test('condição desconhecida exige política explícita, incompatível impede mesmo quando desconhecida é permitida', () => {
  const dados = base();
  dados.condicoes.remuneracao = { estado: 'desconhecida', ausente: true };
  const politica = { condicoesDesconhecidasPermitidas: ['remuneracao'] };
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
  assert.equal(avaliarAderencia(dados, politica).acao, 'aplicar');
  dados.condicoes.remuneracao = { estado: 'incompativel', ...anuncio };
  assert.equal(avaliarAderencia(dados, politica).acao, 'descartar');
  delete dados.condicoes.remuneracao.trecho;
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
});

test('esforço conhecido e desconhecido altera dados de prioridade sem afetar aderência', () => {
  const dados = base();
  const conhecido = avaliarAderencia(dados);
  const desconhecido = avaliarAderencia({ ...dados, esforco: { estado: 'desconhecido' } });
  assert.equal(conhecido.acao, desconhecido.acao);
  assert.equal(conhecido.aderencia, desconhecido.aderencia);
  assert.equal(conhecido.prioridade.esforcoMinutos, 15);
  assert.equal(desconhecido.prioridade.esforcoMinutos, null);
});

test('evidência conflitante requer verificação mesmo se condição ou requisito estiver marcado como incompatível', () => {
  const dados = base();
  dados.confiabilidade.evidencias = 'conflitante';
  dados.condicoes.regiao = { estado: 'incompativel', ...anuncio };
  dados.requisitos[0].estado = 'incompativel';
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
});

test('responsabilidade favorável sem citação do anúncio não autoriza candidatura', () => {
  const dados = base();
  delete dados.responsabilidades[0].fonte;
  assert.equal(avaliarAderencia(dados).aderencia, 'incompleta');
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
});

test('anúncio desatualizado mantém requisito e condição incompatíveis em verificação', () => {
  const dados = base();
  dados.confiabilidade.atualidade = 'parcial';
  dados.requisitos[0].estado = 'incompativel';
  dados.condicoes.remuneracao = { estado: 'incompativel', ...anuncio };
  assert.equal(avaliarAderencia(dados).acao, 'verificar');
  assert.equal(avaliarAderencia({ ...dados, encerrada: anuncio }).acao, 'descartar');
});


test('aderência parcial aprovada com ressalva, fonte e evidência transferível preservadas', () => {
  const dados = base();
  dados.responsabilidades[0].estado = 'transferivel';
  const politica = { aderenciaParcial: 'aplicar' };
  const resultado = avaliarAderencia(dados, politica);
  assert.equal(resultado.acao, 'aplicar');
  assert.equal(resultado.aderencia, 'parcial');
  assert.deepEqual(resultado.ressalvas, [{ tipo: 'experiencia_transferivel', responsabilidade: dados.responsabilidades[0] }]);
  assert.ok(resultado.motivos.some(motivo => motivo.tipo === 'experiencia_transferivel'));

  dados.requisitos[0].estado = 'desconhecido';
  assert.equal(avaliarAderencia(dados, politica).acao, 'verificar');
  dados.requisitos[0].estado = 'atendido';
  dados.condicoes.remuneracao = { estado: 'desconhecida' };
  assert.equal(avaliarAderencia(dados, { ...politica, condicoesDesconhecidasPermitidas: ['remuneracao'] }).acao, 'verificar');
});


test('aderência alta permite salário ausente com ressalva, preservando bloqueio de conflitos', () => {
  const dados = base();
  dados.condicoes.remuneracao = { estado: 'desconhecida', ausente: true };
  const politica = { condicoesDesconhecidasPermitidas: ['remuneracao'] };
  const resultado = avaliarAderencia(dados, politica);
  assert.equal(resultado.acao, 'aplicar');
  assert.equal(resultado.ressalvas[0].tipo, 'condicao_desconhecida_permitida');
  assert.equal(resultado.ressalvas[0].campo, 'remuneracao');
  assert.ok(resultado.motivos.some(motivo => motivo.tipo === 'condicao_desconhecida_permitida'));
  dados.condicoes.remuneracao = { estado: 'desconhecida', ausente: false };
  assert.equal(avaliarAderencia(dados, politica).acao, 'verificar');
  dados.condicoes.remuneracao = { ...anuncio, estado: 'confirmada', conflito: true };
  assert.equal(avaliarAderencia(dados, politica).acao, 'verificar');
});

test('faixa salarial documentada cruzando o piso preserva ressalva ao aplicar', () => {
  const dados = base();
  dados.condicoes.remuneracao = { ...anuncio, estado: 'confirmada', faixaCruzaPiso: true, moeda: 'CAD', periodo: 'mes', de: 4000, ate: 6000, piso: 5000 };
  const resultado = avaliarAderencia(dados);
  assert.equal(resultado.acao, 'aplicar');
  assert.deepEqual(resultado.ressalvas, [{ tipo: 'faixa_remuneracao_cruza_piso', campo: 'remuneracao', condicao: dados.condicoes.remuneracao }]);
  assert.ok(resultado.motivos.some(motivo => motivo.tipo === 'faixa_remuneracao_cruza_piso'));
});
