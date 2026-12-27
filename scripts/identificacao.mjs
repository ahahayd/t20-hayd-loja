/**
 * Itens não identificados à venda (integração com o T20 Hayd Itens).
 *
 * O T20 Hayd Itens guarda um item não identificado assim: o nome e a
 * descrição viram os genéricos, e o original vai para a flag
 * `t20-hayd-itens.naoIdentificado` ({ nome, descricao, categoria, cd }). A
 * loja escreve exatamente esse formato, então o "Tentar identificar" e o
 * "Tornar identificado" do T20 Hayd Itens funcionam depois, na ficha de
 * quem comprou. A lista de nomes genéricos é a mesma do T20 Hayd Itens.
 */

import { apagarChave, ehV14 } from './versao.mjs';

const ITENS = 't20-hayd-itens';
const FLAG = 'naoIdentificado';
const LOJA = 't20-hayd-loja';
/** Personagens (ids de ator) para quem o Mestre revelou o item à venda. */
export const FLAG_IDENTIFICADO_POR = 'identificadoPor';

export const CATEGORIAS_IDENTIFICACAO = {
  menor: { rotulo: 'Item mágico menor', cd: 20 },
  medio: { rotulo: 'Item mágico médio', cd: 25 },
  maior: { rotulo: 'Item mágico maior', cd: 30 },
};

const NOMES_GENERICOS = {
  arma: 'Arma não identificada',
  municao: 'Munição não identificada',
  escudo: 'Escudo não identificado',
  armadura: 'Armadura não identificada',
  esoterico: 'Item esotérico não identificado',
  acessorio: 'Acessório não identificado',
  pocao: 'Poção não identificada',
  pergaminho: 'Pergaminho não identificado',
  consumivel: 'Consumível não identificado',
  objeto: 'Objeto não identificado',
};

export const DESCRICAO_PADRAO = '<p>Este item tem uma aura mágica, mas seus poderes ainda não foram identificados.</p>';

/** O T20 Hayd Itens está ativo (sem ele, ninguém identifica o item depois)? */
export function identificacaoDisponivel() {
  return !!game.modules.get(ITENS)?.active;
}

/** Dados guardados de um item não identificado, ou null. Aceita Item ou dados crus. */
export function guardadoDe(item) {
  return item?.flags?.[ITENS]?.[FLAG] ?? null;
}

/** Nome genérico pelo tipo do item (mesma regra do T20 Hayd Itens). */
export function nomeGenerico(item) {
  const tipo = item?.type;
  const nome = item?.name ?? '';
  const tipoEquip = item?.system?.tipo ?? '';
  let chave = 'objeto';
  if (tipo === 'arma') chave = /muni[cç][aã]o|flecha|virote|bala/i.test(nome) ? 'municao' : 'arma';
  else if (tipo === 'equipamento') {
    if (tipoEquip === 'escudo') chave = 'escudo';
    else if (tipoEquip === 'leve' || tipoEquip === 'pesada') chave = 'armadura';
    else if (tipoEquip === 'esoterico') chave = 'esoterico';
    else chave = 'acessorio';
  } else if (tipo === 'consumivel') {
    if (/po[cç][aã]o|[oó]leo|elixir|granada/i.test(nome)) chave = 'pocao';
    else if (/pergaminho/i.test(nome)) chave = 'pergaminho';
    else chave = 'consumivel';
  }
  return NOMES_GENERICOS[chave];
}

/* ─────────────────────────────────────────────
   Nome com adjetivo ("Adaga bonita", "Machado táurico empoeirado")
───────────────────────────────────────────── */

/**
 * Adjetivos no masculino singular; o feminino e o plural saem da regra
 * (só a primeira palavra flexiona: "cheio de arranhões" → "cheias de
 * arranhões"). Os que não seguem a regra vêm como [masculino, feminino].
 */
const ADJETIVOS = [
  'bonito', 'ornamentado', 'incrustado', 'empoeirado', 'entalhado', 'gravado', 'polido',
  'reluzente', 'antigo', 'envelhecido', 'enferrujado', 'rebuscado', 'elegante', 'discreto',
  'estranho', 'curioso', 'misterioso', 'rúnico', 'esquisito', 'chique', 'rústico', 'desgastado',
  'lascado', 'vistoso', 'sóbrio', 'cheiroso', 'morno', 'suspeito', 'cafona', 'brega', 'pomposo',
  'exibido', 'duvidoso', 'caprichado', 'pretensioso', 'encardido', 'remendado', 'esbelto',
  'torto', 'de segunda mão', 'com cheiro de mofo', 'cheio de arranhões',
  'que zumbe baixinho', 'frio ao toque', 'de grife',
];

/** Primeiras palavras que fogem da regra da última letra. */
const FEMININOS = new Set(['foice', 'rede', 'corrente', 'lente', 'chave', 'ponte', 'gema', 'mao', 'pele', 'nave', 'serpe', 'clave']);
const MASCULINOS = new Set(['dia', 'mapa', 'tridente', 'alfange', 'diadema', 'emblema', 'sistema', 'cinema']);

