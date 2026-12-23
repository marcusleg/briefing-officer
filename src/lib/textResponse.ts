/** A plain-text response, such as a one-line explanation of a refusal. */
export const textResponse = (text: string, status: number) =>
  new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
