// Mostra as capacidades e termos sem fazer requisição de coleta.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, palavras, perfil, DIR_CONFIG } from '../src/config.js';
import { perfilDeDesign, combinarCatalogo } from '../src/fontes-registro.js';
import { DESATIVADAS } from '../src/fontes/gringas.js';
const ler = arquivo => existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) : undefined;
const pessoal = ler(join(DIR_CONFIG, 'catalogo-fontes.json'));
const catalogo = combinarCatalogo(ler(join(RAIZ, 'config/modelos/config/catalogo-fontes.json')) || pessoal, pessoal);
console.log(`Fontes disponíveis; cargo: ${perfil.cargo_alvo || 'a configurar'}`);
console.log(`Consultas: ${(palavras.consultas_estreitas || []).join(', ') || 'a configurar'}`);
for (const f of catalogo.fontes) {
  const aviso = f.nicho === 'design' && !perfilDeDesign(perfil, palavras) ? ' · nicho de design: fora da rodada deste perfil' : DESATIVADAS.has(f.id) ? ' · fora da rodada: o site não permite mais a leitura' : '';
  console.log(`${f.nome}: ${f.modo}${aviso}`);
}
console.log('Disponível não significa ativo ou validado ao vivo. Configure fontes-gringas, fontes-portais, fontes-importadas e empresas-ats. Indeed/Glassdoor importam dados existentes; não iniciam scraper pago.');
