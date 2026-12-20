import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { idadeDoItem, registrarBloco } from '../src/linkedin-blocos.js';

const agora = Date.parse('2026-12-19T12:00:00Z');
function ambiente(t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'blocos-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return (rota, itens, opcoes) => registrarBloco(dir, 'teste', rota, itens && { filtrado: true, itens, segundos: 5, ...opcoes }, agora);
}
const item = (idade, id = 1) => ({ texto: 'Product Designer', postLink: 'https://example.org/posts/' + id, idade });

test('datas exatas prevalecem e idades relativas em português e inglês respeitam a semana', () => {
  for (const idade of ['1w','1 sem','há 7 dias','1 week ago','5h','30 min','ontem']) assert.equal(idadeDoItem({ idade }, agora),'recente');
  for (const idade of ['2w','2 semanas','8d','1 mês','1mo']) assert.equal(idadeDoItem({ idade }, agora),'antiga');
  assert.equal(idadeDoItem({ idade:'1w', data:'2026-12-11' }, agora),'antiga');
  assert.equal(idadeDoItem({ data:'2026-12-12' }, agora),'recente');
  assert.equal(idadeDoItem({ data:'2026-12-20' }, agora),'incerta');
});

test('retoma uma rota por vez e não encerra no primeiro repetido ou antigo', t => {
  const ler = ambiente(t);
  ler('feed',[item('1d')]);
  const r = ler('feed',[item('1d'),item('2w',2),{...item('1w',3),linksComentarios:['https://example.org/job']}]);
  assert.deepEqual([r.total,r.repetidas,r.antigas,r.parar],[2,1,1,false]);
  assert.deepEqual(ler('feed').itens[1].linksOferta,['https://example.org/job']);
  assert.equal(ler('feed',[item('2w')]).motivo,'janela');
  assert.throws(()=>ler('feed',[]),/ROTA_ENCERRADA/);
  assert.equal(ler('jobs').blocos,0);
});

test('recolhido, sem data ou encerrado não entra como oferta', t => {
  const ler = ambiente(t);
  const r = ler('postagens',[{...item('1d'),recolhido:true},item('?',2),{...item('2d',3),encerrada:true}]);
  assert.deepEqual([r.total,r.parcial,r.recolhidas,r.encerradas,r.semData],[0,true,1,1,1]);
  ler('postagens',[]);
  assert.equal(ler('postagens',[]).motivo,'sem_novidade');
});

test('um teto para cada rota, sem transportar tempo entre elas', t => {
  const ler = ambiente(t);
  for (const [rota,segundos] of [['jobs',900],['postagens',720],['feed',180]]) {
    assert.equal(ler(rota,[item('1h')],{segundos}).motivo,'tempo');
  }
});

test('não salva a página, itens não filtrados nem links para mensagens', t => {
  const ler = ambiente(t);
  assert.throws(()=>ler('jobs',[],{filtrado:false}),/BLOCO_INVALIDO/);
  assert.throws(()=>ler('jobs',[{...item('1d'),mensagem:'privada'}]),/ITEM_NAO_FILTRADO/);
  assert.throws(()=>ler('jobs',[{...item('1d'),linksOferta:['https://example.org/messaging/x']}]),/LINK_NAO_PUBLICO/);
  assert.throws(()=>ler('../outra',[]),/ROTA_INVALIDA/);
  assert.equal(ler('jobs').blocos,0);
});

import { executar as executarSessao } from '../src/linkedin-feed-sessao.js';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('CLI exige ativação, recebe blocos por stdin e recupera duas rotas em separado', t => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'cli-blocos-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const nome of ['perfil','palavras-chave','dorks']) fs.writeFileSync(path.join(dir,nome+'.json'),'{}');
  const cli = fileURLToPath(new URL('../scripts/linkedin-blocos.mjs', import.meta.url));
  let runId='teste';
  const executar = (rota, ...args) => spawnSync(process.execPath, [cli, runId, rota, ...args], {
    env: { ...process.env, VAGAS_SEM_ENV:'1', VAGAS_DIR_CONFIG: dir, VAGAS_DIR_DADOS: dir },
    encoding: 'utf8', input: JSON.stringify({filtrado:true, segundos:7, itens:[item('1d')]})
  });
  assert.match(executar('jobs').stderr,/FEED_DESABILITADO/);
  fs.writeFileSync(path.join(dir,'linkedin-feed.json'),'{"habilitado":true}');
  assert.match(executar('jobs').stderr,/ACEITE_AUSENTE/);
  const lote = {estado:'ativa',origem:'manual',coleta2:{estado:'aceita',aceiteRef:'teste:sim',feedRunId:'teste'}};
  fs.writeFileSync(path.join(dir,'rodada-lote.json'),JSON.stringify(lote));
  assert.match(executar('jobs').stderr,/SESSAO_INATIVA/);
  runId=executarSessao({acao:'iniciar',dirDados:dir,dono:'teste',fuso:'UTC',aceiteRef:'teste:sim',browserLiberadoRef:'teste:livre'}).runId;
  lote.coleta2.feedRunId=runId;
  fs.writeFileSync(path.join(dir,'rodada-lote.json'),JSON.stringify(lote));
  const gravacao = executar('jobs');
  assert.equal(gravacao.status, 0, gravacao.stderr);
  assert.equal(JSON.parse(executar('jobs','--consultar').stdout).itens.length,1);
  assert.equal(JSON.parse(executar('feed','--consultar').stdout).itens.length,0);
  fs.writeFileSync(path.join(dir,'linkedin-feed.json'),'{"habilitado":false}');
  assert.match(executar('jobs').stderr,/FEED_DESABILITADO/);
});

test('resumo único do lote conta aliases reconciliados uma vez e preserva falhas', t => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'resumo-unico-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const nome of ['perfil','palavras-chave','dorks']) fs.writeFileSync(path.join(dir,nome+'.json'),'{}');
  const cli = fileURLToPath(new URL('../scripts/rodada-lote.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [cli, 'resumo_unico'], {
    env: { ...process.env, VAGAS_SEM_ENV:'1', VAGAS_DIR_CONFIG:dir, VAGAS_DIR_DADOS:dir },
    encoding:'utf8', input:JSON.stringify({
      api:{rotas:[{nome:'Origem',ids:['x','y'],estado:'completa'}]},
      linkedin:{rotas:[{nome:'Feed',ids:['x','z'],estado:'parcial',motivo:'login',retomada:'passo 2'}]}
    })
  });
  assert.equal(r.status,0,r.stderr);
  const resumo=JSON.parse(r.stdout);
  assert.deepEqual([resumo.unicas,resumo.repetidas,resumo.parcial,resumo.rotas[1].retomada],[3,1,true,'passo 2']);
});
