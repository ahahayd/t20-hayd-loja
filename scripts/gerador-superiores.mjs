/**
 * Gerador de itens superiores e mágicos aleatórios, para abastecer a
 * prateleira do Vendedor.
 *
 * Regras do Livro Básico (cap. 8, Recompensas):
 *  - Tipo do item: 1d6 → 1–3 arma, 4–5 armadura ou escudo, 6 esotérico
 *    (aqui, entre os tipos que o mestre marcou, com esses mesmos pesos).
 *  - Superior: uma rolagem na Tabela 8-5 por melhoria.
 *  - Mágico: um encanto para item menor, dois para médio, três para maior
 *    (Tabela 8-8 para armas, 8-10 para armaduras e escudos).
 *  - "Conta como duas melhorias/dois encantos": os resultados que trazem o
 *    pré-requisito junto (Atroz traz Cruel, Magnífica traz Formidável...).
 *    Sem espaço para os dois, rola de novo.
 *  - Material especial: 1d6 (aço-rubi, adamante, gelo eterno, madeira
 *    Tollon, matéria vermelha, mitral).
 *  - "Apenas escudos" e afins: resultado que não serve no item rola de novo.
 *  - Resultado repetido, em conflito ou "item específico" (91–100) rola de
 *    novo. Itens específicos (Tabelas 8-9 e 8-11) ficam de fora: estão nos
 *    compêndios.
 *
 * Os pré-requisitos, o que cada entrada substitui e as categorias vêm do
 * catálogo do T20 Hayd Itens (o mesmo da janela Itens Superiores). No modo
 * "todo o catálogo", qualquer melhoria/encanto do item entra com a mesma
 * chance, inclusive de outros livros e homebrew, com as mesmas regras.
 */

import { plural } from './plural.mjs';
import { carregarCatalogo, aplicarAprimoramento, dadosAprimorados } from './aprimorar-app.js';

/* ─────────────────────────────────────────────
   Tabelas do Livro Básico
───────────────────────────────────────────── */

/** [até, chave]. "material" rola 1d6 de material; null é item específico. */
const T85_ARMAS = [
  [10, 'atroz'], [13, 'banhado-a-ouro'], [23, 'certeira'], [26, 'cravejado-de-gemas'], [36, 'cruel'],
  [39, 'discreto'], [44, 'equilibrada'], [48, 'harmonizada'], [53, 'injecao-alquimica'], [55, 'macabro'],
  [65, 'macica'], [75, 'material'], [80, 'mira-telescopica'], [90, 'precisa'], [100, 'pungente'],
];
const T85_ARMADURAS = [
  [15, 'ajustada'], [19, 'banhado-a-ouro'], [23, 'cravejado-de-gemas'], [28, 'delicada'], [32, 'discreto'],
  [37, 'espinhos'], [40, 'macabro'], [50, 'material'], [55, 'polida'], [80, 'reforcada'], [90, 'selada'],
  [100, 'sob-medida'],
];
const T85_ESOTERICOS = [
  [4, 'banhado-a-ouro'], [19, 'canalizador'], [23, 'cravejado-de-gemas'], [27, 'discreto'], [42, 'energetico'],
  [57, 'harmonizado-esoterico'], [60, 'macabro'], [69, 'material'], [85, 'poderoso'], [100, 'vigilante'],
];
const T88_ARMAS = [
  [5, 'ameacadora'], [10, 'anticriatura'], [12, 'arremesso'], [14, 'assassina'], [16, 'cacadora'],
  [21, 'congelante'], [23, 'conjuradora'], [28, 'corrosiva'], [30, 'dancarina'], [34, 'defensora'],
  [36, 'destruidora'], [38, 'dilacerante'], [40, 'drenante'], [45, 'eletrica'], [46, 'energetica'],
  [48, 'excruciante'], [53, 'flamejante'], [63, 'formidavel'], [64, 'lancinante'], [72, 'magnifica'],
  [74, 'piedosa'], [76, 'profana'], [78, 'sagrada'], [80, 'sanguinaria'], [82, 'trovejante'],
  [84, 'tumular'], [88, 'veloz'], [90, 'venenosa'], [100, null],
];
const T810_ARMADURAS = [
  [6, 'abascanto'], [10, 'abencoado'], [12, 'acrobatico'], [14, 'alado'], [16, 'animado'],
  [18, 'assustador'], [22, 'caustica'], [32, 'defensor'], [34, 'escorregadio'], [36, 'esmagador'],
  [38, 'fantasmagorico'], [40, 'fortificado'], [44, 'gelido'], [54, 'guardiao'], [56, 'hipnotico'],
  [58, 'ilusorio'], [62, 'incandescente'], [68, 'invulneravel'], [72, 'opaco'], [78, 'protetor'],
  [80, 'refletor'], [84, 'relampejante'], [86, 'reluzente'], [88, 'sombrio'], [90, 'zeloso'], [100, null],
];
const MATERIAIS_D6 = ['aco-rubi', 'adamante', 'gelo-eterno', 'madeira-tollon', 'materia-vermelha', 'mitral'];

