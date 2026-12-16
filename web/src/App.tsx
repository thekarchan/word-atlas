import { BookOpen, ChevronLeft, ChevronRight, Compass, Github, Keyboard, Moon, Search, Sun, User } from "lucide-react";
import { Component, lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { AtlasContext, useAtlas, useEntry } from "./atlas/context";
import { loadOpenAtlas, loadPrivateAtlas } from "./atlas/data";
import type { Atlas } from "./atlas/types";
import { REPO_URL } from "./config";
import { closeWord, currentLocation, go, openWord, useLocation, type Route } from "./lib/router";
import { Onboarding } from "./pages/Onboarding";
import { Today } from "./pages/Today";
import { cue } from "./lib/sound";
import { watchSync } from "./store/syncClient";
import { store, useStore } from "./store/store";
import { EntryView } from "./ui/EntryView";
import { AmbienceController, AmbiencePicker } from "./ui/Ambience";
import { Logo } from "./ui/Logo";
import { Sheet } from "./ui/Sheet";
import { shouldShowSplash } from "./lib/splash";
import { Toasts } from "./ui/Toast";

const routeLoaders = {
  atlas: () => import("./pages/Atlas").then((m) => ({ default: m.AtlasPage })),
  about: () => import("./pages/About").then((m) => ({ default: m.About })),
  learn: () => import("./pages/Learn").then((m) => ({ default: m.Learn })),
  me: () => import("./pages/Me").then((m) => ({ default: m.Me })),
  practice: () => import("./pages/Practice").then((m) => ({ default: m.Practice })),
};
const AtlasPage = lazy(routeLoaders.atlas);
const About = lazy(routeLoaders.about);
const Learn = lazy(routeLoaders.learn);
const Me = lazy(routeLoaders.me);
const Practice = lazy(routeLoaders.practice);
const Palette = lazy(() => import("./ui/Palette").then((m) => ({ default: m.Palette })));
const Splash = lazy(() => import("./ui/Splash").then((m) => ({ default: m.Splash })));

function PageLoading({ error }: { error?: string | null }) {
  return (
    <div className="boot" aria-busy={!error}>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button className="btn btn-primary" onClick={() => location.reload()}>重新加载</button>
        </>
      ) : (
        <><span className="spinner" aria-hidden="true" /><span role="status">正在加载…</span></>
      )}
    </div>
  );
}

class LoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <PageLoading error="暂时无法打开此页面，请重新加载后再试。" />
      : this.props.children;
  }
}

const NAV: { page: Route["page"]; label: string; icon: typeof Compass }[] = [
  { page: "today", label: "今日", icon: Compass },
  { page: "atlas", label: "图鉴", icon: BookOpen },
  { page: "practice", label: "练习", icon: Keyboard },
  { page: "me", label: "我的", icon: User },
];

function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
    const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0D1120" : "#F6F1E7");
  }, [theme]);
  return theme;
}

export default function App() {
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [open, setOpen] = useState<Atlas | null>(null);
  const [priv, setPriv] = useState<Atlas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dataset = useStore((s) => s.settings.dataset);
  useTheme();
  useEffect(() => watchSync(), []);
  useEffect(() => {
    // Start a directly linked tab in parallel with the necessary index download.
    const { page } = currentLocation().route;
    if (page !== "today") void routeLoaders[page]().catch(() => null);
  }, []);

  useEffect(() => {
    loadOpenAtlas().then(
      (a) => {
        setOpen(a);
        if (import.meta.env.DEV) loadPrivateAtlas(a).then(setPriv, () => null);
      },
      (e: Error) => setError(e.message),
    );
  }, []);

  useEffect(() => {
    const next = dataset === "private" && priv ? priv : open;
    if (next && next !== atlas) {
      store.useDataset(next.id);
      setAtlas(next);
    }
  }, [dataset, open, priv, atlas]);

  return (
    <AtlasContext.Provider value={atlas}>
      <Shell ready={!!atlas} error={error} privateAvailable={!!priv} />
    </AtlasContext.Provider>
  );
}

