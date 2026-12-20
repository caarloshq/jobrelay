import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fs from 'node:fs';
import { chatDia } from '../src/chat-dia.js';

function fixture(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'chat-dia-'));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  const base = { dir, agora:new Date(2026,11,31,23,59), chat:randomUUID() };
  return (acao, extra) => chatDia(acao, { ...base, ...extra });
}
const amanha = new Date(2027,0,1,0,1);
test('pedido e agenda compartilham uma reserva, só o destino executa', t => {
  const rodar = fixture(t);
  const r = rodar('iniciar');
  const destino = { chave:r.chave, chat:randomUUID() };
  assert.equal(r.acao,'criar');
  assert.ok(r.pedido.includes('assumir ' + r.chave));
  assert.equal(rodar('agendada').acao, 'reconciliar');
  assert.throws(() => rodar('assumir',{ chave:r.chave }), /OUTRO_CHAT/);
  assert.equal(rodar('assumir',destino).acao,'executar');
  assert.equal(rodar('assumir',destino).acao,'abrir');
  assert.equal(rodar('iniciar').link,'codex://threads/'+destino.chat);
  assert.throws(() => rodar('fechar',{...destino,chat:randomUUID()}), /OUTRO_CHAT/);
  assert.equal(rodar('agendada',{provedor:'claude'}).acao,'outro_provedor');
  for(let i=0;i<2;i++) rodar('progresso',{...destino,lote:'lote-1',coleta:'c1'});
  rodar('pausar',destino);
  assert.throws(() => rodar('assumir',destino), /DESTINO_INVALIDO/);
  destino.chave = rodar('consultar').chave;
  assert.equal(rodar('agendada').acao,'abrir');
  assert.equal(rodar('iniciar').acao,'retomar');
  rodar('assumir',destino);
  rodar('fechar',destino);
  const volta = rodar('iniciar');
  assert.throws(() => rodar('assumir',destino), /DESTINO_INVALIDO/);
  destino.chave = volta.chave;
  assert.equal(volta.chat,destino.chat);
  assert.deepEqual(volta.coletas,['c1']);
  assert.equal(volta.acao,'retomar');
  assert.equal(rodar('assumir',destino).acao,'executar');
  assert.equal(rodar('iniciar',{agora:amanha}).acao,'transferir');
  rodar('fechar',{...destino,agora:amanha});
  const outro = rodar('iniciar',{agora:amanha});
  assert.equal(outro.acao,'criar');
  assert.equal(outro.lote,'lote-1');
  assert.notEqual(outro.chave,r.chave);
  assert.throws(() => rodar('assumir',{...destino,agora:amanha}),/DESTINO_INVALIDO/);
});
test('recuperação exige reconciliação e invalida a reserva antiga', t => {
  const rodar = fixture(t);
  const chave = rodar('iniciar').chave;
  assert.throws(() => rodar('recuperar',{chave}), /RECONCILIAR/);
  const novo = rodar('recuperar',{chave,lote:'ausencia-confirmada'});
  assert.notEqual(novo.chave,chave);
  assert.throws(() => rodar('assumir',{chave,chat:randomUUID()}),/DESTINO/);
  const destino = {chave:novo.chave,chat:randomUUID()};
  rodar('assumir',destino);
  assert.throws(() => rodar('recuperar',{...destino,lote:'ausencia-confirmada'}), /RECONCILIAR/);
  destino.chave = rodar('reconciliar',{...destino,lote:'executor-encerrado'}).chave;
  assert.equal(rodar('assumir',destino).acao,'executar');
});
test('instalações isoladas e provedor sem suporte não dispara', t => {
  const a=fixture(t), b=fixture(t);
  assert.throws(() => a('iniciar',{provedor:'outro'}),/PROVEDOR/);
  assert.equal(a('consultar').acao,'iniciar');
  const r=a('iniciar',{provedor:'claude'});
  assert.equal(r.link,null);
  assert.notEqual(b('iniciar').chave,r.chave);
});

test('reserva às 23h59 aceita o vínculo após meia-noite sem executar o dia anterior', t => {
  const rodar = fixture(t);
  const { chave } = rodar('iniciar');
  const chat = randomUUID();
  assert.equal(rodar('assumir',{ chave,chat,agora:amanha }).acao,'transferir');
  assert.equal(rodar('iniciar',{agora:amanha}).acao,'criar');
});
test('recupera trava de processo inexistente', t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'trava-dia-'));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  fs.writeFileSync(join(dir,'chat-rodada.json.lock'), '2147483646');
  assert.equal(chatDia('iniciar',{dir}).acao,'criar');
});

test('abertura isolada e retomada curta sem dados da origem ou da fila', t => {
  const rodar = fixture(t);
  const r = rodar('iniciar',{historico:'assunto confidencial'});
  assert.ok(r.pedido.includes(r.objetivo));
  assert.ok(r.pedido.includes(r.chave));
  assert.ok(r.pedido.includes('AGENTS.md'));
  assert.ok(!r.pedido.includes(r.solicitante));
  assert.ok(!r.pedido.includes('assunto confidencial'));
  const destino = {chave:r.chave, chat:randomUUID()};
  assert.equal(rodar('assumir',destino).pedido, undefined);
  rodar('progresso',{...destino,lote:'lote-ficticio',coleta:'fonte-ficticia'});
  assert.equal(rodar('iniciar').pedido, undefined);
  rodar('fechar',destino);
  const volta = rodar('iniciar');
  assert.equal(volta.pedido, 'Retome a rodada ' + volta.chave + '.');
  assert.equal(volta.chat,destino.chat);
  assert.equal(rodar('assumir',{...destino,chave:volta.chave}).acao,'executar');
});
