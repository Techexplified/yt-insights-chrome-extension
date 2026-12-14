import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import Overlay from "../components/Overlay";
import { getFreshVideoData } from "./scraper";
import type { YouTubeVideoData } from "./scraper";
// @ts-ignore
import overlayStyles from "../../shared/insights.css?inline";

/**
 * The panel must not live inside YouTube's own page structure. Inside it, YouTube containers
 * (transforms, "contain", overflow, their own stacking order) decide where a fixed-position panel
 * ends up and what paints on top of it, which made it blend with the sidebar. So while the panel
 * is open we mount it in its own host attached to <body>, with the highest z-index, and render it
 * there through a portal. The host gets its own shadow root so YouTube's CSS can't affect it.
 */
const useOverlayContainer = (active: boolean) => {
  const [container, setContainer] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!active) return;

    const host = document.createElement("div");
    host.id = "viewstack-overlay-host";
    host.style.cssText =
      "position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;";

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = overlayStyles;
    shadow.appendChild(style);

    const mount = document.createElement("div");
    shadow.appendChild(mount);

    document.body.appendChild(host);
    setContainer(mount);

    return () => {
      host.remove();
      setContainer(null);
    };
  }, [active]);

  return container;
};

type Pos = { x: number; y: number };

// Elements inside the header that must keep working as normal controls (not start a drag).
const INTERACTIVE_TAGS = new Set([
  "BUTTON",
  "A",
  "INPUT",
  "SELECT",
  "TEXTAREA",
  "LABEL",
]);

// Keep the panel on screen: at least part of the header stays visible so it can always be grabbed.
const clampPos = (x: number, y: number, width: number): Pos => ({
  x: Math.min(Math.max(x, 120 - width), window.innerWidth - 120),
  y: Math.min(Math.max(y, 0), window.innerHeight - 60),
});

