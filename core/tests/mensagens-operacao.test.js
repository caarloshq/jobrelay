import test from 'node:test';
import assert from 'node:assert/strict';
import { formatarMensagemOperacao } from '../src/mensagens-operacao.js';
test('envios usam texto aprovado sem contagens',()=>{for(const pendentes of [false,true]){const s=formatarMensagemOperacao('envios_fim',{pendentes});assert.doesNotMatch(s,/\d|candidatura|\|/i);assert.match(s,/✅/);}});
test('confirmação não inventa registro ou fechamento de aba',()=>{assert.throws(()=>formatarMensagemOperacao('envio_confirmado',{empresa:'Exemplo',cargo:'Designer'}),/PROVA_ENVIO_AUSENTE/);const s=formatarMensagemOperacao('envio_confirmado',{empresa:'Exemplo',cargo:'Designer',recebimentoConfirmado:true});assert.doesNotMatch(s,/aba|registro/i);assert.match(formatarMensagemOperacao('envio_confirmado',{empresa:'Exemplo',cargo:'Designer',recebimentoConfirmado:true,registroAtualizado:true,abaFechada:true}),/aba da vaga foi fechada/);});
test('atualização só conclui após pós-checagem com nota real integral',()=>{const e={versao:'1.6.0',nota:'## Mudanças\n\nTexto real\n- Item'};assert.throws(()=>formatarMensagemOperacao('update_confirmado',e),/POS_CHECAGEM_AUSENTE/);const s=formatarMensagemOperacao('update_confirmado',{...e,posChecagemConfirmada:true,dadosPreservados:true});assert.ok(s.replace(/^> ?/gm, '').includes(e.nota));assert.match(s,/NOTA DE RELEASE/);assert.throws(()=>formatarMensagemOperacao('update_confirmado',{...e,nota:'',posChecagemConfirmada:true,dadosPreservados:true}),/NOTA_RELEASE_AUSENTE/);});

test('o plano só quantifica currículos quando conhece toda a seleção', () => {
  const plano = dados => formatarMensagemOperacao('plano_preparacao', dados);
  assert.doesNotMatch(plano({ adicionadas: 1, preparar: 1 }), /currículo/);
  const selecao = { adicionadas: 8, preparar: 5, motivo: 'As descrições precisam de revisão.' };
  assert.match(plano({ ...selecao, criar: 3, reutilizar: 2 }), /criar 3 currículos e usar 2 currículos/);
  assert.throws(() => plano({ ...selecao, criar: 2, reutilizar: 2 }), /CONTAGENS_INCOMPATIVEIS/);
});

test('o pedido de aval identifica cada vaga e entrega seu currículo', () => {
  const vaga = { cargo: 'Designer', empresa: 'Exemplo', curriculo: '/curriculos/Designer A.pdf' };
  const aval = vagas => formatarMensagemOperacao('prontas_para_aval', { vagas });
  assert.match(aval([vaga]), /Designer na Exemplo está pronta/);
  assert.match(aval([vaga, { ...vaga, empresa: 'Outra' }]), /Designer na Outra.*Ver currículo/s);
  assert.throws(() => aval([{ ...vaga, curriculo: '' }]), /CAMPO_MENSAGEM_INVALIDO/);
});

test('o resumo distingue busca vazia, descartes e gravação pendente', async () => {
  const { resumoColeta } = await import('../src/rodada-lote.js');
  const dados = { encontradas: 0, compativeis: 0, descartadas: 0 };
  assert.match(resumoColeta(dados), /sem encontrar vagas/);
  assert.match(resumoColeta({ ...dados, encontradas: 2, descartadas: 2 }), /Avaliei 2 vagas/);
  assert.doesNotMatch(resumoColeta({ ...dados, encontradas: 1, pendentesGravacao: 1 }), /sem encontrar|Avaliei/);
});
