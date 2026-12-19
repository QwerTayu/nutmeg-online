const KBPS = 40;
const DEFAULT_GB = 800;

function monthStart(now: number) {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth());
}

export class VoiceUsage {
  private last = Date.now();
  private month = monthStart(this.last);
  private savedAt = this.last;
  private bytes: number;
  private dirty = false;
  private limit: number;

  constructor(private storage: SyncKvStorage, gb?: string) {
    const value = Number(gb);
    this.limit = (Number.isFinite(value) && value > 0 ? value : DEFAULT_GB) * 1e9;
    this.bytes = storage.get<number>(this.key) ?? 0;
  }

  private get key() {
    return "voice:" + new Date(this.month).toISOString().slice(0, 7);
  }

  get resetAt() {
    const date = new Date(this.month);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1);
  }

  get stopped() {
    return this.bytes >= this.limit;
  }

  private add(until: number, receivers: number) {
    const bytes = (until - this.last) * receivers * KBPS / 8;
    if (bytes > 0) {
      this.bytes += bytes;
      this.dirty = true;
    }
    this.last = until;
  }

  tick(receivers: number, closing = false) {
    const now = Date.now();
    const month = monthStart(now);
    if (month > this.month) {
      this.add(month, receivers);
      this.save();
      this.month = month;
      this.bytes = this.storage.get<number>(this.key) ?? 0;
      this.savedAt = month;
    }
    this.add(now, receivers);
    if (closing || this.stopped || now - this.savedAt >= 60_000) this.save();
  }

  private save() {
    if (!this.dirty) return;
    this.storage.put(this.key, this.bytes);
    if (process.env.NODE_ENV === "development") console.log(this.key, this.bytes, "bytes");
    this.savedAt = this.last;
    this.dirty = false;
  }
}