/** Tipos de item que o gerador sabe fazer, com o peso do d6 do livro. */
export const TIPOS_BASE = {
  arma: { rotulo: 'Armas', icone: 'fa-khanda', peso: 3 },
  armadura: { rotulo: 'Armaduras', icone: 'fa-shirt', peso: 1 },
  escudo: { rotulo: 'Escudos', icone: 'fa-shield-halved', peso: 1 },
  esoterico: { rotulo: 'Esotéricos', icone: 'fa-wand-sparkles', peso: 1 },
};

/** Encantos por patamar de item mágico. */
export const PATAMARES = { nenhum: 0, menor: 1, medio: 2, maior: 3 };

const d100 = () => Math.floor(Math.random() * 100) + 1;
const naTabela = (tabela, n) => tabela.find(([ate]) => n <= ate)?.[1];
const sortearDe = lista => lista[Math.floor(Math.random() * lista.length)];

/** Tipo do item base pelas marcas do catálogo da loja. */
export function tipoBase(shopItem) {
  const tags = shopItem.filterTags ?? [];
  if (tags.includes('cat:arma')) return 'arma';
  if (tags.includes('equip:escudo')) return 'escudo';
  if (tags.includes('equip:leve') || tags.includes('equip:pesada')) return 'armadura';
  if (tags.includes('equip:esoterico')) return 'esoterico';
  return null;
}

/**
 * Teto de preço da base: o item mundano mais caro do Livro Básico é a
 * armadura completa (T$ 3.000). Acima disso são itens mágicos específicos
 * dos suplementos (Escudo da Ira Vulcânica...), que já vêm prontos.
 */
const TETO_BASE = 5000;

/*
 * O que nunca vai para uma prateleira: itens de origem (Ferramenta agrícola,
 * Martelo de carne...), artefatos e itens dos avatares, e as armas
 * naturais e habilidades de criaturas. Itens mágicos, específicos e
 * litúrgicos podem ser vendidos prontos, mas não servem de base para sortear
 * melhorias e encantos. O teste olha a pasta do item (e as de cima) e o
 * nome do compêndio — o preço não basta: a Exploradora custa T$ 15.
 */
const RE_FORA_DA_LOJA = /itens? de origem|artefato|avatar|habilidade|distin[cç]|arma natural|b[eê]n[cç][aã]os? vamp/i;
const RE_ESPECIFICO = /m[aá]gic|magic|espec[ií]fic|lit[uú]rgic/i;

function caminhoDaPasta(pack, folderId) {
  const nomes = [];
  let f = folderId ? pack.folders?.get(folderId) : null;
  while (f) { nomes.unshift(f.name); f = f.folder; }
  return nomes.join(' / ');
}

/**
 * Classe de uma entrada de compêndio para o Abastecer: 'fora' (nunca à
 * venda), 'especifico' (item mágico/específico, vendido como está) ou
 * 'comum' (mundano, serve de base para superiores e mágicos).
 */
export function classeDaEntrada(pack, e) {
  const lugar = `${pack.collection} ${pack.metadata?.label ?? ''} ${caminhoDaPasta(pack, e.folder)}`;
  const descricao = String(foundry.utils.getProperty(e, 'system.description.value') ?? '');
  if (RE_FORA_DA_LOJA.test(lugar) || /\[\s*item de origem\s*\]/i.test(descricao)) return 'fora';
  if (RE_ESPECIFICO.test(lugar)) return 'especifico';
  return 'comum';
}

