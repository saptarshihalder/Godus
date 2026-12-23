// Conservatively reserve before inference, including failed calls. No retries on exhausted funds.
export function charge(kind: string, visitor: number, total: number) {
  const amount = kind === 'world' || kind === 'event' ? 65 : 0
  return total + amount <= 9000 && visitor + amount <= 960 ? amount : 0
}
