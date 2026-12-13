import { Link, Outlet } from "react-router-dom";

export function PublicLayout() {
  return (
    <div className="min-h-dvh flex flex-col">
      <a href="#utama" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:p-3 focus:bg-white focus:text-black">Terus ke kandungan</a>
      <header className="border-b border-line backdrop-blur sticky top-0 z-30" style={{ background: "color-mix(in srgb, var(--bg) 85%, transparent)" }}>
        <div className="mx-auto max-w-5xl px-4 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3" aria-label="Muslim Care Malaysia - laman utama">
            <img src="/logo.png" alt="Muslim Care Malaysia Society" width={120} height={38} className="h-9 w-auto" />
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link to="/semak" className="hover:underline">Semak status</Link>
            <Link to="/privasi" className="hover:underline hidden sm:inline">Privasi</Link>
          </nav>
        </div>
      </header>
      <main id="utama" className="flex-1 mx-auto w-full max-w-5xl px-4 py-6 sm:py-10">
        <Outlet />
      </main>
      <footer className="border-t border-line text-sm text-muted">
        <div className="mx-auto max-w-5xl px-4 py-6 flex flex-wrap gap-x-6 gap-y-2 justify-between">
          <span>Muslim Care Malaysia Society</span>
          <Link to="/privasi" className="underline">Notis privasi</Link>
        </div>
      </footer>
    </div>
  );
}
