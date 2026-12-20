#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIR_DADOS } from '../src/config.js';
import { arquivarVagasFechadas } from '../src/vagas-fechadas.js';

export async function main(argv = process.argv.slice(2), saida = t => process.stdout.write(`${t}\n`), dirDados = DIR_DADOS) {
  if (argv.length > 1 || (argv.length === 1 && argv[0] !== '--simular')) throw new Error('ARGUMENTO_INVALIDO');
  const r = await arquivarVagasFechadas(path.resolve(dirDados), { simular: argv.includes('--simular') });
  saida(JSON.stringify({ ok: true, simulado: argv.includes('--simular'), ...r }, null, 1));
  return r;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(e => { process.stderr.write(`${JSON.stringify({ ok: false, erro: /^[A-Z][A-Z0-9_]+$/.test(e.message) ? e.message : 'ARQUIVAR_FECHADAS_FALHOU' })}\n`); process.exitCode = 1; });
}
