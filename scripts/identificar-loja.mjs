/**
 * Tentar identificar um item à venda (Vendedor).
 *
 * O jogador abre o item na janela de troca e clica em "Tentar identificar":
 * escolhe a perícia (Misticismo por padrão), rola, e um cartão vai para o
 * chat. Todos veem quem tentou e o total; só o Mestre vê a CD da categoria,
 * se passou, e os botões. O Mestre decide (pode usar outra CD):
 *  - Revelar para o personagem: só ele passa a ver o item de verdade na
 *    loja, e o recebe identificado se comprar. Os outros continuam vendo o
 *    item não identificado.
 *  - Revelar para todos: o item deixa de ser não identificado.
 *  - Não revelar.
 * Nada se identifica sozinho.
 */

import { MODULE_ID } from './main.js';
import { cartaoLoja, linhaCartao } from './shop-app.js';
import { guardadoDe, mudancasParaRevelar, FLAG_IDENTIFICADO_POR } from './identificacao.mjs';

const FLAG_TENTATIVA = 'tentativaIdentificar';
const esc = v => foundry.utils.escapeHTML(String(v ?? ''));

function rotuloDaPericia(chave) {
  const def = CONFIG.T20?.pericias?.[chave];
  return game.i18n.localize(def?.label ?? chave);
}

function totalDaRolagem(resultado) {
  if (typeof resultado?.total === 'number') return resultado.total;
  const rolagem = resultado?.rolls?.find(r => r.dice?.[0]?.faces === 20) ?? resultado?.rolls?.[0];
  return typeof rolagem?.total === 'number' ? rolagem.total : null;
}

