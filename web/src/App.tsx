import { BookOpen, Compass, Github, Keyboard, Moon, Search, Sun, User } from "lucide-react";
import { Component, lazy, Suspense, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { AtlasContext } from "./atlas/context";
import { loadOpenAtlas, loadPrivateAtlas } from "./atlas/data";
import type { Atlas } from "./atlas/types";
import { REPO_URL } from "./config";
import { openWord, useLocation, type Route } from "./lib/router";
import { Onboarding } from "./pages/Onboarding";
import { EarlyToday } from "./pages/EarlyToday";
import { store, useStore } from "./store/store";
import { AmbienceController, AmbiencePicker } from "./ui/Ambience";
import { Logo } from "./ui/Logo";
import { shouldShowSplash } from "./lib/splash";
import { Toasts } from "./ui/Toast";

const routeLoaders = {
  today: () => import("./pages/Today").then((m) => ({ default: m.Today })),
  atlas: () => import("./pages/Atlas").then((m) => ({ default: m.AtlasPage })),
  about: () => import("./pages/About").then((m) => ({ default: m.About })),
  learn: () => import("./pages/Learn").then((m) => ({ default: m.Learn })),
  me: () => import("./pages/Me").then((m) => ({ default: m.Me })),
  practice: () => import("./pages/Practice").then((m) => ({ default: m.Practice })),
};
const Today = lazy(routeLoaders.today);
const WordSheet = lazy(() => import("./ui/WordSheet").then((m) => ({ default: m.WordSheet })));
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
  const onboarded = useStore((s) => s.settings.onboarded);
  const { route, word } = useLocation();
  const [palette, setPalette] = useState(false);
  const wantsIndex = import.meta.env.DEV || !!word || palette ||
    (route.page === "today" ? onboarded : route.page !== "me" && route.page !== "about");
  useTheme();
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    void import("./store/syncClient").then((m) => {
      if (!cancelled) cleanup = m.watchSync();
    }).catch(() => null);
    return () => { cancelled = true; cleanup?.(); };
  }, []);
  useEffect(() => {
    if (route.page !== "today" || onboarded || word) void routeLoaders[route.page]().catch(() => null);
  }, [route.page, onboarded, word]);

  useEffect(() => {
    if (!wantsIndex || open) return;
    let cancelled = false;
    setError(null);
    loadOpenAtlas().then(
      (a) => {
        if (cancelled) return;
        setOpen(a);
        if (import.meta.env.DEV) loadPrivateAtlas(a).then(setPriv, () => null);
      },
      (e: Error) => { if (!cancelled) setError(e.message); },
    );
    return () => { cancelled = true; };
  }, [wantsIndex, open]);

  useEffect(() => {
    const next = dataset === "private" && priv ? priv : open;
    if (next && next !== atlas) {
      store.useDataset(next.id);
      setAtlas(next);
    }
  }, [dataset, open, priv, atlas]);

  return (
    <AtlasContext.Provider value={atlas}>
      <Shell atlas={atlas} error={error} privateAvailable={!!priv} palette={palette} setPalette={setPalette} />
    </AtlasContext.Provider>
  );
}

function Shell({ atlas, error, privateAvailable, palette, setPalette }: {
  atlas: Atlas | null;
  error: string | null;
  privateAvailable: boolean;
  palette: boolean;
  setPalette: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const ready = !!atlas;
  const { route, word } = useLocation();
  const onboarded = useStore((s) => s.settings.onboarded);
  const theme = useStore((s) => s.settings.theme);
  const [launch, setLaunch] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [splash, setSplash] = useState(shouldShowSplash);
  const focus = ready && route.page === "learn";
  const showOnboarding = !onboarded && route.page === "today" && !word;
  const earlyError = error || launchError;
  const earlyToday = <EarlyToday pending={launch} error={earlyError} start={() => {
    if (earlyError) { location.reload(); return; }
    setLaunch(true);
    void routeLoaders.learn().catch(() => null);
  }} />;

  useLayoutEffect(() => {
    const root = document.getElementById("root");
    if (root?.dataset.launchRequested === "true") {
      delete root.dataset.launchRequested;
      if (route.page === "today" && !word) setLaunch(true);
    }
  }, [route.page, word]);

  useEffect(() => {
    if (route.page !== "today") {
      setLaunch(false);
      setLaunchError(null);
      return;
    }
    if (!launch || !atlas || showOnboarding) return;
    let cancelled = false;
    void import("./store/startJourney").then(({ startJourney }) => {
      if (cancelled) return;
      startJourney(atlas);
      setLaunch(false);
    }).catch(() => {
      if (cancelled) return;
      setLaunchError("暂时无法开始，请重新加载后再试。");
      setLaunch(false);
    });
    return () => { cancelled = true; };
  }, [launch, atlas, route.page, showOnboarding]);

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
  }, [focus, setPalette]);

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
        <LoadBoundary key={route.page}>
          <Suspense fallback={route.page === "today" ? earlyToday : <PageLoading />}>
            {route.page === "today" && !showOnboarding &&
              (ready && !launch ? <Today /> : earlyToday)}
            {route.page === "me" && <Me privateAvailable={privateAvailable} />}
            {route.page === "about" && <About />}
            {route.page === "atlas" && (ready ? <AtlasPage route={route} /> : <PageLoading error={error} />)}
            {route.page === "learn" && (ready ? <Learn /> : <PageLoading error={error} />)}
            {route.page === "practice" && (ready ? <Practice /> : <PageLoading error={error} />)}
          </Suspense>
        </LoadBoundary>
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

      {ready && word && (
        <LoadBoundary>
          <Suspense fallback={null}><WordSheet id={word} /></Suspense>
        </LoadBoundary>
      )}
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

export { openWord };
