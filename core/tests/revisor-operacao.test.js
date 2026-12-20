import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { operar } from '../src/operacao.js';
import { hashPacoteRespostas } from '../src/revisao-respostas.js';

function fixture(t) {
  const root = fileURLToPath(new URL('../../local/data/testes-revisor/', import.meta.url));
  fs.mkdirSync(root, { recursive: true });
  const dados = fs.mkdtempSync(path.join(root, 'caso-'));
  t.after(() => fs.rmSync(dados, { recursive: true, force: true }));
  const { token } = operar(dados, 'iniciar', { dono: 'maestro', bootstrapNovo: true });
  const identidade = { canonico: 'fixture:editor' };
  const { reserva } = operar(dados, 'reservar', { token, identidade, etapa: 'preparar', dono: 'autor' });
  const mapa = Object.fromEntries(['anuncio','base','regras','respostas','perfil','voz','escrita'].map(p => {
    const caminho = path.join(dados, `${p}.md`); fs.writeFileSync(caminho, `Fonte fictícia de ${p}.`); return [p, caminho];
  }));
  const { fontesEsperadas: fontesLocais } = operar(dados, 'fixar_fontes', { token, identidade, fontesEsperadas: mapa });
  const pacoteRespostas = { contexto: { empresa: 'Empresa Fictícia', vaga: 'Designer' }, fontes: structuredClone(fontesLocais).filter(f => ['respostas','perfil','voz','escrita'].includes(f.papel)),
    campos: [{ pergunta: 'Como você prioriza?', texto: 'Comparo esforço e impacto com o time.', fonte: `${mapa.respostas}#prioridade`, escopo: 'geral' }] };
  const args = { token, taskId: reserva.taskId, revisao: 1, autor: 'autor', tipo: 'candidatura', versoes: { anuncio: 'v1' }, fontesLocais, pacoteRespostas };
  const parecer = p => ({ revisor: 'editor', decisao: 'aprovado', hashPacote: hashPacoteRespostas(p), achados: [],
    criterios: Object.fromEntries(['pergunta','clareza','fatos','voz','escopo'].map(c => [c, { ok: true, evidencia: `O trecho “Comparo esforço e impacto” atende ao eixo ${c} e à fonte sintética.` }])) });
  return { dados, token, identidade, args, mapa, parecer };
}
const preflight = Object.fromEntries(['origemStatus','statusAtual','statusRef','anuncioRef','autorizacaoRef','formularioRef','validacaoRef'].map(k => [k, `fixture:${k}`]));

test('plano despacha editor; revisão genérica não libera candidatura; fonte alterada invalida intenção', t => {
  const f = fixture(t), { entrega } = operar(f.dados, 'entregar', f.args);
  const plano = operar(f.dados, 'planejar');
  assert.equal(plano.papeis.revisaoEscrita.length, 1);
  assert.equal(plano.papeis.revisao.length, 0);
  const revisar = { token: f.token, entregaId: entrega.entregaId, hash: entrega.hash, revisor: 'editor', parecer: 'aprovado' };
  assert.throws(() => operar(f.dados, 'revisar', revisar), /REVISAO_ESCRITA_INVALIDA/);
  assert.throws(() => operar(f.dados, 'pronta', revisar), /REVISAO_INVALIDA/);
  operar(f.dados, 'revisar', { ...revisar, revisaoEscrita: f.parecer(f.args.pacoteRespostas) });
  aprovar(f);
  operar(f.dados, 'pronta', revisar);
  assert.equal(operar(f.dados, 'planejar').papeis.aplicador[0].liberadoUI, false);
  fs.appendFileSync(f.mapa.escrita, ' Nova regra.');
  assert.equal(operar(f.dados, 'planejar').papeis.aplicador.length, 0);
  assert.throws(() => operar(f.dados, 'intencao', { token: f.token, identidade: f.identidade, versoes: f.args.versoes, preflight }), /FONTE_MUDOU/);
});

test('editorial e cartão aprovados permitem somente intenção simulada, sem liberar clique', t => {
  const f = fixture(t), { entrega } = operar(f.dados, 'entregar', f.args);
  operar(f.dados, 'revisar', { token: f.token, entregaId: entrega.entregaId, hash: entrega.hash, revisor: 'editor', parecer: 'aprovado', revisaoEscrita: f.parecer(f.args.pacoteRespostas) });
  aprovar(f);
  operar(f.dados, 'pronta', { token: f.token, entregaId: entrega.entregaId });
  const r = operar(f.dados, 'intencao', { token: f.token, identidade: f.identidade, versoes: f.args.versoes, preflight: {...preflight, campos:f.args.pacoteRespostas.campos} });
  assert.equal(r.liberadoClique, false);
});

test('pacote de candidatura antigo sem respostas e fonte editorial não fixada falham fechados', t => {
  for (const caso of ['antigo', 'fonte']) {
    const f = fixture(t);
    if (caso === 'antigo') delete f.args.pacoteRespostas;
    else f.args.pacoteRespostas.fontes[0].hash = 'b'.repeat(64);
    const { entrega } = operar(f.dados, 'entregar', f.args);
    assert.throws(() => operar(f.dados, 'revisar', { token: f.token, entregaId: entrega.entregaId, hash: entrega.hash, revisor: 'editor', parecer: 'aprovado', revisaoEscrita: f.parecer(f.args.pacoteRespostas) }), /REVISAO_ESCRITA_OBRIGATORIA|FONTE_EDITORIAL_NAO_FIXADA/);
  }
});

