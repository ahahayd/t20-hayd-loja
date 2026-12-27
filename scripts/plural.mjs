/** "1 item novo", "3 itens novos": o número com a palavra certa. */
export const plural = (n, um, varios) => `${n} ${Number(n) === 1 ? um : varios}`;
