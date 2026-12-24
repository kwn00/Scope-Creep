/**
 * How long the GPU works on a frame (EXT_disjoint_timer_query_webgl2: Chrome and Edge on most desktops). Results come a
 * few frames later and are never waited for. Without the extension `ms` stays null and callers use frame intervals.
 */
interface TimerExt { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

const POOL = 6;
const extension = (gl: WebGL2RenderingContext): TimerExt | null => gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;

export class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  private ext: TimerExt | null;
  private readonly free: WebGLQuery[] = [];
  private readonly busy: WebGLQuery[] = [];
  private made = 0;
  private open = false;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = extension(gl);
  }

  get available(): boolean {
    return this.ext !== null;
  }

  begin(): void {
    const { gl, ext } = this;
    if (!ext || this.open) return;
    let q = this.free.pop();
    if (!q && this.made < POOL) {
      q = gl.createQuery() ?? undefined;
      this.made++;
    }
    if (!q) return; // all of them are still under way: leave this frame out
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this.busy.push(q);
    this.open = true;
  }

  end(): void {
    if (!this.open || !this.ext) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.open = false;
  }

  /** The newest finished result since the last call (ms), or null. */
  poll(): number | null {
    const { gl, ext, busy } = this;
    if (!ext) return null;
    let ms: number | null = null;
    while (busy.length && (busy.length > 1 || !this.open) && gl.getQueryParameter(busy[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = busy.shift()!;
      const v = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
      this.free.push(q);
      if (v > 0.05 && v < 2000) ms = v;
    }
    // the GPU was interrupted (clock change, other work): what was running then cannot be trusted
    if (ms !== null && gl.getParameter(ext.GPU_DISJOINT_EXT)) return null;
    return ms;
  }

  /** The context is gone: its queries with it. */
  forget(): void {
    this.free.length = this.busy.length = this.made = 0;
    this.open = false;
  }

  /** The context is back: extensions have to be asked for again. */
  renew(): void {
    this.forget();
    this.ext = extension(this.gl);
  }
}
