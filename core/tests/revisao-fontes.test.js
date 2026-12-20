import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { revisarFontes, semana } from '../src/revisao-fontes.js';

test('uma revisão por semana local, sem guardar mensagens privadas', t => {
  const dir = mkdtempSync(join(tmpdir(), 'fontes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const estados = [{ fonte: 'TLS', estado: 'falhou', erro: 'TLS: segredo' },
    { fonte: 'Vazia', estado: 'sem_vagas_para_os_termos', lidas: 0 },
    { fonte: 'Incompleta', estado: 'parcial' }, { fonte: 'Lista', estado: 'lida', lidas: 0 }];
  const domingo = new Date(2027, 0, 3, 23, 59);
  assert.equal(semana(domingo), '2026-12-28');
  assert.equal(revisarFontes(dir, [], domingo), null);
  const r = revisarFontes(dir, estados, domingo);
  assert.deepEqual(r.revisar, ['TLS','Incompleta','Lista']);
  assert.doesNotMatch(readFileSync(join(dir, r.nome), 'utf8'), /segredo/);
  assert.equal(revisarFontes(dir, estados, domingo), null);
  assert.equal(revisarFontes(dir, estados, new Date(2027, 0, 4)).inicio, '2027-01-04');
  assert.equal(readdirSync(dir).length, 2);
});
