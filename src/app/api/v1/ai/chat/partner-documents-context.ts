/** One text of a partner contract: the contract itself or one of its terms. */
export interface PartnerDocumentRef {
  title: string;
  draftId: string;
}

/**
 * The chat on the partner contract screen edits the tab that is open, but the
 * contract and its terms (termo de aporte, outros termos) are ONE deal: the
 * agent gets all of them, each with its draft id, to read and keep in step.
 */
export function partnerDocumentsContext(docs: PartnerDocumentRef[], openDraftId: string | null): string {
  if (docs.length < 2) return "";
  const lines = docs.map(
    (doc) => `• ${doc.title}: rascunho ${doc.draftId}${doc.draftId === openDraftId ? " (aberto no editor)" : ""}`,
  );
  return [
    "DOCUMENTOS DESTE CONTRATO DE PARCEIRO (todos fazem parte do mesmo acordo e você pode ler e editar qualquer um):",
    ...lines,
    "Para ler ou editar um documento que NÃO está aberto, passe o rascunho_id dele (ler_documento, substituir_trecho, inserir_trecho, remover_trecho); a tela dele atualiza sozinha.",
  ].join("\n");
}
