import test from 'node:test';
import assert from 'node:assert/strict';
import { contarNovasUnicas, metricasPorFonte } from '../src/metricas-coleta.js';
import { resolverFatoDeFormulario } from '../src/fatos-formulario.js';
import { avaliarEvidenciaWorkday } from '../src/workday.js';

test('brutas, inéditas deduplicadas e prontas são contagens independentes', () => {
  const a = { idExterno: 'portal:42', fonte: 'Portal', idsAlternativos: ['importador:42'], tambemVistoEm: ['Importador'] };
  const b = { idExterno: 'portal:43', fonte: 'Portal', tambemVistoEm: ['Importador'] };
  const contadores = [{ fonte: 'Importador', brutas: 7 }, { fonte: 'Portal', brutas: 2 }];
  const unicas = [a,b,b];
  const anteriores = [{ idExterno: 'importador:42' }];
  assert.deepEqual(metricasPorFonte({ contadores, unicas, anteriores }).Importador,
    { brutas: 7, unicas: 2, novasUnicas: 1, prontas: null });
  assert.deepEqual(metricasPorFonte({ contadores, unicas, prontas: [b] }).Importador,
    { brutas: 7, unicas: 2, novasUnicas: null, prontas: 1 });
  assert.equal(contarNovasUnicas(unicas), null);
  assert.equal(contarNovasUnicas(unicas, anteriores), 1);
});

test('um alias transitivo une duas observações anteriores sem perder as fontes', () => {
  const primeira = { idExterno:'portal:55', fonte:'Fonte A' };
  const segunda = { idExterno:'importador:55', fonte:'Fonte B' };
  const ponte = { ...primeira, idsAlternativos:['importador:55'] };
  assert.equal(contarNovasUnicas([primeira,segunda,ponte], []), 1);
  assert.equal(contarNovasUnicas([primeira,ponte,segunda], [segunda]), 0);
  const porFonte = metricasPorFonte({ unicas:[primeira,segunda,ponte], anteriores:[segunda] });
  assert.equal(porFonte['Fonte A'].novasUnicas, 0);
  assert.equal(porFonte['Fonte B'].unicas, 1);
});

test('o fato mais recente no escopo vence; escolhas diferentes, vencidas e consentimento ficam fora', () => {
  const antigo = { natureza:'fato', escopo:'geral', data:'2026-12-10', fonte:'Perfil validado', rotulos:['Do you use Figma daily?'], valor:false };
  const recente = { ...antigo, escopo:'board:42', data:'2026-12-14', valor:true };
  const perfil = { confirmacoes: { operacionais_formulario: [antigo,recente] } };
  const entrada = { perfil, pergunta:'Do you use Figma daily? *', data:'2026-12-15', alternativas:['Yes','No'] };
  assert.equal(resolverFatoDeFormulario({ ...entrada, ids:['local:board:42'] }).valor, 'Yes');
  assert.equal(resolverFatoDeFormulario({ ...entrada, ids:['board:43'] }).valor, 'No');
  assert.equal(resolverFatoDeFormulario({ ...entrada, ids:['board:42'], alternativas:['Often','Never'] }), null);
  perfil.confirmacoes.operacionais_formulario.push({ ...recente, valor:false });
  assert.deepEqual(resolverFatoDeFormulario({ ...entrada, ids:['board:42'] }), { conflito:true });
  perfil.confirmacoes.operacionais_formulario = [{ ...recente, ate:'2026-12-14' }];
  assert.equal(resolverFatoDeFormulario({ ...entrada, ids:['board:42'] }), null);
  perfil.confirmacoes.operacionais_formulario = [{ ...recente, rotulos:['Você autoriza a assinatura?'] }];
  assert.equal(resolverFatoDeFormulario({ ...entrada, pergunta:'Você autoriza a assinatura?', ids:['board:42'] }), null);
  for (const pergunta of ['Do you certify that all information is true?', 'Do you accept these terms?']) {
    perfil.confirmacoes.operacionais_formulario = [{ ...recente, rotulos:[pergunta] }];
    assert.equal(resolverFatoDeFormulario({ ...entrada, pergunta, ids:['board:42'] }), null);
  }
  perfil.confirmacoes.operacionais_formulario = [{ ...recente, natureza:'decisao' }];
  assert.equal(resolverFatoDeFormulario({ ...entrada, ids:['board:42'] }), null);
});

test('Workday só confirma quando o status está ligado à requisição observada', () => {
  const site = 'https://example.wd12.myworkdayjobs.com';
  const vaga = site + '/Careers/job/City/Designer_R0054321';
  const leitura = { linkVaga:vaga, requisicao:'R0054321', texto:'Candidatura Recebida' };
  assert.equal(avaliarEvidenciaWorkday(vaga, { ...leitura, url:site+'/pt-BR/Careers/userHome' }), 'recebida');
  assert.equal(avaliarEvidenciaWorkday(vaga, { ...leitura, url:site+'/Careers/userHome', requisicao:'R0054322' }), 'identidade_incerta');
  assert.equal(avaliarEvidenciaWorkday(vaga, { ...leitura, url:site+'/Careers/jobTasks/completed/application' }), 'identidade_incerta');
  assert.equal(avaliarEvidenciaWorkday(vaga, { ...leitura, url:vaga+'/apply/applyManually', texto:'Salvar e continuar' }), 'em_preenchimento');
  assert.equal(avaliarEvidenciaWorkday(vaga, { ...leitura, url:vaga+'/apply/applyManually', texto:'Fazer login', camposCredenciaisVisiveis:true }), 'reautenticacao');
  assert.equal(avaliarEvidenciaWorkday(vaga, { ...leitura, url:vaga+'/apply/applyManually', texto:'O endereço é obrigatório', erroValidacaoVisivel:true }), 'erro_validacao');
});
