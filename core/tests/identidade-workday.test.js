import test from 'node:test';
import assert from 'node:assert/strict';
import { extrair } from '../src/busca/extrair-id.js';
import { juntar } from '../src/dedupe.js';

const base = 'https://example.wd12.myworkdayjobs.com';
const a = `${base}/Careers/job/City/Product-Designer_R0054321`;
const b = `${base}/pt-BR/Careers/job/Product-Designer_R0054321/apply/applyManually`;

test('Workday mantém o ID entre a vaga, a etapa e o portal localizado', () => {
  assert.equal(extrair(a)?.idExterno, 'workday:example:R0054321');
  assert.equal(extrair(b)?.idExterno, 'workday:example:R0054321');
  assert.equal(extrair(a.replace('example.wd12', 'other.wd12'))?.idExterno, 'workday:other:R0054321');
  assert.equal(extrair(`${base}/Careers/jobTasks/completed/application`), null);
  assert.equal(extrair('https://ursurp.example/Careers/job/Thing_R0054321'), null);
});

test('dois IDs explícitos do mesmo ATS não colapsam por título ou por região', () => {
  const common = { empresa: 'Example', titulo: 'Product Designer', fonte: 'Solta' };
  const lista = [
    { ...common, idExterno: 'board:a', link: a },
    { ...common, idExterno: 'board:b', link: a.replace('0054321', '0054322') },
    { ...common, idExterno: 'board:c', link: b },
  ];
  const { vagas, colisoes } = juntar(lista);
  assert.equal(vagas.length, 2);
  assert.equal(colisoes, 1);
});