const InjectorApp: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [data, setData] = useState<YouTubeVideoData | null>(null);

  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);
  const anchorRef = useRef<HTMLDivElement>(null);

  // Dragging. pos === null means "centered"; once dragged it is the panel's top-left in pixels.
  const panelRef = useRef<HTMLDivElement>(null);
  const dragOffset = useRef<Pos | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const [dragging, setDragging] = useState(false);
  const overlayContainer = useOverlayContainer(visible);

  // Always fetch fresh data; ignore responses that were superseded by a newer request.
  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    const fresh = await getFreshVideoData();
    if (id !== requestId.current) return;
    if (!fresh) console.warn("ViewStack: Could not scrape video data");
    setData(fresh);
    setLoading(false);
  }, []);

  const handleAnalyze = () => {
    setData(null); // never show the previous video while loading
    setPos(null); // always open centered
    setVisible(true);
    void load();
  };

  // YouTube is a SPA: when the user opens another video, drop old data (and reload if the panel is open).
  useEffect(() => {
    const onNavigate = () => {
      setData(null);
      if (visible) {
        void load();
      } else {
        requestId.current++;
        setLoading(false);
      }
    };
    window.addEventListener("yt-navigate-finish", onNavigate);
    return () => window.removeEventListener("yt-navigate-finish", onNavigate);
  }, [visible, load]);

  // Drag the panel by its header (but not by the buttons in it).
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    let inHeader = false;
    for (const t of e.nativeEvent.composedPath()) {
      if (t === e.currentTarget) break;
      if (!(t instanceof HTMLElement)) continue;
      if (INTERACTIVE_TAGS.has(t.tagName)) return;
      if (t.classList.contains("yti-header")) inHeader = true;
    }
    if (!inHeader) return;

    const rect = e.currentTarget.getBoundingClientRect();
    dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    setPos({ x: rect.left, y: rect.top }); // same spot, so the panel doesn't jump
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault(); // no text selection while dragging
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const offset = dragOffset.current;
    if (!offset) return;
    const width = e.currentTarget.getBoundingClientRect().width;
    setPos(clampPos(e.clientX - offset.x, e.clientY - offset.y, width));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOffset.current) return;
    dragOffset.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  // If the window is resized, pull a dragged panel back into view.
  useEffect(() => {
    if (!pos) return;
    const onResize = () => {
      const width = panelRef.current?.getBoundingClientRect().width ?? 0;
      setPos((p) => (p ? clampPos(p.x, p.y, width) : p));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [pos !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  // YouTube sometimes rebuilds the actions bar, which removes our button. The panel now lives
  // outside it, so close the panel in that case instead of leaving it orphaned on the page.
  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(() => {
      if (anchorRef.current && !anchorRef.current.isConnected)
        setVisible(false);
    }, 1000);
    return () => clearInterval(timer);
  }, [visible]);

  return (
    <div
      ref={anchorRef}
      style={{ position: "relative", display: "flex", alignItems: "center" }}
    >
      <button
        onClick={handleAnalyze}
        style={{
          backgroundColor: "#23b5b5",
          color: "white",
          border: "1px solid rgba(255,255,255,0.2)",
          borderRadius: "18px",
          padding: "0 16px",
          height: "36px",
          fontSize: "14px",
          fontWeight: 600,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          fontFamily: "Roboto, Arial, sans-serif",
          boxShadow: "0 0 10px rgba(35, 181, 181, 0.4)",
          marginLeft: "8px",
          marginRight: "8px",
        }}
      >
        Analyze
      </button>

      {visible &&
        overlayContainer &&
        createPortal(
          <div
            ref={panelRef}
            className={dragging ? "yti-dragging" : undefined}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            style={{
              position: "fixed",
              ...(pos
                ? {
                    top: 0,
                    left: 0,
                    transform: `translate(${pos.x}px, ${pos.y}px)`,
                  }
                : {
                    top: "50%",
                    left: "50%",
                    transform: "translate(-50%, -50%)",
                  }),
              filter: "drop-shadow(0 10px 30px rgba(0,0,0,0.5))",
            }}
          >
            <Overlay
              data={data}
              loading={loading}
              onClose={() => setVisible(false)}
            />
          </div>,
          overlayContainer,
        )}
    </div>
  );
};

export const initYouTubeOverlay = () => {
  const tryInject = () => {
    if (!window.location.pathname.includes("/watch")) return;

    // Try to inject into the Actions bar (Like, Share, etc.) first
    // If that fails, fallback to next to Subscriber button, but CAREFULLY
    const targets = [
      document.querySelector("#top-level-buttons-computed"), // Old UI
      document.querySelector("ytd-watch-metadata #actions"), // New UI (often contains the menu)
      document.querySelector("ytd-menu-renderer"), // Generic menu
      document.querySelector("#owner #subscribe-button"), // Fallback
    ];

    const target = targets.find((t) => t !== null && t.clientWidth > 0);

    if (target && !document.getElementById("viewstack-injector")) {
      console.log(
        "ViewStack: Injecting Analyze button into",
        target.tagName,
        target.className,
      );

      const host = document.createElement("div");
      host.id = "viewstack-injector";
      host.style.display = "inline-flex";
      host.style.alignItems = "center";

      // If injection is in the subscribe area, add margin
      if (target.id === "subscribe-button") {
        host.style.marginLeft = "12px";
      }

      // Append at the start or end?
      // For actions bar, usually better at the end or valid slot.
      // ytd-menu-renderer usually puts things in a flex row.
      target.appendChild(host);

      const shadow = host.attachShadow({ mode: "open" });

      const style = document.createElement("style");
      style.textContent = overlayStyles;
      shadow.appendChild(style);

      const root = createRoot(shadow);
      root.render(<InjectorApp />);
    }
  };

  // Check frequently
  setInterval(tryInject, 1000);

  // Clear interval if needed? strictly speaking we want to keep checking in case of SPA navs clearing DOM
  // But we have the event listener below.

  window.addEventListener("yt-navigate-finish", () => {
    setTimeout(tryInject, 500);
  });
};
