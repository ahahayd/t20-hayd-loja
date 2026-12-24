/**
 * "Abastecer prateleira" do Vendedor: põe itens na prateleira de uma vez,
 * a partir de:
 *  - compêndios de itens (sorteando N itens das categorias escolhidas,
 *    com um teto de preço opcional);
 *  - uma tabela aleatória (RollTable) do mundo ou de compêndio, rolada
 *    N vezes;
 *  - magias escolhidas, que entram já prontas como poção/óleo/granada ou
 *    pergaminho (o jogador nunca vê "magia" na prateleira).
 *
 * Cada peça entra com a quantidade escolhida (número ou rolagem), que vira
 * também a reposição dela. Opcionalmente, tudo entra não identificado
 * (T20 Hayd Itens). As últimas escolhas ficam guardadas no ator.
 */

import { MODULE_ID } from './main.js';
import { getShopItems, buildSpellConsumableData, spellConsumablePrice, precoDisplay } from './shop-app.js';
import { TIPOS_ESTOQUE, mesmaPeca, itemIlimitado, qtdEmEstoque, reposicaoValida } from './mercador.mjs';
import { identificacaoDisponivel, mudancasParaEsconder, aplicarEmDados, nomeComAdjetivo } from './identificacao.mjs';
import { PATAMARES, sortearItens, criarItens, montarItens, basesDosCompendios, classeDaEntrada } from './gerador-superiores.mjs';

const FLAG = 'abastecer';
const esc = v => foundry.utils.escapeHTML(String(v ?? ''));
const normalizar = s => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const CATEGORIAS = [
  { chave: 'arma', rotulo: 'Armas', icone: 'fa-khanda' },
  { chave: 'equipamento', rotulo: 'Equipamentos', icone: 'fa-shield-halved' },
  { chave: 'consumivel', rotulo: 'Consumíveis', icone: 'fa-flask' },
  { chave: 'tesouro', rotulo: 'Tesouros', icone: 'fa-gem' },
];

const CIRCULOS = ['1', '2', '3', '4', '5'];
const TIPOS_MAGIA = [['arc', 'Arcana'], ['div', 'Divina'], ['uni', 'Universal']];
const ESCOLAS = [
  ['abj', 'Abjuração'], ['adv', 'Adivinhação'], ['con', 'Convocação'], ['enc', 'Encantamento'],
  ['evo', 'Evocação'], ['ilu', 'Ilusão'], ['nec', 'Necromancia'], ['tra', 'Transmutação'],
];

/** Valor de uma marca da magia no catálogo da loja ("circulo:1" → "1"). */
const marcaDe = (magia, prefixo) => (magia.filterTags ?? []).find(t => t.startsWith(`${prefixo}:`))?.slice(prefixo.length + 1) ?? '';

/** A magia passa nos filtros? Grupo sem nada marcado não filtra. */
function magiaPassa(magia, { circulos = [], tiposMagia = [], escolas = [] }) {
  if (circulos.length && !circulos.includes(String(magia.spellCirculo))) return false;
  if (tiposMagia.length && !tiposMagia.includes(marcaDe(magia, 'stipo'))) return false;
  if (escolas.length && !escolas.includes(marcaDe(magia, 'escola'))) return false;
  return true;
}

const PADRAO = {
  fonte: 'compendio',
  packs: null,          // null: os do sistema
  categorias: ['arma', 'equipamento', 'consumivel', 'tesouro'],
  diferentes: 10,
  precoMax: '',
  tabela: '',
  rolagens: 5,
  magias: [],
  modoMagias: 'sortear',  // sortear pelos filtros | mao (escolher na lista)
  circulos: ['1'],
  tiposMagia: [],
  escolas: [],
  quantasMagias: 6,       // vazio: todas as que passam nos filtros
  forma: 'pocao',
  // Compêndios: algumas armas/armaduras podem vir superiores ou mágicas
  comSuperiores: false,
  quantosSup: 3,              // além dos itens comuns
  nMelhorias: ['1', '2'],     // marcados: cada item sorteia entre eles
  patamares: ['nenhum'],
  qtd: '1d4',
  substituir: false,
  oculto: false,
  pctOculto: 100,          // % dos itens mágicos que vêm não identificados
  adjetivo: false,
};

/**
 * Item mágico (o que pode vir não identificado): encantado, mágico
 * específico (pasta de itens mágicos/específicos do compêndio), poção ou
 * pergaminho. Item comum ou só superior (melhorias) não.
 */
function ehMagico(dados, { especifico = false } = {}) {
  if (especifico) return true;
  if (dados?.flags?.['t20-hayd-itens']?.encantos?.length) return true;
  if ((dados?.flags?.[MODULE_ID]?.aprimoramentos?.entradas ?? []).some(e => e.tipo === 'encanto')) return true;
  return dados?.type === 'consumivel' && /^\s*(po[cç][aã]o|pergaminho)\b/i.test(dados?.name ?? '');
}

/**
 * Item mágico específico que não é consumível (arma, armadura, acessório):
 * raro, entra como peça única — uma unidade, sem reposição.
 */