function aprovar(f, mudancas = {}) {
  const [c] = operar(f.dados, 'cartoes', {token:f.token}).cartoes;
  return operar(f.dados, 'decidir_cartao', {token:f.token, entregaId:c.entregaId,
    id:c.id, versao:c.versao, decisao:'aprovar', referencia:'teste:interacao', ...mudancas});
}

function revisar(f) {
  const {entrega} = operar(f.dados,'entregar',f.args);
  operar(f.dados,'revisar',{token:f.token,entregaId:entrega.entregaId,hash:entrega.hash,revisor:'editor',
    parecer:'aprovado',revisaoEscrita:f.parecer(f.args.pacoteRespostas)});
  return {token:f.token,entregaId:entrega.entregaId};
}

test('motivação curta exige decisão pessoal da versão exibida e comparação antes da intenção', t=>{
  const f=fixture(t);
  f.args.pacoteRespostas.campos[0].pergunta='Why do you want to join?';
  const alvo=revisar(f);
  assert.throws(()=>operar(f.dados,'pronta',alvo),/TEXTO_ABERTO_SEM_APROVACAO/);
  assert.throws(()=>aprovar(f,{textoFinal:'Outro texto'}),/CARTAO_EXIGE_NOVA_VERSAO/);
  assert.throws(()=>aprovar(f,{versao:2}),/CARTAO_SUPERADO/);
  aprovar(f);
  operar(f.dados,'pronta',alvo);
  assert.throws(()=>operar(f.dados,'intencao',{token:f.token,identidade:f.identidade,versoes:f.args.versoes,
    preflight:{...preflight,campos:[{pergunta:'Why do you want to join?',texto:'Curta.'}]}}),/FORMULARIO_DIVERGENTE/);
});

test('ajuste exige nova revisão e recusa bloqueia a candidatura', t=>{
  const f=fixture(t);
  const alvo=revisar(f);
  aprovar(f,{decisao:'ajustar'});
  assert.equal(operar(f.dados,'cartoes',alvo).cartoes.length,0);
  f.args.revisao=2;
  f.args.substituiId=alvo.entregaId;
  f.args.pacoteRespostas.campos[0].texto+=' Depois valido.';
  const novo=revisar(f);
  assert.throws(()=>aprovar(f,{versao:1}),/CARTAO_SUPERADO/);
  aprovar(f,{decisao:'recusar'});
  assert.throws(()=>operar(f.dados,'pronta',novo),/REVISAO_INVALIDA/);
});

import { execFileSync } from 'node:child_process';
test('o controlador vê o cartão na CLI e decide por JSON sem liberar clique', t => {
  const f=fixture(t);
  revisar(f);
  const chamar = (acao,args={})=>JSON.parse(execFileSync(process.execPath,[
    fileURLToPath(new URL('../scripts/operacao.mjs',import.meta.url)),acao,'--dados',f.dados,'--json',JSON.stringify(args)
  ],{env:{...process.env,VAGAS_OPERACAO_TOKEN:JSON.stringify(f.token)},encoding:'utf8'})).resultado;
  const [{id,entregaId,versao}]=chamar('cartoes').cartoes;
  assert.equal(chamar('planejar').cartoesPendentes.length,1);
  assert.equal(chamar('decidir_cartao',{id,entregaId,versao,decisao:'aprovar',referencia:'teste:cli'}).liberadoClique,false);
  assert.equal(chamar('cartoes').cartoes.length,0);
});

test('quatro motivações curtas em português exigem cartões distintos sem flag de ativação', t => {
  const f = fixture(t);
  const perguntas = ['Por que se interessou pela vaga?', 'Por que gostaria de trabalhar aqui?',
    'Por qual motivo quer fazer parte do time?', 'O que você espera dessa oportunidade?'];
  const pacote = f.args.pacoteRespostas;
  pacote.campos = perguntas.map(pergunta => ({...pacote.campos[0],pergunta}));
  const alvo = revisar(f);
  const listar = () => operar(f.dados,'cartoes',alvo).cartoes;
  assert.deepEqual(listar().map(c=>c.pergunta),perguntas);
  for (const pergunta of perguntas) {
    assert.equal(listar()[0].pergunta,pergunta);
    assert.throws(()=>operar(f.dados,'pronta',alvo),/TEXTO_ABERTO_SEM_APROVACAO/);
    aprovar(f);
  }
  operar(f.dados,'pronta',alvo);
  const campos = structuredClone(pacote.campos);
  campos[3].texto='Alterada.';
  assert.throws(()=>operar(f.dados,'intencao',{token:f.token,identidade:f.identidade,versoes:f.args.versoes,
    preflight:{...preflight,campos}}),/FORMULARIO_DIVERGENTE/);
});