/** Gênero (m/f) e número (plural?) do nome, pela primeira palavra. */
function generoDoNome(nome) {
  const primeira = String(nome ?? '').trim().split(/\s+/)[0] ?? '';
  const p = primeira.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const plural = p.length > 3 && /[aeiou]s$/.test(p);
  const base = plural ? p.replace(/s$/, '') : p;
  let feminino;
  if (FEMININOS.has(base)) feminino = true;
  else if (MASCULINOS.has(base)) feminino = false;
  else if (/(cao|sao|dade|gem|ice)$/.test(base)) feminino = true;
  else feminino = /a$/.test(base);
  return { feminino, plural };
}

/** Flexiona a primeira palavra do adjetivo para o gênero e o número do nome. */
function flexionar(adjetivo, { feminino, plural }) {
  const [masc, fem] = Array.isArray(adjetivo) ? adjetivo : [adjetivo, null];
  const texto = feminino ? (fem ?? masc.replace(/^(\S*?)o(\s|$)/, '$1a$2')) : masc;
  if (!plural) return texto;
  return texto.replace(/^(\S+)/, palavra => {
    if (/[aeiou]$/i.test(palavra)) return `${palavra}s`;
    if (/[rz]$/i.test(palavra)) return `${palavra}es`;
    if (/l$/i.test(palavra)) return `${palavra.slice(0, -1)}is`;
    return palavra;
  });
}

/** Palavra do tipo, para itens cujo nome entregaria o que são. */
const NOME_DO_TIPO = {
  arma: 'Arma', municao: 'Munição', escudo: 'Escudo', armadura: 'Armadura', esoterico: 'Item esotérico',
  acessorio: 'Acessório', pocao: 'Poção', pergaminho: 'Pergaminho', consumivel: 'Item', objeto: 'Objeto',
};

/**
 * Nome "engraçadinho" para um item não identificado: o nome dele com um
 * adjetivo sorteado, concordando em gênero e número ("Adaga bonita",
 * "Machado táurico empoeirado", "Flechas reluzentes"). Item comum ou
 * superior/mágico gerado (que tem o nome da arma/armadura base) mantém o
 * nome. Um item mágico específico ("Lâmina da Luz") entregaria o que é: usa
 * a palavra do tipo ("Arma ornamentada").
 */
export function nomeComAdjetivo(item) {
  // O nome só entrega o item quando ele é mágico específico: caro (acima da
  // armadura completa, T$ 3.000, o mundano mais caro) e sem melhorias/encantos
  // nossos — esses guardam o nome da arma/armadura base.
  const aprimorado = !!(item?.flags?.['t20-hayd-loja']?.aprimoramentos
    || ['melhorias', 'encantos', 'materiais'].some(k => item?.flags?.[ITENS]?.[k]?.length));
  const temBase = aprimorado || !(Number(item?.system?.preco) > 3000);
  const generico = nomeGenerico(item);
  const chave = Object.entries(NOMES_GENERICOS).find(([, v]) => v === generico)?.[0] ?? 'objeto';
  const nome = temBase ? String(item?.name ?? '').trim() || NOME_DO_TIPO[chave] : NOME_DO_TIPO[chave];
  const genero = generoDoNome(nome);
  // "que zumbe baixinho" não vira plural pela regra: fica fora com nome no plural.
  const lista = genero.plural ? ADJETIVOS.filter(a => !/^que /.test(a)) : ADJETIVOS;
  const adjetivo = lista[Math.floor(Math.random() * lista.length)];
  return `${nome} ${flexionar(adjetivo, genero)}`;
}

/**
 * Mudanças que escondem o item (para `item.update` ou para aplicar em dados
 * crus com `aplicarEmDados`).
 */
export function mudancasParaEsconder(item, { nome, categoria = 'medio', descricao } = {}) {
  const cat = CATEGORIAS_IDENTIFICACAO[categoria] ? categoria : 'medio';
  return {
    name: nome || nomeGenerico(item),
    'system.description.value': descricao || DESCRICAO_PADRAO,
    [`flags.${ITENS}.${FLAG}`]: {
      nome: item.name,
      descricao: item.system?.description?.value ?? '',
      categoria: cat,
      cd: CATEGORIAS_IDENTIFICACAO[cat].cd,
    },
    // Escondido de novo: quem tinha identificado volta a não saber.
    [`flags.${LOJA}.${FLAG_IDENTIFICADO_POR}`]: [],
  };
}

/** Mudanças que devolvem o nome e a descrição originais. */
export function mudancasParaRevelar(item) {
  const g = guardadoDe(item);
  if (!g) return null;
  return {
    name: g.nome,
    'system.description.value': g.descricao,
    ...apagarChave(`flags.${ITENS}.${FLAG}`),
    ...apagarChave(`flags.${LOJA}.${FLAG_IDENTIFICADO_POR}`),
  };
}

