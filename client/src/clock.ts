type Sample = { roundTrip: number; offset: number };

export function bestClockSample(best: Sample | undefined, sentAt: number, receivedAt: number, serverNow: number): Sample {
  const roundTrip = receivedAt - sentAt;
  if (best && best.roundTrip <= roundTrip) return best;
  return { roundTrip, offset: serverNow - (sentAt + receivedAt) / 2 };
}