/** Pergunta a perícia do teste. Misticismo vem marcada; vale qualquer uma. */
async function escolherPericia(ator, item) {
  const pericias = Object.entries(ator.system?.pericias ?? {})
    .map(([chave, dados]) => ({ chave, rotulo: rotuloDaPericia(chave), valor: Number(dados?.value) || 0 }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  if (!pericias.length) return null;
  const opcoes = pericias.map(p => `<option value="${esc(p.chave)}" ${p.chave === 'mist' ? 'selected' : ''}>${esc(p.rotulo)} (${p.valor >= 0 ? '+' : ''}${p.valor})</option>`).join('');
  return foundry.applications.api.DialogV2.wait({
    window: { title: `Tentar identificar: ${item.name}`, icon: 'fa-solid fa-magnifying-glass' },
    position: { width: 400 },
    content: `<div class="form-group"><label>Perícia</label>
        <div class="form-fields"><select name="pericia">${opcoes}</select></div></div>`,
    buttons: [{
      action: 'rolar', label: 'Rolar', icon: 'fa-solid fa-dice-d20', default: true,
      callback: (_evento, botao) => botao.form.elements.pericia.value,
    }, { action: 'cancelar', label: 'Cancelar', callback: () => null }],
    rejectClose: false,
  }).catch(() => null);
}

/** Conteúdo do cartão, visto por todos (sem a CD nem o nome verdadeiro). */
function conteudoDoCartao(t) {
  const ESTADOS = {
    pendente: ['fa-hourglass-half', '', 'Aguardando o Mestre.'],
    ator: ['fa-eye', 'ok', `Identificado para ${esc(t.atorNome)}.`],
    todos: ['fa-eye', 'ok', 'Identificado para todos.'],
    nao: ['fa-eye-slash', 'falha', 'Não identificado.'],
    sumiu: ['fa-ban', '', 'O item não está mais à venda.'],
  };
  const [icone, classe, texto] = ESTADOS[t.estado] ?? ESTADOS.pendente;
  return cartaoLoja({
    icone: 'fa-magnifying-glass',
    titulo: `tentou identificar um item de ${esc(t.vendedor)}`,
    ator: esc(t.atorNome),
    corpo: `
      <div class="t20l-item t20l-compacto"><img src="${esc(t.img)}" alt="" />${esc(t.nome)}</div>
      ${linhaCartao('Teste', `${esc(rotuloDaPericia(t.pericia))} <span class="t20l-cons-res">${Number(t.total)}</span>`)}
      <div class="t20l-ident-estado ${classe}"><i class="fa-solid ${icone}"></i> ${texto}</div>`,
  });
}

/**
 * O personagem `ator` tenta identificar `item`, que está à venda. Rola a
 * perícia escolhida e manda o cartão para o chat.
 */
export async function tentarIdentificarNaLoja(item, ator) {
  if (!guardadoDe(item)) return;
  if (!ator?.isOwner) return ui.notifications.warn('Só quem controla o personagem pode tentar identificar.');
  const pericia = await escolherPericia(ator, item);
  if (!pericia) return;
  const resultado = await ator.rollPericia(pericia, { event: new MouseEvent('click'), message: true });
  const total = totalDaRolagem(resultado);
  if (total === null) return;
  const t = {
    itemUuid: item.uuid, atorId: ator.id, atorNome: ator.name, vendedor: item.parent?.name ?? '',
    nome: item.name, img: item.img, pericia, total, estado: 'pendente',
  };
  return ChatMessage.create({
    content: conteudoDoCartao(t),
    speaker: ChatMessage.getSpeaker({ actor: ator }),
    flags: { [MODULE_ID]: { [FLAG_TENTATIVA]: t } },
  });
}

/** Avisa só a quem controla o personagem (e ao Mestre) o que o item é. */
async function avisarQuemIdentificou(ator, nomeReal, vendedor) {
  const donos = game.users.filter(u => !u.isGM && ator?.testUserPermission?.(u, 'OWNER')).map(u => u.id);
  const mestres = game.users.filter(u => u.isGM).map(u => u.id);
  await ChatMessage.create({
    content: cartaoLoja({
      icone: 'fa-eye',
      titulo: `identificou um item à venda com ${esc(vendedor)}`,
      ator: esc(ator?.name ?? ''),
      corpo: `<div class="t20l-item"><i class="fa-solid fa-wand-sparkles"></i>${esc(nomeReal)}</div>
        <div class="t20l-ident-estado ok"><i class="fa-solid fa-user-secret"></i> Identificado só para você.</div>`,
    }),
    speaker: ChatMessage.getSpeaker({ actor: ator }),
    whisper: [...new Set([...donos, ...mestres])],
  });
}

async function decidir(mensagem, decisao) {
  const t = foundry.utils.deepClone(mensagem.getFlag(MODULE_ID, FLAG_TENTATIVA));
  if (!t || t.estado !== 'pendente') return;
  const item = await fromUuid(t.itemUuid);
  const guardado = guardadoDe(item);
  if (decisao !== 'nao' && !item) {
    t.estado = 'sumiu';
  } else if (decisao === 'ator') {
    if (guardado) {
      const lista = new Set(item.getFlag(MODULE_ID, FLAG_IDENTIFICADO_POR) ?? []);
      lista.add(t.atorId);
      await item.setFlag(MODULE_ID, FLAG_IDENTIFICADO_POR, [...lista]);
      await avisarQuemIdentificou(game.actors.get(t.atorId), guardado.nome, t.vendedor);
    }
    t.estado = 'ator';
  } else if (decisao === 'todos') {
    if (guardado) await item.update(mudancasParaRevelar(item));
    t.estado = 'todos';
    t.nome = guardado?.nome ?? item.name;
  } else {
    t.estado = 'nao';
  }
  await mensagem.update({ content: conteudoDoCartao(t), [`flags.${MODULE_ID}.${FLAG_TENTATIVA}`]: t });
}

/** Parte do Mestre no cartão: CD, se passou e os botões. */
function aoRenderizar(mensagem, html) {
  const t = mensagem.getFlag?.(MODULE_ID, FLAG_TENTATIVA);
  if (!t || t.estado !== 'pendente' || !game.user.isGM) return;
  const raiz = html instanceof HTMLElement ? html : html?.[0];
  const cartao = raiz?.querySelector?.('.t20l-card');
  if (!cartao || cartao.querySelector('.t20l-ident-mestre')) return;
  const item = fromUuidSync(t.itemUuid);
  const guardado = guardadoDe(item);
  const bloco = document.createElement('div');
  bloco.className = 't20l-ident-mestre';
  if (!guardado) {
    bloco.innerHTML = `<div class="t20l-ident-estado"><i class="fa-solid fa-circle-info"></i> ${item ? 'O item já está identificado.' : 'O item não está mais à venda.'}</div>`;
  } else {
    const cd = Number(guardado.cd) || 20;
    const passou = Number(t.total) >= cd;
    bloco.innerHTML = `
      <div class="t20l-ident-estado ${passou ? 'ok' : 'falha'}"><i class="fa-solid ${passou ? 'fa-check' : 'fa-xmark'}"></i>
        CD ${cd}: ${passou ? 'passou' : 'não passou'} <small>(só o Mestre vê)</small></div>
      <div class="t20l-ident-real"><i class="fa-solid fa-wand-sparkles"></i> ${esc(guardado.nome)}</div>
      <div class="t20l-ident-botoes">
        <button type="button" data-ident="ator"><i class="fa-solid fa-user"></i> Revelar para ${esc(t.atorNome)}</button>
        <button type="button" data-ident="todos"><i class="fa-solid fa-users"></i> Para todos</button>
        <button type="button" data-ident="nao"><i class="fa-solid fa-eye-slash"></i> Não revelar</button>
      </div>`;
    bloco.querySelectorAll('[data-ident]').forEach(b => b.addEventListener('click', async ev => {
      ev.preventDefault();
      bloco.querySelectorAll('button').forEach(x => { x.disabled = true; });
      try { await decidir(mensagem, ev.currentTarget.dataset.ident); }
      catch (err) {
        console.error(`${MODULE_ID} | Falha ao revelar o item`, err);
        ui.notifications.error('Não foi possível revelar o item (veja o console).');
      }
    }));
  }
  cartao.append(bloco);
}

Hooks.on('renderChatMessageHTML', (mensagem, html) => {
  try { aoRenderizar(mensagem, html); }
  catch (err) { console.error(`${MODULE_ID} | Falha no cartão de identificação`, err); }
});
