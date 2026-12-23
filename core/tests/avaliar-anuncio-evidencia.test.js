import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { avaliarAnuncioPorEvidencia } from '../src/avaliar-anuncio-evidencia.js';
import { avaliarRemuneracaoComPolitica, resolverRemuneracaoPorEvidencia } from '../src/salario-evidencia.js';

const url = 'https://empresa.example/jobs/1';
const vaga = { id: 'teste:1', link: url, descricao: 'Remote QA Engineer. Salary 4000 EUR/month.', mercado: 'internacional' };
const certeza = { estado: 'confirmada', fonte: url, trecho: 'Remote QA Engineer' };
const evidencias = { responsabilidades: [{ descricao: 'QA Engineer', central: true, estado: 'atendida', fonte: url, trecho: 'Remote QA Engineer', evidencia: { fonte: 'Perfil sintético', trecho: 'QA Engineer' } }], requisitos: [], confiabilidade: Object.fromEntries(['identidade', 'origem', 'completude', 'atualidade', 'evidencias'].map(campo => [campo, 'confirmada'])), condicoes: Object.fromEntries(['regiao', 'modalidade', 'contrato'].map(campo => [campo, certeza])) };
const politica = piso => ({ pisos: [{ moeda: 'EUR', periodo: 'mes', mercado: 'internacional', minimo: piso }] });

test('política individual em moeda e período configuráveis, sem piso pessoal embutido', () => {
  assert.equal(avaliarAnuncioPorEvidencia({ vaga, evidencias }).acao, 'verificar');
  assert.equal(avaliarAnuncioPorEvidencia({ vaga, evidencias, politica: politica(3000) }).acao, 'aplicar');
  assert.equal(avaliarAnuncioPorEvidencia({ vaga, evidencias, politica: politica(5000) }).acao, 'descartar');
  const encerrada = avaliarAnuncioPorEvidencia({ vaga: { ...vaga, encerrada: true }, evidencias, politica: politica(3000) });
  assert.equal(encerrada.acao, 'descartar');
});

test('valores concorrentes e benefícios não deformam a comparação pública', () => {
  const avaliar = descricao => avaliarRemuneracaoComPolitica(resolverRemuneracaoPorEvidencia({ descricao }), 'internacional', politica(3000).pisos);
  assert.equal(avaliar('Training budget EUR 500/month. Salary 4000 EUR/month.').de, 4000);
  assert.equal(avaliar('EUR 500/month training budget.').ausente, true);
  assert.equal(avaliar('Salary 2000 EUR/month. EUR 4000/month.').conflito, true);
  assert.equal(resolverRemuneracaoPorEvidencia({ descricao: 'Salary EUR 1000 annually.', salarioBruto: { from: 4000, to: 5000, currency: 'EUR', type: 'monthly' } }).conflito, true);
});

test('CLI aceita evidência sintética e política da pessoa, sem autorizar envio', () => {
  const resultado = spawnSync(process.execPath, ['scripts/avaliar-aderencia.mjs'], { input: JSON.stringify({ vaga, evidencias, politica: politica(3000) }), encoding: 'utf8' });
  assert.equal(resultado.status, 0, resultado.stderr);
  assert.equal(JSON.parse(resultado.stdout).acao, 'aplicar');
  const invalido = spawnSync(process.execPath, ['scripts/avaliar-aderencia.mjs'], { input: '{}', encoding: 'utf8' });
  assert.equal(invalido.status, 1);
});