/**
 * Bases dos compêndios escolhidos no Abastecer, no mesmo formato dos itens
 * da loja (uuid, nome, imagem, preço e as marcas de tipo). Só itens comuns:
 * nada de origem, artefato ou item mágico/específico.
 */
export async function basesDosCompendios(packIds = []) {
  const out = [];
  for (const id of packIds) {
    const pack = game.packs.get(id);
    if (!pack) continue;
    const indice = await pack.getIndex({ fields: ['system.preco', 'system.tipo', 'folder'] }).catch(() => []);
    for (const e of indice) {
      const preco = Number(foundry.utils.getProperty(e, 'system.preco')) || 0;
      if (!(preco > 0) || preco > TETO_BASE) continue;
      if (classeDaEntrada(pack, e) !== 'comum') continue;
      let filterTags = null;
      if (e.type === 'arma') filterTags = ['cat:arma'];
      else if (e.type === 'equipamento') filterTags = ['cat:equipamento', `equip:${foundry.utils.getProperty(e, 'system.tipo')}`];
      if (!filterTags) continue;
      out.push({ uuid: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, name: e.name, img: e.img, preco, type: e.type, filterTags });
    }
  }
  return out;
}

/** Itens da loja que servem de base: mundanos, com preço. */
export function basesDoCatalogo(catalogoLoja, tipos) {
  const quer = new Set(tipos);
  return catalogoLoja.filter(i => !i.isSpell && i.preco > 0 && i.preco <= TETO_BASE && quer.has(tipoBase(i))
    && !/magic|m[aá]gic/i.test(i.uuid));
}

/* ─────────────────────────────────────────────
   Sorteio das entradas de um item
───────────────────────────────────────────── */

/** A entrada do catálogo serve neste tipo de item? */
function serve(def, tipo) {
  const cats = def?.cats ?? [];
  return cats.includes(tipo) || (def?.tipo === 'melhoria' && cats.includes('geral'));
}

/** "Espinhos" da tabela vira a melhoria certa para armadura ou escudo. */
function chaveDaTabela(chave, tipo) {
  if (chave === 'espinhos') return tipo === 'escudo' ? 'espinhoso-escudo' : 'espinhosa-armadura';
  return chave;
}

/**
 * Tenta pôr uma entrada (e o pré-requisito, se faltar) no item. Devolve
 * quantas vagas usou, ou 0 se não coube/não serve (então rola de novo).
 */
function tentar(cat, item, chave, vagas) {
  const def = cat.obterEntrada(chave);
  if (!def || !serve(def, item.tipo)) return 0;
  if (item.chaves.has(chave)) return 0;
  if (def.conflita?.some(k => item.chaves.has(k))) return 0;
  const pre = (def.prereqs ?? []).filter(k => k !== '*');
  let junto = [];
  if (pre.length) {
    const falta = def.prereqAlternativo
      ? (pre.some(k => item.chaves.has(k)) ? [] : [sortearDe(pre)])
      : pre.filter(k => !item.chaves.has(k));
    junto = falta;
  }
  const custo = 1 + junto.length;
  if (custo > vagas) return 0;
  for (const k of [...junto, chave]) {
    const d = cat.obterEntrada(k);
    if (!d || !serve(d, item.tipo)) return 0;
  }
  for (const k of [...junto, chave]) {
    item.chaves.add(k);
    item.entradas.push({ key: k, tipo: cat.obterEntrada(k).tipo });
  }
  return custo;
}

/** Material especial: 1d6 até achar um que sirva no item (só um por item). */
function tentarMaterial(cat, item, base) {
  if (item.material) return 0;
  const mats = cat.obterMateriais();
  const ordem = [...MATERIAIS_D6].sort(() => Math.random() - 0.5);
  for (const k of ordem) {
    const def = mats[k];
    if (def && cat.materialServeNoItem(def, base)) {
      item.material = k;
      item.entradas.push({ key: k, tipo: 'material' });
      return 1;
    }
  }
  return 0;
}

/** Candidatas do modo "todo o catálogo" para um tipo de entrada. */
function doCatalogo(cat, tipo, tipoEntrada) {
  const todas = tipoEntrada === 'melhoria' ? cat.obterMelhorias() : cat.obterEncantos();
  return Object.entries(todas).filter(([, d]) => serve({ ...d, tipo: tipoEntrada }, tipo)).map(([k]) => k);
}

