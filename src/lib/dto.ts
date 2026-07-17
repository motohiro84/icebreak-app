export function whoSaidAnswerDto(
  answer: { id: string; text?: string; userId: string | null },
  revealed: boolean,
  authorName?: string,
) {
  return revealed
    ? { id: answer.id, text: answer.text, authorId: answer.userId, authorName }
    : { id: answer.id, text: answer.text };
}

export function liarStatementDto(
  statement: { id: string; text: string; isLie: boolean },
  revealed: boolean,
) {
  return revealed
    ? { id: statement.id, text: statement.text, isLie: statement.isLie }
    : { id: statement.id, text: statement.text };
}
