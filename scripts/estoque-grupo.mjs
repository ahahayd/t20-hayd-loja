/**
 * Vender direto do estoque do grupo (Ficha do Grupo do T20 Hayd GMTools).
 *
 * O estoque é um dado guardado na pasta do grupo, e só o Mestre grava nele:
 * a leitura e os pedidos de tirar/devolver passam por `api.party.estoque` do
 * GMTools. Aqui os itens do estoque viram Items em memória (nunca gravados),
 * para a loja ler preço, nome, selos e riqueza como lê os do personagem. A
 * chave deles nas cestas é `grupo:<id da entrada>`, para não se misturar com
 * os itens do personagem. O dinheiro da venda vai para o personagem.
 */

const GMTOOLS = 't20-hayd-gmtools';
export const PREFIXO_GRUPO = 'grupo:';

function api() {
  const mod = game.modules.get(GMTOOLS);
  return mod?.active ? mod.api?.party?.estoque ?? null : null;
}

/** O grupo do ator com o estoque ({ folderId, nome, itens, moedas }), ou null. */
export function grupoDoAtor(ator) {
  try { return api()?.doAtor?.(ator)?.[0] ?? null; } catch { return null; }
}

/** Chave de um item nas cestas: a do estoque do grupo ou o id do item. */
export const chaveDoItem = item => item?._chaveGrupo ?? item?.id;

const docs = new Map(); // chave → { raw, doc }

/** Os itens do estoque como Items em memória (reaproveitados enquanto a entrada não muda). */
export function itensDoGrupo(grupo, ator) {
  if (!grupo) return [];
  return grupo.itens.map(raw => {
    const chave = `${PREFIXO_GRUPO}${raw._id}`;
    const guardado = docs.get(chave);
    if (guardado?.raw === raw) return guardado.doc;
    const doc = new CONFIG.Item.documentClass(foundry.utils.deepClone(raw), { parent: ator });
    doc._chaveGrupo = chave;
    docs.set(chave, { raw, doc });
    return doc;
  });
}

const MOTIVOS = {
  'item-not-found': 'O item não está mais no estoque do grupo.',
  'not-enough': 'O estoque do grupo não tem essa quantidade.',
  unauthorized: 'Você não faz parte desse grupo.',
  'no-socket': 'Não foi possível falar com o Mestre (socketlib).',
};
export const motivoDoGrupo = reason => MOTIVOS[reason] ?? 'Não foi possível tirar o item do estoque do grupo.';

/** Tira do estoque (pelo Mestre). { ok, item } com os dados tirados. */
export async function tirarDoGrupo(folderId, entryId, qty) {
  const a = api();
  if (!a?.tirar) return { ok: false, reason: 'no-socket' };
  try { return await a.tirar(folderId, entryId, qty); } catch (err) {
    console.error('t20-hayd-loja | Falha ao tirar do estoque do grupo', err);
    return { ok: false };
  }
}

/** Devolve ao estoque (a venda não fechou). */
export async function devolverAoGrupo(folderId, dados, qty) {
  try { return await api()?.devolver?.(folderId, dados, qty); } catch (err) {
    console.error('t20-hayd-loja | Falha ao devolver ao estoque do grupo', err);
    return { ok: false };
  }
}