/**
 * Enche `vagas` de melhorias ou encantos do item, rolando de novo o que
 * não servir (no máximo 60 tentativas por vaga).
 */
function encher(cat, item, base, tipoEntrada, vagas, regra) {
  const tabela = tipoEntrada === 'melhoria'
    ? { arma: T85_ARMAS, armadura: T85_ARMADURAS, escudo: T85_ARMADURAS, esoterico: T85_ESOTERICOS }[item.tipo]
    : { arma: T88_ARMAS, armadura: T810_ARMADURAS, escudo: T810_ARMADURAS }[item.tipo];
  if (!tabela) return;
  const catalogo = regra === 'catalogo' ? doCatalogo(cat, item.tipo, tipoEntrada) : null;
  let falhas = 0;
  while (vagas > 0 && falhas < 60) {
    let usou = 0;
    if (catalogo) {
      const chave = sortearDe(catalogo);
      usou = chave ? tentar(cat, item, chave, vagas) : 0;
    } else {
      const chave = naTabela(tabela, d100());
      if (chave === 'material') usou = tentarMaterial(cat, item, base);
      else if (chave) usou = tentar(cat, item, chaveDaTabela(chave, item.tipo), vagas);
    }
    if (usou) { vagas -= usou; falhas = 0; } else falhas++;
  }
}

/** "Harmonizada" e afins exigem outra entrada: se ficou sozinha, sai. */
function limparExigeOutra(cat, item) {
  const soEla = item.entradas.length === 1 && cat.obterEntrada(item.entradas[0].key)?.prereqs?.includes('*');
  if (soEla) { item.chaves.clear(); item.entradas = []; item.material = null; }
}

/** Escolhe uma opção entre as marcadas (ex.: 1 ou 2 melhorias). */
const umaDas = lista => sortearDe(lista.length ? lista : [0]);

/** Tipo do item pelo d6 do livro, só entre os tipos marcados. */
function sortearTipo(tipos) {
  const pesos = tipos.map(t => TIPOS_BASE[t]?.peso ?? 1);
  let n = Math.random() * pesos.reduce((a, b) => a + b, 0);
  for (let i = 0; i < tipos.length; i++) { n -= pesos[i]; if (n < 0) return tipos[i]; }
  return tipos.at(-1);
}

/* ─────────────────────────────────────────────
   Prévia e criação
───────────────────────────────────────────── */

/**
 * Sorteia `quantos` itens. Não cria nada: devolve a lista para a prévia
 * (e para criar depois exatamente o que o mestre viu).
 * @param {object[]} catalogoLoja  itens da loja (getShopItems)
 * @param {{tipos:string[], melhorias:number[], patamares:string[], regra:'livro'|'catalogo', quantos:number, precoMax:string}} op
 */
