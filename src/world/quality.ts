// Estimate sustained load in short windows. Isolated stalls don't cost a
// level, and upgrades require several windows with headroom.
export class FrameBudget {
  private slow = 0
  private good = 0
  private over = 0
  private frames: number[] = []
  private level: number
  readonly target: number
  constructor(
    private compact: boolean,
    private software: boolean,
  ) {
    this.target = compact ? 30 : 60
    this.level = software ? 2 : compact ? 3 : 4
  }
  get scale() {
    return [0.55, 0.64, 0.75, 0.88, 1][this.level]
  }
  get tier() {
    return [0.15, 0.35, 0.57, 0.8, 1][this.level]
  }
  get shadowSize() {
    return this.software || this.level < 2 ? 512 : this.compact || this.level === 2 ? 768 : 1024
  }
  get rayShadows() {
    return !this.software && this.level >= 2
  }
  sample(ms: number) {
    if (ms <= 0 || ms >= 5000) return
    this.slow = ms > Math.max(62, 2200 / this.target) ? this.slow + 1 : 0
    this.frames.push(ms)
    if (this.slow >= 5) {
      this.down()
    } else if (this.frames.length === 30) {
      // Drop the two longest frames to ignore asset upload and tab stutter.
      this.frames.sort((a, b) => a - b)
      const ratio = (this.frames.slice(0, 28).reduce((a, b) => a + b, 0) * this.target) / 28000
      this.frames = []
      this.over = ratio > 1.1 ? this.over + 1 : 0
      this.good = ratio < 1.025 ? this.good + 1 : 0
      if (this.over >= 2) this.down()
      else if (this.good >= 6) {
        this.level = Math.min(this.software ? 2 : 4, this.level + 1)
        this.good = 0
      }
    }
  }
  private down() {
    this.level = Math.max(0, this.level - 1)
    this.slow = this.good = this.over = 0
    this.frames = []
  }
}