function Shell({ ready, error, privateAvailable }: { ready: boolean; error: string | null; privateAvailable: boolean }) {
  const { route, word } = useLocation();
  const onboarded = useStore((s) => s.settings.onboarded);
  const theme = useStore((s) => s.settings.theme);
  const [palette, setPalette] = useState(false);
  const [splash, setSplash] = useState(shouldShowSplash);
  const focus = ready && route.page === "learn";
  const showOnboarding = ready && !onboarded && route.page === "today" && !word;

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === "/" && !typing && !focus) {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [focus]);

  useEffect(() => {
    if (!word) window.scrollTo({ top: 0 });
  }, [route.page]); // eslint-disable-line react-hooks/exhaustive-deps

  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);

  return (
    <div className={`app ${focus ? "is-focus" : ""}`}>
      {!focus && (
        <header className="topbar">
          <a className="topbar-logo" href="#/" aria-label="词光 Word Atlas 首页">
            <Logo />
          </a>
          <nav className="topnav" aria-label="主导航">
            {NAV.map(({ page, label }) => (
              <a key={page} href={page === "today" ? "#/" : `#/${page}`} className={route.page === page ? "is-on" : ""} aria-current={route.page === page ? "page" : undefined}>
                {label}
              </a>
            ))}
          </nav>
          <div className="topbar-tools">
            <button className="search-pill" onClick={() => setPalette(true)} aria-label="搜索单词">
              <Search size={17} />
              <span>搜索单词</span>
              <kbd>⌘K</kbd>
            </button>
            <AmbiencePicker />
            <button className="icon-btn" onClick={() => store.settings({ theme: dark ? "light" : "dark" })} aria-label={dark ? "切换到浅色" : "切换到深色"}>
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <a className="icon-btn hide-sm" href="#/about" aria-label="关于与开源" title="关于与开源">
              <Github size={19} />
            </a>
          </div>
        </header>
      )}

      <main className="main" id="main">
        {ready ? (
          <LoadBoundary key={route.page}>
            <Suspense fallback={<PageLoading />}>
              {route.page === "today" && !showOnboarding && <Today />}
              {route.page === "atlas" && <AtlasPage route={route} />}
              {route.page === "learn" && <Learn />}
              {route.page === "practice" && <Practice />}
              {route.page === "me" && <Me privateAvailable={privateAvailable} />}
              {route.page === "about" && <About />}
            </Suspense>
          </LoadBoundary>
        ) : <PageLoading error={error} />}
      </main>

      {!focus && (
        <footer className="footer">
          <Logo compact />
          <p>
            一词一画，点亮雅思 · 免费开源 ·{" "}
            <a href={REPO_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>{" "}
            · <a href="#/about">关于</a>
            {" · "}
            <a href={`${import.meta.env.BASE_URL}dictionary/`}>雅思词典</a>
          </p>
        </footer>
      )}

      {!focus && (
        <nav className="tabbar" aria-label="主导航">
          {NAV.map(({ page, label, icon: Icon }) => (
            <a key={page} href={page === "today" ? "#/" : `#/${page}`} className={route.page === page ? "is-on" : ""} aria-current={route.page === page ? "page" : undefined}>
              <Icon size={22} strokeWidth={route.page === page ? 2.1 : 1.7} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
      )}

      {ready && word && <WordSheet id={word} />}
      {ready && palette && (
        <LoadBoundary>
          <Suspense fallback={null}>
            <Palette open onClose={() => setPalette(false)} />
          </Suspense>
        </LoadBoundary>
      )}
      {showOnboarding && <Onboarding />}
      {ready && splash && (
        <LoadBoundary>
          <Suspense fallback={null}><Splash onDone={() => setSplash(false)} /></Suspense>
        </LoadBoundary>
      )}
      <Toasts />
      <AmbienceController />
    </div>
  );
}

function WordSheet({ id }: { id: string | null }) {
  const atlas = useAtlas();
  const opened = id !== null;
  useEffect(() => {
    if (opened && store.get().settings.sfx) void cue("page");
  }, [opened]);
  const { entry, error } = useEntry(id);
  const ref = id ? atlas.byId.get(id) : undefined;
  const neighbor = useCallback(
    (d: number) => {
      if (!ref) return;
      const n = atlas.words[ref.order + d];
      if (n) go(currentLocation().route, n.id, true);
    },
    [atlas, ref],
  );
  useEffect(() => {
    if (!id) return;
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "ArrowLeft") neighbor(-1);
      if (e.key === "ArrowRight") neighbor(1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [id, neighbor]);
  return (
    <Sheet open={!!id} onClose={closeWord} label={ref ? `${ref.word} 词条` : "词条"} wide>
      {entry ? (
        <EntryView key={entry.id} entry={entry} />
      ) : error ? (
        <p className="sheet-error">{error}</p>
      ) : (
        <span className="spinner" />
      )}
      {ref && (
        <nav className="sheet-nav" aria-label="切换词条">
          <button className="icon-btn" onClick={() => neighbor(-1)} disabled={ref.order === 0} aria-label="上一个">
            <ChevronLeft size={20} />
          </button>
          <span>
            {(ref.order + 1).toLocaleString()} / {atlas.count.toLocaleString()}
          </span>
          <button className="icon-btn" onClick={() => neighbor(1)} disabled={ref.order >= atlas.count - 1} aria-label="下一个">
            <ChevronRight size={20} />
          </button>
        </nav>
      )}
    </Sheet>
  );
}

export { openWord };
