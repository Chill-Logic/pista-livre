/**
 * Convenção de filtro da lista de locações (URL ↔ tela).
 *
 * Vive aqui, e não no componente de filtros, porque a PÁGINA (server) também
 * precisa destes valores: um Server Component que importa de um módulo
 * `"use client"` recebe uma *client reference*, não a constante — a comparação
 * passaria batido no tsc e o default simplesmente não valeria.
 */

/**
 * A tela abre nas locações ATIVAS: é o que a operação olha no dia a dia, e o
 * histórico (devolvida/cancelada) só cresce.
 */
export const DEFAULT_RENTAL_STATUS = "ACTIVE";

/**
 * "Todos" é um valor EXPLÍCITO na URL — ausência de param significa o default,
 * então sem este sentinela não haveria como pedir a lista inteira.
 */
export const ALL_RENTAL_STATUSES = "todos";
