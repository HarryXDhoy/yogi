// A completed response can include commentary before its final assistant message.
// Older responses omit phase, so use the last assistant message in that case.
export function finalText(reply) {
  if (reply?.status !== 'completed' || !Array.isArray(reply.output)) return '';
  const message = reply.output.findLast(item => item?.type === 'message' && item.role === 'assistant');
  if (!message || (message.phase != null && message.phase !== 'final_answer') ||
      (message.status != null && message.status !== 'completed') || !Array.isArray(message.content) ||
      !message.content.every(part => part?.type === 'output_text' && typeof part.text === 'string')) return '';
  return message.content.map(part => part.text).join('');
}