/** Aplica um objeto de mudanças ("a.b.c": valor; apagar pelo `apagarChave`) em dados crus de item. */
export function aplicarEmDados(dados, mudancas) {
  for (const [caminho, valor] of Object.entries(mudancas)) {
    const operador = ehV14() && valor instanceof foundry.data.operators.ForcedDeletion;
    const apagar = caminho.match(operador ? /^(.*)\.([^.]+)$/ : /^(.*)\.-=([^.]+)$/);
    if (apagar) {
      const pai = foundry.utils.getProperty(dados, apagar[1]);
      if (pai && typeof pai === 'object') delete pai[apagar[2]];
    } else foundry.utils.setProperty(dados, caminho, valor);
  }
  return dados;
}

/* ─────────────────────────────────────────────
   Identificado só para quem tentou (loja)
───────────────────────────────────────────── */

/** O Mestre revelou este item à venda para este personagem? */
export function identificadoPara(item, ator) {
  if (!ator || !guardadoDe(item)) return false;
  const lista = item?.flags?.[LOJA]?.[FLAG_IDENTIFICADO_POR];
  return Array.isArray(lista) && lista.includes(ator.id);
}

/**
 * Dados do item como ele é de verdade (nome, descrição, aprimoramentos), sem
 * a lista de quem o identificou na loja: é o que chega a quem o identificou.
 */
export function dadosRevelados(item) {
  const d = item.toObject();
  const g = guardadoDe(item);
  if (g) {
    d.name = g.nome;
    foundry.utils.setProperty(d, 'system.description.value', g.descricao ?? '');
    delete d.flags[ITENS][FLAG];
  }
  if (d.flags?.[LOJA]) delete d.flags[LOJA][FLAG_IDENTIFICADO_POR];
  return d;
}

const vistas = new WeakMap();

/**
 * O item como este personagem o vê na loja: o próprio item, ou, se o Mestre
 * o revelou para ele, uma cópia em memória já identificada (nunca gravada).
 * Com `mestre` (o detalhe do item), o Mestre vê o item de verdade; nas
 * listas ele vê o nome que os jogadores veem, para achar o item de que
 * falam ("a serrilheira bonita").
 */
export function vistaPara(item, ator, { mestre = false } = {}) {
  const revelarAoMestre = mestre && !!game.user?.isGM && !!guardadoDe(item);
  if (!revelarAoMestre && !identificadoPara(item, ator)) return item;
  const chave = `${item._stats?.modifiedTime ?? ''}`;
  const guardada = vistas.get(item);
  if (guardada?.chave === chave) return guardada.vista;
  const vista = new item.constructor(dadosRevelados(item), { parent: item.parent });
  vistas.set(item, { chave, vista });
  return vista;
}

/**
 * Pergunta nome, categoria e descrição para esconder um item (como o
 * "Tornar não identificado" do T20 Hayd Itens).
 * @returns {Promise<{nome:string, categoria:string, descricao:string}|null>}
 */
export async function perguntarEsconder(item) {
  const esc = v => foundry.utils.escapeHTML(String(v ?? ''));
  const generico = nomeGenerico(item);
  const opcoes = Object.entries(CATEGORIAS_IDENTIFICACAO)
    .map(([k, c]) => `<option value="${k}" ${k === 'medio' ? 'selected' : ''}>${c.rotulo} (CD ${c.cd})</option>`).join('');
  return Dialog.prompt({
    title: `Vender não identificado: ${item.name}`,
    content: `
      <div class="t20-loja-qty vd-identificacao">
        <div class="vd-campo-rotulado"><span>Nome para os jogadores</span>
          <div class="vd-nome-linha">
            <input type="text" name="nome" value="${esc(generico)}" aria-label="Nome para os jogadores">
            <button type="button" class="vd-sortear-adjetivo" data-tooltip="Nome com um adjetivo sorteado (Adaga bonita, Espada ornamentada). Clique de novo para outro." aria-label="Sortear um adjetivo"><i class="fa-solid fa-dice"></i></button>
            <button type="button" class="vd-nome-padrao" data-tooltip="Voltar ao nome genérico" aria-label="Voltar ao nome genérico"><i class="fa-solid fa-rotate-left"></i></button>
          </div>
        </div>
        <label class="vd-campo-rotulado"><span>Categoria (CD de Misticismo)</span><select name="categoria">${opcoes}</select></label>
        <label class="vd-campo-rotulado"><span>Descrição para os jogadores</span><textarea name="descricao" rows="4">${esc(DESCRICAO_PADRAO)}</textarea></label>
        <p class="t20g-apoio">Os jogadores veem só isto, na loja e depois de comprar. Quem comprar pode tentar identificar pelo T20 Hayd Itens.</p>
      </div>`,
    label: 'Esconder',
    rejectClose: false,
    render: html => {
      const el = html[0] ?? html;
      const campo = el.querySelector('[name="nome"]');
      el.querySelector('.vd-sortear-adjetivo')?.addEventListener('click', () => { campo.value = nomeComAdjetivo(item); });
      el.querySelector('.vd-nome-padrao')?.addEventListener('click', () => { campo.value = generico; });
    },
    callback: html => {
      const el = html[0] ?? html;
      return {
        nome: el.querySelector('[name="nome"]').value.trim() || generico,
        categoria: el.querySelector('[name="categoria"]').value,
        descricao: el.querySelector('[name="descricao"]').value,
      };
    },
  });
}
