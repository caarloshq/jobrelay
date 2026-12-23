#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { avaliarAnuncioPorEvidencia } from '../src/avaliar-anuncio-evidencia.js';

try {
  const entrada = JSON.parse(readFileSync(0, 'utf8'));
  console.log(JSON.stringify(avaliarAnuncioPorEvidencia(entrada), null, 2));
} catch (erro) {
  console.error(/^TRIAGEM_ADERENCIA_|^AVALIACAO_EXIGE_/.test(erro.message) ? erro.message : 'AVALIACAO_ENTRADA_INVALIDA');
  process.exitCode = 1;
}