function ehUnico(dados, especifico) {
  return !!especifico && dados?.type !== 'consumivel';
}

/** Quantos de `total` mágicos esconder com `pct`%: ao menos um, se pct > 0. */
function quantosEsconder(total, pct) {
  const p = Math.min(100, Math.max(0, Number(pct ?? 100)));
  if (!total || !p) return 0;
  return Math.min(total, Math.max(1, Math.round(total * p / 100)));
}

function embaralhar(lista) {
  const c = [...lista];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}

function nomeDoPacote(pack) {
  const id = pack.metadata.packageName;
  if (pack.metadata.packageType === 'system') return game.system.title;
  if (pack.metadata.packageType === 'world') return 'Mundo';
  return game.modules.get(id)?.title ?? id;
}

/** Tabelas aleatórias do mundo e dos compêndios. */
async function listarTabelas() {
  const doMundo = game.tables.map(t => ({ uuid: t.uuid, nome: t.name, grupo: 'Mundo' }));
  const dosPacks = [];
  for (const pack of game.packs.filter(p => p.documentName === 'RollTable')) {
    const indice = await pack.getIndex().catch(() => []);
    for (const e of indice) dosPacks.push({ uuid: e.uuid ?? `Compendium.${pack.collection}.RollTable.${e._id}`, nome: e.name, grupo: pack.title });
  }
  return [...doMundo, ...dosPacks].sort((a, b) => a.grupo.localeCompare(b.grupo, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/* ─────────────────────────────────────────────
   Diálogo
───────────────────────────────────────────── */

export async function abrirAbastecer(ator) {
  const salvo = { ...PADRAO, ...(ator.getFlag(MODULE_ID, FLAG) ?? {}) };
  if (!['compendio', 'tabela', 'magias'].includes(salvo.fonte)) salvo.fonte = 'compendio';
  // Só os compêndios com algo à venda (com preço): Raças, Classes e Poderes ficam de fora.
  const packs = [];
  for (const p of game.packs.filter(p => p.documentName === 'Item')) {
    const indice = await p.getIndex({ fields: ['system.preco', 'folder'] }).catch(() => []);
    const n = indice.filter(e => TIPOS_ESTOQUE.has(e.type) && Number(foundry.utils.getProperty(e, 'system.preco')) > 0
      && classeDaEntrada(p, e) !== 'fora').length;
    if (n) packs.push({ pack: p, n });
  }
  const marcados = new Set(salvo.packs ?? packs.filter(({ pack }) => pack.metadata.packageType === 'system').map(({ pack }) => pack.collection));
  const tabelas = await listarTabelas();
  const catalogo = await getShopItems().catch(() => []);
  const magias = catalogo.filter(i => i.isSpell)
    .sort((a, b) => (a.spellCirculo - b.spellCirculo) || a.name.localeCompare(b.name, 'pt-BR'));
  const magiasMarcadas = new Set(salvo.magias ?? []);
  const comIdentificacao = identificacaoDisponivel();

  const listaPacks = packs.map(({ pack: p, n }) => `
    <label class="ab-opcao"><input type="checkbox" name="packs" value="${esc(p.collection)}" ${marcados.has(p.collection) ? 'checked' : ''}>
      <span>${esc(p.title)}</span><small>${esc(nomeDoPacote(p))} · ${n} itens</small></label>`).join('');
  const listaCats = CATEGORIAS.map(c => `
    <label class="ab-chip"><input type="checkbox" name="categorias" value="${c.chave}" ${salvo.categorias.includes(c.chave) ? 'checked' : ''}>
      <i class="fa-solid ${c.icone}"></i> ${c.rotulo}</label>`).join('');
  let grupoAtual = null;
  const opcoesTabela = tabelas.map(t => {
    let abre = '';
    if (t.grupo !== grupoAtual) { abre = `${grupoAtual === null ? '' : '</optgroup>'}<optgroup label="${esc(t.grupo)}">`; grupoAtual = t.grupo; }
    return `${abre}<option value="${esc(t.uuid)}" ${t.uuid === salvo.tabela ? 'selected' : ''}>${esc(t.nome)}</option>`;
  }).join('') + (grupoAtual === null ? '' : '</optgroup>');
  const rotuloTipo = Object.fromEntries(TIPOS_MAGIA);
  const listaMagias = magias.map(m => `
    <label class="ab-opcao" data-busca="${esc(normalizar(m.name))}" data-circulo="${m.spellCirculo}" data-tipo="${esc(marcaDe(m, 'stipo'))}" data-escola="${esc(marcaDe(m, 'escola'))}"><input type="checkbox" name="magias" value="${esc(m.uuid)}" ${magiasMarcadas.has(m.uuid) ? 'checked' : ''}>
      <span>${esc(m.name)}</span><small>${m.spellCirculo}º · ${rotuloTipo[marcaDe(m, 'stipo')] ?? '—'} · ${precoDisplay(spellConsumablePrice(m.spellCustoPM))}</small></label>`).join('');
  const chipsDe = (nome, opcoes, marcados) => opcoes.map(([valor, rotulo]) => `
    <label class="ab-chip"><input type="checkbox" name="${nome}" value="${valor}" ${marcados.includes(valor) ? 'checked' : ''}> ${rotulo}</label>`).join('');
  const melhoriasChips = ['0', '1', '2', '3', '4'].map(n => `
    <label class="ab-chip"><input type="checkbox" name="nMelhorias" value="${n}" ${salvo.nMelhorias.includes(n) ? 'checked' : ''}> ${n === '0' ? 'Nenhuma' : n}</label>`).join('');
  const rotulosPatamar = { nenhum: 'Nenhum', menor: 'Menor · 1', medio: 'Médio · 2', maior: 'Maior · 3' };
  const patamaresChips = Object.keys(PATAMARES).map(k => `
    <label class="ab-chip"><input type="checkbox" name="patamares" value="${k}" ${salvo.patamares.includes(k) ? 'checked' : ''}> ${rotulosPatamar[k]}</label>`).join('');
  const modo = (valor, icone, rotulo) => `
    <label class="ab-chip ab-modo"><input type="radio" name="modoMagias" value="${valor}" ${salvo.modoMagias === valor ? 'checked' : ''}><i class="fa-solid ${icone}"></i> ${rotulo}</label>`;

  const fonte = (valor, icone, rotulo) => `
    <label class="ab-fonte"><input type="radio" name="fonte" value="${valor}" ${salvo.fonte === valor ? 'checked' : ''}><i class="fa-solid ${icone}"></i> ${rotulo}</label>`;

  const content = `
    <form class="t20-loja-abastecer" autocomplete="off">
      <div class="ab-fontes" role="radiogroup" aria-label="De onde vêm os itens">
        ${fonte('compendio', 'fa-book', 'Compêndios')}
        ${fonte('tabela', 'fa-table-list', 'Tabela aleatória')}
        ${fonte('magias', 'fa-flask', 'Magias prontas')}
      </div>

      <section class="ab-painel" data-fonte="compendio">
        <p class="t20g-apoio">Sorteia itens dos compêndios marcados.</p>
        <div class="ab-lista">${listaPacks || '<p class="t20g-apoio">Nenhum compêndio de itens.</p>'}</div>
        <div class="ab-chips">${listaCats}</div>
        <div class="ab-grade">
          <label class="vd-campo-rotulado"><span>Itens diferentes</span><input type="number" name="diferentes" min="1" max="200" value="${esc(salvo.diferentes)}"></label>
          <label class="vd-campo-rotulado"><span>Preço máximo (T$)</span><input type="number" name="precoMax" min="0" value="${esc(salvo.precoMax)}" placeholder="sem teto"></label>
        </div>

        <div class="ab-superiores">
          <label class="mc-linha ab-pergunta"><input type="checkbox" name="comSuperiores" ${salvo.comSuperiores ? 'checked' : ''}>
            <span><b>Algumas armas e armaduras podem vir com melhorias ou encantos?</b></span></label>
          <div class="ab-superiores-opcoes">
            <p class="t20g-apoio">Entram <b>além</b> dos itens comuns, sorteados como na rolagem de tesouro do livro (Tabelas 8-5, 8-8 e 8-10): pré-requisitos vêm juntos e o preço já sai certo.</p>
            <div class="ab-filtros">
              <span class="ab-filtro-rotulo">Quantos</span><div><input type="number" class="ab-num" name="quantosSup" min="1" max="50" value="${esc(salvo.quantosSup)}"></div>
              <span class="ab-filtro-rotulo">Melhorias</span><div class="ab-chips">${melhoriasChips}</div>
              <span class="ab-filtro-rotulo">Encantos</span><div class="ab-chips">${patamaresChips}</div>
            </div>
            <p class="t20g-apoio ab-dica-filtro">Marque mais de uma opção para variar: cada item sorteia entre as marcadas.</p>
          </div>
        </div>
      </section>

      <section class="ab-painel" data-fonte="tabela">
        <p class="t20g-apoio">Rola a tabela e põe na prateleira os itens que saírem (resultados de texto são ignorados).</p>
        <div class="ab-grade">
          <label class="vd-campo-rotulado ab-largo"><span>Tabela</span><select name="tabela">${opcoesTabela || '<option value="">Nenhuma tabela aleatória</option>'}</select></label>
          <label class="vd-campo-rotulado"><span>Rolagens</span><input type="number" name="rolagens" min="1" max="100" value="${esc(salvo.rolagens)}"></label>
        </div>
      </section>

      <section class="ab-painel" data-fonte="magias">
        <p class="t20g-apoio">As magias entram prontas, na versão básica e pelo preço do livro (T$ 30 × PM²): como poção (ou óleo e granada, conforme a magia) ou como pergaminho.</p>
        <div class="ab-grade">
          <div class="ab-modos" role="radiogroup" aria-label="Como escolher as magias">
            ${modo('sortear', 'fa-dice', 'Sortear pelos filtros')}
            ${modo('mao', 'fa-hand-pointer', 'Escolher à mão')}
          </div>
          <label class="vd-campo-rotulado"><span>Forma</span><select name="forma">
            <option value="pocao" ${salvo.forma === 'pocao' ? 'selected' : ''}>Poção / óleo / granada</option>
            <option value="pergaminho" ${salvo.forma === 'pergaminho' ? 'selected' : ''}>Pergaminho</option>
          </select></label>
        </div>
        <div class="ab-filtros">
          <span class="ab-filtro-rotulo">Círculo</span><div class="ab-chips">${chipsDe('circulos', CIRCULOS.map(c => [c, `${c}º`]), salvo.circulos)}</div>
          <span class="ab-filtro-rotulo">Tipo</span><div class="ab-chips">${chipsDe('tiposMagia', TIPOS_MAGIA, salvo.tiposMagia)}</div>
          <span class="ab-filtro-rotulo">Escola</span><div class="ab-chips">${chipsDe('escolas', ESCOLAS, salvo.escolas)}</div>
        </div>
        <p class="t20g-apoio ab-dica-filtro">Grupo sem nada marcado vale como "todos". <b class="ab-contagem"></b></p>
        <div class="ab-so-sorteio">
          <label class="vd-campo-rotulado" data-tooltip="Quantas magias diferentes sortear entre as que passam nos filtros. Vazio: todas elas.">
            <span>Quantas magias</span><input type="number" name="quantasMagias" min="1" max="300" value="${esc(salvo.quantasMagias)}" placeholder="todas">
          </label>
        </div>
        <div class="ab-so-mao">
          <div class="ab-grade">
            <label class="vd-campo-rotulado"><span>Buscar magia</span><input type="search" class="ab-busca" placeholder="Nome da magia"></label>
            <div class="ab-acoes-lista">
              <button type="button" class="t20g-btn t20g-btn--fantasma ab-marcar-visiveis"><i class="fa-solid fa-check-double"></i> Marcar as visíveis</button>
              <button type="button" class="t20g-btn t20g-btn--fantasma ab-desmarcar"><i class="fa-solid fa-xmark"></i> Desmarcar</button>
            </div>
          </div>
          <div class="ab-lista ab-lista--magias">${listaMagias || '<p class="t20g-apoio">Nenhuma magia nas fontes da loja.</p>'}</div>
        </div>
      </section>

      <div class="ab-comum">
        <label class="vd-campo-rotulado" data-tooltip="Quantas unidades de cada item. Um número (3) ou uma rolagem (1d4). Vira também a reposição do item.">
          <span>Quantidade de cada</span><input type="text" name="qtd" value="${esc(salvo.qtd)}">
        </label>
        <div class="ab-marcas">
          <label class="mc-linha"><input type="checkbox" name="substituir" ${salvo.substituir ? 'checked' : ''}><span>Esvaziar a prateleira antes</span></label>
          ${comIdentificacao ? `<label class="mc-linha" data-tooltip="Só os itens mágicos (encantados, mágicos específicos, poções e pergaminhos) entram com nome e descrição genéricos (T20 Hayd Itens). Os jogadores podem tentar identificar na loja ou perguntar ao vendedor."><input type="checkbox" name="oculto" ${salvo.oculto ? 'checked' : ''}><span>Itens mágicos não identificados</span></label>
          <label class="mc-linha ab-adjetivo ab-pct-oculto" data-tooltip="Quantos dos itens mágicos vêm não identificados. 100%: todos. 10%: só um ou outro, que nem o vendedor sabe o que faz."><span>Quantos deles</span><input type="number" name="pctOculto" min="0" max="100" step="5" value="${Number(salvo.pctOculto ?? 100)}"><span>%</span></label>
          <label class="mc-linha ab-adjetivo" data-tooltip="Em vez de &quot;Arma não identificada&quot;, o nome ganha um adjetivo sorteado: Adaga bonita, Espada ornamentada, Machado táurico empoeirado."><input type="checkbox" name="adjetivo" ${salvo.adjetivo ? 'checked' : ''}><span>Nome com adjetivo (Adaga bonita, Arco longo incrustado)</span></label>` : ''}
        </div>
      </div>
    </form>`;

  const opcoes = await Dialog.prompt({
    title: `Abastecer prateleira — ${ator.name}`,
    content,
    label: 'Abastecer',
    rejectClose: false,
    options: { width: 600, classes: ['dialog', 't20-loja-abastecer-janela'] },
    render: html => {
      const el = html[0] ?? html;
      // Filtros de magia: escondem da lista o que não passa e contam o que sobra.
      const marcados = n => [...el.querySelectorAll(`[name="${n}"]:checked`)].map(i => i.value);
      const atualizar = () => {
        const f = { circulos: marcados('circulos'), tiposMagia: marcados('tiposMagia'), escolas: marcados('escolas') };
        const q = normalizar(el.querySelector('.ab-busca')?.value).trim();
        let passam = 0;
        for (const li of el.querySelectorAll('.ab-lista--magias .ab-opcao')) {
          const ok = (!f.circulos.length || f.circulos.includes(li.dataset.circulo))
            && (!f.tiposMagia.length || f.tiposMagia.includes(li.dataset.tipo))
            && (!f.escolas.length || f.escolas.includes(li.dataset.escola));
          if (ok) passam++;
          li.hidden = !ok || (!!q && !li.dataset.busca.includes(q));
        }
        const contagem = el.querySelector('.ab-contagem');
        if (contagem) contagem.textContent = `${passam} magia(s) passam nos filtros.`;
      };
      el.querySelectorAll('[name="circulos"], [name="tiposMagia"], [name="escolas"]').forEach(i => i.addEventListener('change', atualizar));
      el.querySelector('.ab-busca')?.addEventListener('input', atualizar);
      el.querySelector('.ab-marcar-visiveis')?.addEventListener('click', () => {
        for (const i of el.querySelectorAll('.ab-lista--magias .ab-opcao:not([hidden]) input')) i.checked = true;
      });
      el.querySelector('.ab-desmarcar')?.addEventListener('click', () => {
        for (const i of el.querySelectorAll('.ab-lista--magias input')) i.checked = false;
      });
      atualizar();

      // A janela nasce com a altura do primeiro desenho; quando o conteúdo
      // muda (outra aba, prévia), ela se re-mede e o Foundry a mantém na tela.
      const reajustar = () => requestAnimationFrame(() => {
        const app = Object.values(ui.windows).find(w => (w.element?.[0] ?? w.element)?.contains?.(el));
        try { app?.setPosition({ height: 'auto' }); } catch { /* janela já fechada */ }
      });
      el.querySelectorAll('[name="fonte"], [name="modoMagias"], [name="comSuperiores"], [name="categorias"]').forEach(i => i.addEventListener('change', reajustar));

    },
    callback: html => {
      const el = html[0] ?? html;
      const valor = n => el.querySelector(`[name="${n}"]`)?.value ?? '';
      const marcadosDe = n => [...el.querySelectorAll(`[name="${n}"]:checked`)].map(i => i.value);
      return {
        fonte: el.querySelector('[name="fonte"]:checked')?.value ?? 'compendio',
        packs: marcadosDe('packs'),
        categorias: marcadosDe('categorias'),
        diferentes: Math.max(1, Math.floor(Number(valor('diferentes')) || 1)),
        precoMax: valor('precoMax'),
        tabela: valor('tabela'),
        rolagens: Math.max(1, Math.floor(Number(valor('rolagens')) || 1)),
        magias: marcadosDe('magias'),
        modoMagias: el.querySelector('[name="modoMagias"]:checked')?.value ?? 'sortear',
        circulos: marcadosDe('circulos'),
        tiposMagia: marcadosDe('tiposMagia'),
        escolas: marcadosDe('escolas'),
        quantasMagias: valor('quantasMagias') === '' ? '' : Math.max(1, Math.floor(Number(valor('quantasMagias')) || 1)),
        comSuperiores: !!el.querySelector('[name="comSuperiores"]')?.checked,
        quantosSup: Math.max(1, Math.floor(Number(valor('quantosSup')) || 1)),
        nMelhorias: marcadosDe('nMelhorias'),
        patamares: marcadosDe('patamares'),
        forma: valor('forma') || 'pocao',
        qtd: valor('qtd').trim() || '1',
        substituir: !!el.querySelector('[name="substituir"]')?.checked,
        oculto: !!el.querySelector('[name="oculto"]')?.checked,
        pctOculto: Math.min(100, Math.max(0, Math.round(Number(valor('pctOculto') || 100)))),
        adjetivo: !!el.querySelector('[name="adjetivo"]')?.checked,
      };
    },
  });
  if (!opcoes) return;
  if (!reposicaoValida(opcoes.qtd)) return ui.notifications.warn(`"${opcoes.qtd}" não é uma quantidade nem uma rolagem válida (ex.: 3, 1d4).`);
  // As opções sem campo na janela (tiposSup, precoMaxSup) continuam valendo depois de abastecer pela janela.
  const anteriores = ator.getFlag(MODULE_ID, FLAG) ?? {};
  for (const k of ['tiposSup', 'precoMaxSup', 'basesSup']) if (k in anteriores && !(k in opcoes)) opcoes[k] = anteriores[k];
  await ator.setFlag(MODULE_ID, FLAG, opcoes);
  await executar(ator, opcoes);
}

/** Junta as entradas e põe na prateleira, avisando o resultado (sem cartão no chat). */
async function executar(ator, opcoes, { variando = false } = {}) {
  try {
    const { entradas, avisos, magicos = new Set(), unicos = new Set() } = await juntarEntradas(opcoes);
    const tiposSup = tiposDosSuperiores(opcoes);
    const comSup = tiposSup.length > 0;
    if (!entradas.length && !comSup) {
      ui.notifications.warn(avisos[0] ?? 'Nada para pôr na prateleira com essas escolhas.');
      return;
    }
    // Tudo é montado em memória e gravado de uma vez: uma ida ao banco para
    // tirar, uma para somar e uma para criar — e não várias por item, que
    // travavam o mundo para todos enquanto o estoque surgia aos poucos.
    if (opcoes.substituir) {
      const velhos = ator.items.filter(i => TIPOS_ESTOQUE.has(i.type)).map(i => i.id);
      if (velhos.length) await ator.deleteEmbeddedDocuments('Item', velhos);
    }
    const s = comSup ? await montarSuperiores(ator, opcoes, tiposSup) : { dados: [], magicos: [], lentos: [] };
    // Não identificados: só os mágicos, e só a porcentagem escolhida deles
    // (sorteados entre os itens da leva e os superiores/mágicos gerados).
    const esconder = new Set();
    if (opcoes.oculto) {
      const candidatos = [...entradas.filter(e => magicos.has(e) || ehMagico(e)), ...s.magicos.map(m => m.data)];
      for (const c of embaralhar(candidatos).slice(0, quantosEsconder(candidatos.length, opcoes.pctOculto))) esconder.add(c);
    }
    for (const { data, it } of s.magicos) {
      if (esconder.has(data)) aplicarEmDados(data, mudancasParaEsconder(data, { categoria: it.patamar || 'medio', nome: opcoes.adjetivo ? nomeComAdjetivo(data) : '' }));
    }
    const r = entradas.length ? await abastecer(ator, entradas, { ...opcoes, esconder, unicos }) : { criar: [], atualizar: [], novos: 0, somados: 0 };
    if (r.atualizar.length) await ator.updateEmbeddedDocuments('Item', r.atualizar);
    const todos = [...r.criar, ...s.dados];
    if (todos.length) await ator.createEmbeddedDocuments('Item', todos, { keepId: true });
    let sup = s.dados.length;
    if (s.lentos.length) sup += await criarSuperioresLentos(ator, opcoes, s.lentos);
    const partes = [`${r.novos} item(ns) novo(s)`, `${r.somados} somado(s)`];
    if (comSup) partes.push(`${sup} superior(es) ou mágico(s)`);
    ui.notifications.info(`${ator.name}: ${variando ? 'estoque variado, ' : ''}${partes.join(', ')}.`);
    for (const a of avisos) ui.notifications.warn(a);
  } catch (err) {
    console.error(`${MODULE_ID} | Falha ao abastecer a prateleira`, err);
    ui.notifications.error('Não foi possível abastecer a prateleira (veja o console).');
  }
}

/**
 * Tipos de item que podem vir superiores/mágicos: só na fonte Compêndios,
 * com a pergunta marcada, e conforme as categorias (armas; equipamentos
 * trazem armaduras, escudos e esotéricos).
 */
function tiposDosSuperiores(opcoes) {
  if (opcoes.fonte !== 'compendio' || !opcoes.comSuperiores) return [];
  const tipos = [];
  if (opcoes.categorias?.includes('arma')) tipos.push('arma');
  if (opcoes.categorias?.includes('equipamento')) tipos.push('armadura', 'escudo', 'esoterico');
  // `tiposSup` (gravado no ator por script, sem campo na janela): restringe os tipos, ex.: um ferreiro
  // que faz armas, armaduras e escudos superiores, mas não esotéricos.
  // Vale mesmo que a categoria dos comuns seja outra (comuns só armas, superiores também armaduras).
  if (Array.isArray(opcoes.tiposSup) && opcoes.tiposSup.length) return opcoes.tiposSup.filter(t => ['arma', 'armadura', 'escudo', 'esoterico'].includes(t));
  return tipos;
}

/**
 * Sorteia os superiores/mágicos dos mesmos compêndios e monta os dados
 * deles em memória (sem gravar). Peça única: sem reposição; Variar troca
 * estas também. Não identificado só no que é mágico (tem encanto).
 */
async function montarSuperiores(ator, opcoes, tipos) {
  let bases = await basesDosCompendios(opcoes.packs);
  // `basesSup` (só por script): nomes das bases que podem vir superiores (o que aquele ferreiro faz).
  if (Array.isArray(opcoes.basesSup) && opcoes.basesSup.length) {
    const ok = new Set(opcoes.basesSup.map(normalizar));
    bases = bases.filter(b => ok.has(normalizar(b.name)));
  }
  const r = await sortearItens(null, {
    bases, tipos, melhorias: opcoes.nMelhorias.map(Number), patamares: opcoes.patamares,
    // `precoMaxSup` (também só por script): teto de preço dos superiores sorteados.
    regra: 'livro', quantos: opcoes.quantosSup, precoMax: opcoes.precoMaxSup ?? '',
  });
  if (r.aviso) ui.notifications.warn(r.aviso);
  if (!r.itens.length) return { dados: [], lentos: [] };
  const { dados, lentos } = await montarItens(ator, r.itens);
  for (const { data } of dados) foundry.utils.setProperty(data, `flags.${MODULE_ID}.abastecido`, true);
  // Os mágicos (com encanto) podem vir não identificados; quem decide é executar().
  return { dados: dados.map(d => d.data), magicos: dados.filter(d => d.it.encantos > 0), lentos };
}

/** Caminho antigo (T20 Hayd Itens sem montarDadosAprimorados): item a item. */
async function criarSuperioresLentos(ator, opcoes, itens) {
  const criados = await criarItens(ator, itens);
  // Peça única: sem reposição (vendida, sai da prateleira). Variar troca estas também.
  const updates = criados.map(({ item, it }) => {
    const u = { _id: item.id, [`flags.${MODULE_ID}.abastecido`]: true };
    // Não identificado só faz sentido para o que é mágico (tem encanto).
    if (opcoes.oculto && it.encantos > 0 && Math.random() * 100 < (opcoes.pctOculto ?? 100)) Object.assign(u, mudancasParaEsconder(item, { categoria: it.patamar || 'medio', nome: opcoes.adjetivo ? nomeComAdjetivo(item) : '' }));
    return u;
  });
  if (updates.length) await ator.updateEmbeddedDocuments('Item', updates);
  return criados.length;
}

/** O vendedor já foi abastecido alguma vez (há escolhas guardadas para variar)? */
export function podeVariar(ator) {
  return !!ator.getFlag(MODULE_ID, FLAG);
}

/**
 * "Variar estoque": tira da prateleira o que veio do Abastecer (marcado
 * com a flag `abastecido`) e sorteia de novo com as últimas escolhas. O
 * que o mestre pôs à mão fica onde está.
 */
export async function variarEstoque(ator) {
  const salvo = ator.getFlag(MODULE_ID, FLAG);
  if (!salvo) return ui.notifications.warn('Use Abastecer uma vez: Variar repete as escolhas dele.');
  const opcoes = { ...PADRAO, ...salvo, substituir: false };
  const velhos = ator.items.filter(i => TIPOS_ESTOQUE.has(i.type) && i.getFlag(MODULE_ID, 'abastecido')).map(i => i.id);
  if (velhos.length) await ator.deleteEmbeddedDocuments('Item', velhos);
  await executar(ator, opcoes, { variando: true });
}

/* ─────────────────────────────────────────────
   De onde vêm os itens
───────────────────────────────────────────── */

/** Dados crus dos itens a pôr na prateleira, conforme a fonte escolhida. */
async function juntarEntradas(opcoes) {
  if (opcoes.fonte === 'tabela') return doTabela(opcoes);
  if (opcoes.fonte === 'magias') return dasMagias(opcoes);
  return dosCompendios(opcoes);
}

function dadosDaPeca(doc) {
  const dados = doc.toObject();
  delete dados._id;
  foundry.utils.setProperty(dados, `flags.${MODULE_ID}.sourceUuid`, doc.uuid);
  return dados;
}

async function dosCompendios({ packs, categorias, diferentes, precoMax }) {
  const cats = new Set(categorias.filter(c => TIPOS_ESTOQUE.has(c)));
  if (!packs.length) return { entradas: [], avisos: ['Marque ao menos um compêndio.'] };
  if (!cats.size) return { entradas: [], avisos: ['Marque ao menos uma categoria.'] };
  const teto = Number(precoMax);
  const candidatos = [];
  for (const id of packs) {
    const pack = game.packs.get(id);
    if (!pack) continue;
    const indice = await pack.getIndex({ fields: ['system.preco', 'folder'] }).catch(() => []);
    for (const e of indice) {
      if (!cats.has(e.type)) continue;
      // Item de origem, artefato, arma natural: nunca à venda.
      if (classeDaEntrada(pack, e) === 'fora') continue;
      const preco = Number(foundry.utils.getProperty(e, 'system.preco')) || 0;
      if (preco <= 0) continue;
      if (precoMax !== '' && Number.isFinite(teto) && teto > 0 && preco > teto) continue;
      candidatos.push({ pack, id: e._id, especifico: classeDaEntrada(pack, e) === 'especifico' });
    }
  }
  if (!candidatos.length) return { entradas: [], avisos: ['Nenhum item com preço nesses compêndios e categorias.'] };
  const escolhidos = embaralhar(candidatos).slice(0, diferentes);
  const docs = await Promise.all(escolhidos.map(c => c.pack.getDocument(c.id).catch(() => null)));
  const entradas = [];
  const magicos = new Set();
  const unicos = new Set();
  docs.forEach((doc, i) => {
    if (!doc) return;
    const dados = dadosDaPeca(doc);
    entradas.push(dados);
    if (ehMagico(dados, { especifico: escolhidos[i].especifico })) magicos.add(dados);
    if (ehUnico(dados, escolhidos[i].especifico)) unicos.add(dados);
  });
  return { entradas, magicos, unicos, avisos: [] };
}

/** Documento de um resultado de tabela (v13 usa documentUuid; antes, coleção + id). */
async function docDoResultado(r) {
  if (r.documentUuid) return fromUuid(r.documentUuid).catch(() => null);
  const colecao = r.documentCollection, id = r.documentId;
  if (!colecao || !id) return null;
  const pack = game.packs.get(colecao);
  if (pack) return pack.getDocument(id).catch(() => null);
  return game.collections.get(colecao)?.get(id) ?? null;
}

async function doTabela({ tabela, rolagens }) {
  const table = tabela ? await fromUuid(tabela).catch(() => null) : null;
  if (!table) return { entradas: [], avisos: ['Escolha uma tabela aleatória.'] };
  const entradas = [];
  const magicos = new Set();
  const unicos = new Set();
  let ignorados = 0;
  for (let n = 0; n < rolagens; n++) {
    const { results } = await table.roll();
    for (const r of results) {
      const doc = await docDoResultado(r);
      if (doc?.documentName === 'Item' && TIPOS_ESTOQUE.has(doc.type)) {
        const dados = dadosDaPeca(doc);
        entradas.push(dados);
        const pack = doc.pack ? game.packs.get(doc.pack) : null;
        const especifico = !!pack && classeDaEntrada(pack, { folder: doc.folder?.id ?? doc.folder, system: doc.system }) === 'especifico';
        if (ehMagico(dados, { especifico })) magicos.add(dados);
        if (ehUnico(dados, especifico)) unicos.add(dados);
      } else ignorados++;
    }
  }
  const avisos = ignorados ? [`${ignorados} resultado(s) da tabela não eram itens à venda e ficaram de fora.`] : [];
  return { entradas, magicos, unicos, avisos };
}

async function dasMagias(opcoes) {
  const { forma } = opcoes;
  let magias = opcoes.magias;
  if (opcoes.modoMagias === 'sortear') {
    const catalogo = await getShopItems().catch(() => []);
    const candidatas = catalogo.filter(i => i.isSpell && magiaPassa(i, opcoes));
    if (!candidatas.length) return { entradas: [], avisos: ['Nenhuma magia passa nesses filtros.'] };
    const n = opcoes.quantasMagias === '' ? candidatas.length : opcoes.quantasMagias;
    magias = embaralhar(candidatas).slice(0, n).map(m => m.uuid);
  }
  if (!magias.length) return { entradas: [], avisos: ['Marque ao menos uma magia.'] };
  const entradas = [];
  for (const uuid of magias) {
    const magia = await fromUuid(uuid).catch(() => null);
    if (!magia) continue;
    const pm = Math.max(1, Number(magia.system?.ativacao?.custo) || 0);
    const { itemData, dedupeKey } = buildSpellConsumableData(magia, { forma, pm, qty: 1 });
    // A origem é a chave da forma (poção x pergaminho da mesma magia não empilham).
    foundry.utils.setProperty(itemData, `flags.${MODULE_ID}.sourceUuid`, dedupeKey);
    foundry.utils.setProperty(itemData, `flags.${MODULE_ID}.spellDedupeKey`, dedupeKey);
    entradas.push(itemData);
  }
  return { entradas, magicos: new Set(entradas), avisos: [] };
}

/* ─────────────────────────────────────────────
   Pôr na prateleira
───────────────────────────────────────────── */

async function rolarQtd(texto) {
  if (/^\d+$/.test(texto)) return Number(texto);
  return Math.max(0, Math.floor((await new Roll(texto).evaluate()).total));
}

/**
 * Põe as entradas na prateleira: cada uma com a quantidade rolada e a
 * reposição igual ao texto da quantidade. Peças iguais somam.
 */
async function abastecer(ator, entradas, { qtd, substituir, esconder = new Set(), unicos = new Set(), adjetivo }) {
  const criar = [];
  const somar = new Map(); // id → quantidade nova
  let somados = 0;
  for (const bruto of entradas) {
    const dados = foundry.utils.deepClone(bruto);
    delete dados._id;
    if (dados.system && 'equipado' in dados.system && typeof dados.system.equipado !== 'object') dados.system.equipado = false;
    if (esconder.has(bruto)) aplicarEmDados(dados, mudancasParaEsconder(dados, { nome: adjetivo ? nomeComAdjetivo(dados) : '' }));
    // Peça única (mágico específico): uma só, nunca soma com outra igual.
    const unico = unicos.has(bruto);
    const n = unico ? 1 : await rolarQtd(qtd);
    if (n <= 0) continue;

    // Já na prateleira (ou já nesta leva): soma.
    const naLeva = criar.find(c => mesmaPeca({ ...c, getFlag: (m, k) => c.flags?.[m]?.[k] }, dados));
    if (naLeva && unico) continue;
    if (naLeva) {
      naLeva.system.qtd += n;
      // Saiu de novo nesta leva: a reposição acompanha (com número fixo).
      if (/^\d+$/.test(qtd)) naLeva.flags[MODULE_ID].reposicao = String(naLeva.system.qtd);
      continue;
    }
    const igual = substituir ? null : ator.items.find(i => TIPOS_ESTOQUE.has(i.type) && mesmaPeca(i, dados));
    if (igual && unico) continue;
    if (igual) {
      if (!itemIlimitado(igual)) somar.set(igual.id, (somar.get(igual.id) ?? qtdEmEstoque(igual)) + n);
      somados++;
      continue;
    }
    dados.system.qtd = n;
    if (!unico) foundry.utils.setProperty(dados, `flags.${MODULE_ID}.reposicao`, qtd);
    // Marca o que veio do Abastecer: é o que "Variar estoque" troca.
    foundry.utils.setProperty(dados, `flags.${MODULE_ID}.abastecido`, true);
    criar.push(dados);
  }
  const atualizar = [...somar].map(([_id, q]) => ({ _id, 'system.qtd': q }));
  return { criar, atualizar, novos: criar.length, somados };
}
