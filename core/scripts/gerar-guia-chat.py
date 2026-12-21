"""Gera a entrada autocontida de chat exclusivamente das fontes públicas do produto."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from html.parser import HTMLParser

ROOT = Path(__file__).resolve().parents[2]
GUIDE = 'docs/COMECAR-NO-CHAT.md'
MODEL = 'core/config/modelos/config/'


class Onboarding(HTMLParser):
    """Lê os títulos e rótulos efetivamente apresentados nas telas do formulário."""

    def __init__(self):
        super().__init__()
        self.steps = {}
        self.step = None
        self.capture = None
        self.parts = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'section' and 'data-passo' in attrs:
            self.step = attrs['data-passo']
            if self.step.isdigit():
                self.steps[self.step] = []
        if self.step in self.steps and tag in {'h1', 'h2', 'label'}:
            self.capture = tag
            self.parts = []

    def handle_data(self, data):
        if self.capture:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if self.capture == tag:
            value = ' '.join(' '.join(self.parts).split())
            if value:
                self.steps[self.step].append(value)
            self.capture = None
        if tag == 'section':
            self.step = None


def render(root):
    def source_path(name):
        path = root / name
        if not path.exists() and name.startswith('skills/'):
            return root / ('Skills/' + name[len('skills/'):])
        return path

    def read(name):
        return source_path(name).read_text(encoding='utf-8')

    def load(name):
        return json.loads(read(name))

    sources = [
        'docs/chat/GUIA-BASE.md', 'app/onboarding/index.html', 'ONBOARDING.md',
        MODEL + 'catalogo-fontes.json', MODEL + 'fontes-gringas.json',
        MODEL + 'fontes-portais.json', MODEL + 'fontes-importadas.json',
        MODEL + 'empresas-ats.json', MODEL + 'linkedin.json',
        'docs/modelo-notion/quadro.json', 'docs/fontes-e-criterios.md', 'docs/coleta/README.md', 'core/src/liveness.js',
        'skills/adapt-resume/SKILL.md', 'skills/review-escrita/SKILL.md',
        'skills/painel/SKILL.md', 'skills/coletar/SKILL.md', 'skills/onboarding/SKILL.md',
        'core/src/fontes/apify.js', 'core/package.json',
        MODEL + 'modelo-perfil.json', 'core/src/score.js', 'core/src/senioridade.js', 'core/src/frescor.js',
    ]
    hashes = {name: hashlib.sha256(source_path(name).read_bytes()).hexdigest() for name in sources}
    version = load('core/package.json')['version']
    base = read(sources[0]).strip()
    output = [base, f'\n## Versão e referências geradas\n\nVersão do JobRelay: {version}. Conteúdo gerado a partir das fontes públicas da mesma versão.\n']
    parser = Onboarding()
    parser.feed(read('app/onboarding/index.html'))
    output += ['## Perguntas do formulário\n',
               'Use os rótulos e as escolhas abaixo como referência das perguntas reais. No chat, aplique as adaptações descritas no onboarding deste guia. Nunca peça token nem execute a instalação a partir deste bloco.\n']
    for step, labels in parser.steps.items():
        if not labels or int(step) == 0:
            continue
        output.append(f'### Etapa {step}: {labels[0]}\n')
        output.extend(f'- {label}' for label in labels[1:])
        output.append('')
    original = read('ONBOARDING.md')
    excerpt = re.search(r'^## 1\..*?(?=^## Termine)', original, re.M | re.S)
    if not excerpt:
        raise ValueError('Guia de onboarding mudou de estrutura: revisar a adaptação de chat.')
    output += ['## Detalhes originais do onboarding\n',
               'Referência do aplicativo. Mantenha fatos, perguntas, escolhas e condições; comandos, token e ações do navegador valem somente no modo código. As instruções do modo chat acima governam o chat.\n', excerpt.group().strip()]
    linkedin = load(MODEL + 'linkedin.json')
    onboarding_html = read('app/onboarding/index.html')
    screenshots = re.findall(r'<img src="(img/apify/[^"]+)" alt="([^"]+)"', onboarding_html)
    if not screenshots:
        raise ValueError('Imagens da Apify do onboarding não encontradas.')
    output += ['\n## Configuração de Apify\n', f"- Actor oficial: `{linkedin['actor']}`.",
               f"- Limite padrão por busca: {linkedin['limite_por_busca']}. Reduza conforme o saldo gratuito e o preço real.",
               "- País e geoId precisam corresponder. Personalize termos, localização, remoto e recência pelo perfil; não use os valores de exemplo como dados da pessoa.",
               "- Consulte https://apify.com/pricing e https://docs.apify.com/mcp para o plano e a conexão atuais.",
               "- Imagens originais junto à etapa de conexão no início do guia.\n"]
    images = ['### Imagens originais do onboarding', '', 'Apresente as três telas em ordem: botão API, API clients e token.']
    repository = 'https://github.com/caarloshq/jobrelay'
    raw_repository = repository.replace('github.com', 'raw.githubusercontent.com')
    for relative, alt in screenshots:
        source = 'docs/' + relative
        if not (root / source).is_file():
            raise FileNotFoundError(source)
        hashes[source] = hashlib.sha256((root / source).read_bytes()).hexdigest()
        url = f'{raw_repository}/v{version}/{source}'
        images.append(f'![{alt}]({url})\n')
        images.append(f'[Abrir imagem original]({url}) — URL direta: `{url}`\n')
    output[0] = output[0].replace('<!-- IMAGENS_APIFY -->', '\n'.join(images))
    catalog = load(MODEL + 'catalogo-fontes.json')['fontes']
    gringas = {item['provider']: item for item in load(MODEL + 'fontes-gringas.json')['fontes']}
    portais = {item['id']: item for item in load(MODEL + 'fontes-portais.json')['fontes']}
    imported = {item['fonte']: item for item in load(MODEL + 'fontes-importadas.json')['fontes']}
    output += ['\n## Catálogo de fontes vigente\n', f'Total: {len(catalog)} fontes. Consulte conforme perfil e disponibilidade; preserve as opções desativadas e importações opcionais.\n',
               '| Fonte | ID | Modo original | Condição no chat |', '|---|---|---|---|']
    for item in catalog:
        status = 'Busca pública por cargo e localização'
        mode = item['modo']
        if mode == 'api_por_empresa':
            status = 'Busca nas páginas oficiais de empresas deste ATS'
        elif mode == 'importacao_opcional':
            config = imported.get(item['nome'], {})
            status = 'Importação mediante escolha e resultados autorizados' if not config.get('habilitada') else 'Importação autorizada'
        elif item['id'] == 'velrino':
            status = 'Busque nas issues públicas https://github.com/velrino/jobs e valide o anúncio original'
        elif item['id'] == 'linkedin':
            status = 'Busca pública, exportação ou Apify gratuita autorizada'
        elif item.get('nicho') == 'design' or item['id'] == 'dribbble':
            status = 'Busca pública quando o perfil for de design'
        config = gringas.get(item['id'], portais.get(item['id'], {}))
        if config.get('enabled') is False:
            status += '; desativada por padrão no app, complementar mediante escolha'
        output.append(f"| {item['nome']} | {item['id']} | {mode} | {status} |")
    companies = load(MODEL + 'empresas-ats.json')['empresas']
    output += ['\n### Empresas ATS de referência\n', 'Use como ponto de partida conforme a profissão; amplie com empregadores relevantes.\n']
    for provider in sorted({item['provedor'] for item in companies}):
        names = ', '.join(item['org'] for item in companies if item['provedor'] == provider)
        output.append(f'- {provider}: {names}')
    criteria = read('docs/fontes-e-criterios.md')
    output += ['\n## Critérios originais de seleção\n', criteria.split('## Os critérios', 1)[1].strip()]

    origem = read('docs/coleta/README.md').split('## Recuperar o anúncio individual e confirmar inscrição', 1)[1].split('\n## ', 1)[0].strip()
    output[0] = output[0].replace('<!-- VALIDAR_ORIGEM -->', '### Recuperar o anúncio individual e confirmar inscrição\n\n' + origem)

    profile = load(MODEL + 'modelo-perfil.json')
    weights = profile['pesos']
    limits = profile['limites']
    rubric = f'''### Rubrica de compatibilidade

- Título (0–{weights['titulo_max']}): maior peso do termo de título confirmado, sem somar sinônimos.
- Sinais (0–{weights['sinais_max']}): 1,5 por sinal distinto encontrado no anúncio, agrupando equivalentes da lista confirmada. Faça correspondência de palavra ou frase inteira, sem acentos/maiúsculas; aceite plural simples. Não pontue sinônimos inferidos ou conceitos parecidos fora dos grupos confirmados.
- Senioridade (0–{weights['senioridade_max']}): sênior 10, sem rótulo 6, pleno 4, júnior 0. O motor lê nível II como pleno e III como sênior, além dos rótulos explícitos. Pleno passa a 10 se o salário comparável supera a referência atual, ou se internacional e sem salário informado. Para esta promoção e o desconto de mercado, o motor considera internacional moeda diferente de BRL ou indicação de pagamento em dólar, ou descrição de ao menos 200 caracteres com palavras comuns em inglês predominando em mais de 1,5 vez as palavras comuns em português; o ATS estrangeiro sozinho não determina mercado.
- Domínio (0–{weights['dominio_max']}): alta prioridade 10, média 7, demais 3, conforme lista confirmada. Exclua expressões ambíguas da lista de contextos neutros antes de buscar palavras de domínio.
- Frescor (0–{weights['frescor_max']}): até 3 dias = 5; até 7 = 4; até 14 = 2; até 30 ou data desconhecida = 1; acima de 30 = 0. Use data mais recente de publicação/atualização/republicação, nunca data de coleta. Acima de {profile['frescor']['parada_ate']} dias, descarte salvo prazo futuro explícito. Entre {profile['frescor']['recente_ate']+1} e {profile['frescor']['parada_ate']} dias, descarte se a parcela determinística (já com descontos) + {weights['semantico_max']} não puder atingir {profile['frescor']['parada_exige_score_minimo']} pontos.
- Leitura (0–{weights['semantico_max']}): quatro eixos, cada um de 0 a 10. Evidência direta = 10, parcial = 5, ausente/incompatível = 0. Justifique valores intermediários. Sem descrição completa = 0 de leitura.
- Descontos: inglês forte {profile['ingles']['desconto_forte']}, desejável {profile['ingles']['desconto_desejavel']}; mercado fora da prioridade {profile['mercado']['desconto_fora_da_prioridade']} quando ambos estão selecionados. Não desconte duas vezes.
- Total = max(0, min(100, arredondamento da soma menos descontos)). Teto de vaga não validada {limits['teto_nao_validada']}%, fonte Solta {limits['teto_fonte_solta']}%. Teto sem descrição integral 60%. Elegibilidade e vida do anúncio são verificações separadas. Não altere a régua para melhorar o encaixe.'''
    output[0] = output[0].replace('<!-- RUBRICA_SCORE -->', rubric)

    board = load('docs/modelo-notion/quadro.json')
    fields = list(board['propriedades'])
    sheet_fields = ['Vaga', *[field for field in fields if field not in ('Vaga', 'Currículo (caminho)')]]
    options = ['- ' + field + ': ' + ', '.join(option['name'] for option in board['propriedades'][field]['options']) for field in ['Status', 'Resultado', 'Senioridade']]
    header = '\n'.join(['### Campos e valores do painel', '', 'Notion (19): ' + ' | '.join(fields), '', 'Sheets (18): ' + ' | '.join(sheet_fields), '', *options])
    output[0] = output[0].replace('<!-- CABECALHO_PAINEL -->', header)
    output += ['\n## Modelo Notion Puxa Vagas vigente\n',
               'Use este modelo público para recriar o quadro na conta autorizada. Não copie dados pessoais nem o exemplo para a fila real. No Sheets preserve os campos operacionais e adapte os tipos.\n',
               '| Campo | Tipo | Regras/opções |', '|---|---|---|']
    for name, prop in board['propriedades'].items():
        options = ', '.join(option['name'] for option in prop.get('options', []))
        description = ' '.join(filter(None, [prop.get('description'), options])).replace('|', '\\|')
        output.append(f"| {name} | {prop['type']} | {description} |")
    output += ['\n### Visualizações do modelo\n']
    for view in board['visualizacoes']:
        filters = [f.get('value', {}).get('value') for f in view.get('advancedFilter', {}).get('filters', [])]
        filters = ', '.join(value for value in filters if isinstance(value, str))
        sorts = ', '.join(f"{s['property']} ({s['direction']})" for s in view.get('sorts', []))
        output.append(f"- {view['name']} ({view['type']}) — filtros: {filters or 'todos'}; ordem: {sorts or 'padrão'}.")
    output += ['\n### Layout do detalhe\n', 'Preserve Confiança no topo e aplique a barra verde percentual quando suportada.']
    for block in board['layout']['main']:
        if block.get('type') == 'properties':
            for section in block.get('sections', []):
                output.append(f"- {section['name']}: " + ', '.join(item['property'] for item in section['properties']))
    output += ['\n### Contrato JSON do quadro\n', 'Este é o modelo público exato. Se houver ferramenta Notion, converta propriedades, tipos, cores, layout e filtros para os recursos disponíveis. Se houver exemplo no modelo, ele não integra a fila real.\n', '```json', json.dumps(board, ensure_ascii=False, indent=2), '```']
    output += ['\n## Regras canônicas de currículo\n',
               'Referência normativa original da skill adapt-resume. Comandos e arquivos locais valem somente para o modo código.\n',
               read('skills/adapt-resume/SKILL.md').split('\n---\n', 1)[1].strip(),
               '\n## Regras canônicas da revisão de escrita\n',
               'Referência original da skill review-escrita. Comandos de CLI valem somente para o modo código.\n',
               read('skills/review-escrita/SKILL.md').split('\n---\n', 1)[1].strip(),
               '\n## Identidade das fontes\n', 'Hash SHA-256 das fontes usadas para verificar atualização e evitar deriva.\n']
    output.extend(f'- `{name}`: `{digest}`' for name, digest in hashes.items())
    return '\n'.join(output).rstrip() + '\n'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    content = render(args.root)
    target = args.root / GUIDE
    if args.check:
        if not target.is_file() or target.read_text(encoding='utf-8') != content:
            raise SystemExit('Guia de chat desatualizado. Rode python3 core/scripts/gerar-guia-chat.py')
        print('Guia de chat atualizado.')
    else:
        target.write_text(content, encoding='utf-8')
        print(f'Guia de chat gerado: {target}')


if __name__ == '__main__':
    main()
