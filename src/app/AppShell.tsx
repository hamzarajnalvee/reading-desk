import { useEffect } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { CircleHelp, PanelLeftOpen } from "lucide-react";
import { useStore } from "../store/useStore";
import { migrateQuotes } from "../lib/writing";
import { Sidebar } from "../components/Sidebar";
import { CommandPalette } from "../components/CommandPalette";
import { Toaster } from "../components/Toaster";
import { CoachMarks } from "../components/CoachMarks";
import { useMedia } from "../lib/hooks";

export function AppShell() {
  const ui = useStore((s) => s.ui);
  const setUI = useStore((s) => s.setUI);
  const navigate = useNavigate();
  const narrow = useMedia("(max-width: 1024px)");

  useEffect(() => {
    const root = document.documentElement;
    if (ui.theme === "system") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", ui.theme);
  }, [ui.theme]);
  // Quotations used to be stored with blockquote markers. Rewrite those already saved so they show in quotation marks.
  useEffect(() => {
    const run = () => {
      const s = useStore.getState();
      let treesChanged = false;
      const trees = s.trees.map((t) => {
        const understanding = migrateQuotes(t.understanding || "");
        if (understanding === (t.understanding || "")) return t;
        treesChanged = true;
        return { ...t, understanding };
      });
      const nodes = { ...s.nodes };
      let nodesChanged = false;
      for (const n of Object.values(s.nodes)) {
        if (!n.body || !n.body.includes("\n>")) continue;
        const body = migrateQuotes(n.body);
        if (body === n.body) continue;
        nodes[n.id] = { ...n, body };
        nodesChanged = true;
      }
      if (treesChanged || nodesChanged) useStore.setState({ ...(treesChanged ? { trees } : {}), ...(nodesChanged ? { nodes } : {}) });
    };
    if (useStore.persist.hasHydrated()) run();
    return useStore.persist.onFinishHydration(run);
  }, []);
  useEffect(() => { if (narrow) setUI({ sidebarOpen: false }); }, [narrow, setUI]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setUI({ paletteOpen: !useStore.getState().ui.paletteOpen }); }
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") { e.preventDefault(); setUI({ sidebarOpen: !useStore.getState().ui.sidebarOpen }); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setUI]);

  const showSidebar = ui.sidebarOpen && !ui.focus;
  return (
    <div className={`shell${showSidebar ? " has-sidebar" : ""}${ui.focus ? " focus" : ""}`}>
      {showSidebar && <Sidebar />}
      {showSidebar && narrow && <div className="sb-shade" onClick={() => setUI({ sidebarOpen: false })} />}
      {!showSidebar && !ui.focus && (
        <button className="sb-reveal icon-btn" aria-label="Show sidebar" onClick={() => setUI({ sidebarOpen: true })}><PanelLeftOpen size={16} /></button>
      )}
      <main className="main"><Outlet /></main>
      <button className="guide-fab" onClick={() => { setUI({ coachStep: 0 }); if (window.location.pathname !== "/") navigate("/"); }}><CircleHelp size={16} aria-hidden />Guide</button>
      <CommandPalette />
      <Toaster />
      <CoachMarks />
    </div>
  );
}