export async function sortearItens(catalogoLoja, op) {
  const cat = await carregarCatalogo();
  if (!cat) return { itens: [], aviso: 'O catálogo do T20 Hayd Itens não foi encontrado: instale-o para gerar itens superiores e mágicos.' };
  const bases = op.bases ?? basesDoCatalogo(catalogoLoja ?? [], op.tipos);
  // Só os tipos que têm base nos compêndios escolhidos.
  const tipos = op.tipos.filter(t => TIPOS_BASE[t] && bases.some(b => tipoBase(b) === t));
  if (!tipos.length) return { itens: [], aviso: 'Nenhuma arma, armadura, escudo ou esotérico nesses compêndios para receber melhorias.' };
  const pm = cat.precoMelhorias, pe = cat.precoEncantos;
  const teto = Number(op.precoMax);
  const itens = [];
  let tentativas = 0;
  while (itens.length < op.quantos && tentativas < op.quantos * 30) {
    tentativas++;
    const tipo = sortearTipo(tipos);
    const opcoesBase = bases.filter(b => tipoBase(b) === tipo);
    if (!opcoesBase.length) continue;
    const base = sortearDe(opcoesBase);
    const item = { tipo, base, chaves: new Set(), entradas: [], material: null };
    const nM = umaDas(op.melhorias);
    // Esotérico não tem tabela de encantos no Livro Básico.
    const nE = tipo === 'esoterico' ? 0 : PATAMARES[umaDas(op.patamares)] ?? 0;
    // Para "conta como dois" saber se cabe, a base precisa dos campos do item.
    const baseDoc = { type: base.type, system: { tipo: { arma: undefined, armadura: 'leve', escudo: 'escudo', esoterico: 'esoterico' }[tipo] } };
    if (tipo === 'armadura' && (base.filterTags ?? []).includes('equip:pesada')) baseDoc.system.tipo = 'pesada';
    encher(cat, item, baseDoc, 'melhoria', nM, op.regra);
    encher(cat, item, baseDoc, 'encanto', nE, op.regra);
    limparExigeOutra(cat, item);
    if (!item.entradas.length) continue;

    const melhorias = item.entradas.filter(e => e.tipo !== 'encanto').length;
    const encantos = item.entradas.filter(e => e.tipo === 'encanto').length;
    const custoMat = item.material ? cat.precoDaVariante(cat.obterMateriais()[item.material], cat.varianteInicial(cat.obterMateriais()[item.material], baseDoc)) : 0;
    const preco = Math.round((base.preco + pm(melhorias) + pe(encantos) + custoMat) * 100) / 100;
    if (op.precoMax !== '' && Number.isFinite(teto) && teto > 0 && preco > teto) continue;

    const nome = e => (e.tipo === 'material' ? cat.obterMateriais()[e.key]?.nome : cat.obterEntrada(e.key)?.nome) ?? e.key;
    itens.push({
      tipo, base, preco, melhorias, encantos, material: item.material,
      entradas: item.entradas.map(e => ({ ...e, nome: nome(e) })),
      patamar: ['', 'menor', 'medio', 'maior'][encantos] ?? (encantos ? 'maior' : ''),
    });
  }
  const aviso = itens.length < op.quantos
    ? `Só deu para sortear ${itens.length} de ${plural(op.quantos, 'item', 'itens')} com essas escolhas${op.precoMax !== '' ? ' e esse preço máximo' : ''}.`
    : null;
  return { itens, aviso };
}

/**
 * Cria os itens sorteados na prateleira do ator, com as melhorias,
 * encantos e material aplicados (T20 Hayd Itens) e o preço certo.
 * @returns {Promise<Item[]>}
 */
/** Escolhas de um item sorteado no formato da janela de aprimorar (sel). */
function calcDoSorteado(cat, it, doc) {
  const sel = it.entradas.map(e => {
      if (e.tipo === 'material') {
        const def = cat.obterMateriais()[e.key];
        const variante = cat.varianteInicial(def, doc);
        return { key: e.key, tipo: 'material', nome: def.nome, especial: !!def.especial,
          beneficio: cat.beneficioDaVariante(def, variante), custo: cat.precoDaVariante(def, variante) };
      }
      const def = cat.obterEntrada(e.key);
      return { key: e.key, tipo: def.tipo, nome: def.nome, especial: !!def.especial, beneficio: def.beneficio ?? '', custo: 0 };
  });
  return { sel, precoFinal: it.preco, totalM: it.melhorias, totalE: it.encantos };
}

/**
 * Monta os itens sorteados em memória, já aprimorados, sem gravar nada.
 * Quem chama cria todos de uma vez (createEmbeddedDocuments com keepId).
 * Os que só dão pelo caminho antigo (T20 Hayd Itens desatualizado) voltam
 * em `lentos`, para criarItens.
 * @returns {Promise<{dados: Array<{data:object, it:object}>, lentos: object[]}>}
 */
export async function montarItens(ator, itens) {
  const cat = await carregarCatalogo();
  const dados = [];
  const lentos = [];
  for (const it of itens) {
    const doc = await fromUuid(it.base.uuid).catch(() => null);
    if (!doc) continue;
    const data = await dadosAprimorados(ator, doc, calcDoSorteado(cat, it, doc));
    if (data) dados.push({ data, it });
    else lentos.push(it);
  }
  return { dados, lentos };
}

/** Caminho antigo, item a item (várias gravações por item). */
export async function criarItens(ator, itens) {
  const cat = await carregarCatalogo();
  const criados = [];
  for (const it of itens) {
    const doc = await fromUuid(it.base.uuid).catch(() => null);
    if (!doc) continue;
    const item = await aplicarAprimoramento(ator, { origem: 'loja', doc, uuid: it.base.uuid, qtdAlvo: 1 }, calcDoSorteado(cat, it, doc));
    if (item) criados.push({ item, it });
  }
  return criados;
}
