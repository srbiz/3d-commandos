import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle, ArrowRight, Ban, Bomb, Check, ChevronRight, Clock3, Crosshair,
  Eye, EyeOff, Footprints, HeartPulse, HelpCircle, LocateFixed, Map, Minus,
  MousePointer2, Package, Pause, Play, Plus, Radio, RotateCcw, ShoppingCart,
  ShieldCheck, Star, Swords, Syringe, Target, UserRound, Volume2, VolumeX, Waves, X, type LucideIcon,
} from "lucide-react";
import { audio } from "./audio";
import GameScene, { type GameSceneHandle, type GameSnapshot } from "./game/GameScene";
import { MISSION_ARCHIVE, MISSIONS, SPECIALISTS, type Mission, type SpecialistId, type ToolId } from "./game/data";
import { initAds, removeTopBanner, showInterstitialAd, showRewardedAd } from "./monetization/ads";
import { consumePendingSupplyDrop, initIap, purchase, restorePurchases } from "./monetization/iap";
import { PRODUCTS } from "./monetization/products";
import { useMonetization } from "./monetization/useMonetization";

type Panel = "none" | "operations" | "briefing" | "help" | "pause" | "store" | "outcome";
type Toast = { id: number; text: string; tone: "normal" | "warning" | "success" };

const TOOL_META: Record<ToolId, { label: string; instruction: string; icon: LucideIcon; instant?: boolean }> = {
  knife: { label: "KNIFE", instruction: "Click a sentry for a silent takedown", icon: Swords },
  syringe: { label: "SYRINGE", instruction: "Click a sentry for a silent takedown", icon: Syringe },
  pistol: { label: "PISTOL", instruction: "Click a sentry to fire", icon: Crosshair },
  sniper: { label: "RIFLE", instruction: "Click a distant sentry to fire", icon: Crosshair },
  decoy: { label: "DECOY", instruction: "Click the ground to lure sentries", icon: Radio },
  charge: { label: "CHARGE", instruction: "Click the ground to plant explosives", icon: Bomb },
  medkit: { label: "MEDKIT", instruction: "Heal a nearby wounded operative", icon: HeartPulse, instant: true },
  disguise: { label: "DISGUISE", instruction: "Toggle enemy uniform", icon: UserRound, instant: true },
  dive: { label: "DIVE", instruction: "Submerge at the shoreline", icon: Waves, instant: true },
  crouch: { label: "CROUCH", instruction: "Reduce your visibility", icon: Footprints, instant: true },
  take: { label: "TAKE BODY", instruction: "Click a fallen sentry to shoulder the body", icon: Package },
};

function blankSnapshot(mission: Mission): GameSnapshot {
  return {
    units: mission.squad.map((id) => ({ id, health: 100, alive: true, crouched: false, disguised: false, diving: false, ammo: id === "duke" ? 4 : id === "tread" ? 6 : 5, carrying: false })),
    enemiesRemaining: mission.guardCount,
    alarm: false,
    objectiveDone: false,
    elapsed: 0,
    sabotageProgress: 0,
  };
}

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remaining = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remaining}`;
}

function Portrait({ id, className = "" }: { id: SpecialistId; className?: string }) {
  const position = SPECIALISTS[id].portrait;
  return (
    <div
      className={`portrait ${className}`}
      style={{ backgroundPosition: `${(position % 3) * 50}% ${Math.floor(position / 3) * 100}%` }}
      aria-hidden="true"
    />
  );
}

function Brand() {
  return (
    <div className="brand" aria-label="Commandos Behind Enemy Lines">
      <div className="brand-insignia" aria-hidden="true">
        <svg viewBox="0 0 46 46" fill="none">
          <path d="M23 2 28.1 17.9 44 23 28.1 28.1 23 44 17.9 28.1 2 23 17.9 17.9 23 2Z" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="23" cy="23" r="7.1" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="23" cy="23" r="2" fill="currentColor" />
        </svg>
      </div>
      <div className="brand-text">
        <span className="brand-title">COMMANDOS</span>
        <span className="brand-subtitle">BEHIND ENEMY LINES</span>
      </div>
    </div>
  );
}

export default function App() {
  const [mission, setMission] = useState<Mission>(MISSIONS[0]);
  const [restartKey, setRestartKey] = useState(0);
  const [selectedId, setSelectedId] = useState<SpecialistId>(MISSIONS[0].squad[0]);
  const [activeTool, setActiveTool] = useState<ToolId | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot>(() => blankSnapshot(MISSIONS[0]));
  const [showVision, setShowVision] = useState(true);
  const [muted, setMuted] = useState(audio.isMuted());
  const [panel, setPanel] = useState<Panel>("none");
  // True while a child panel (store / help / operations) was opened from the
  // pause menu, so closing it returns to the pause menu instead of the game.
  const [openedFromPause, setOpenedFromPause] = useState(false);
  const closeChildPanel = () => {
    setPanel(openedFromPause ? "pause" : "none");
    setOpenedFromPause(false);
  };
  const [preview, setPreview] = useState<Mission>(MISSIONS[0]);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [outcome, setOutcome] = useState<"success" | "failure" | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const gameRef = useRef<GameSceneHandle>(null);
  const mono = useMonetization();

  const selectedSpecialist = SPECIALISTS[selectedId];
  const selectedUnit = snapshot.units.find((unit) => unit.id === selectedId);
  const nextMission = MISSIONS[MISSIONS.findIndex((item) => item.id === mission.id) + 1];

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast((current) => current?.id === toast.id ? null : current), 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  // Monetization startup: Google Play Billing first (so entitlements are
  // known), then AdMob (skips the banner/interstitials after "Remove Ads").
  useEffect(() => {
    void (async () => {
      await initIap();
      await initAds();
    })();
  }, []);

  // The "Remove Ads" purchase takes effect immediately.
  useEffect(() => {
    if (mono.entitlements.removeAds) void removeTopBanner();
  }, [mono.entitlements.removeAds]);

  // A purchased "Field Supplies" consumable is applied as an in-game resupply.
  useEffect(() => {
    if (mono.pendingSupplyDrop <= 0) return;
    consumePendingSupplyDrop();
    gameRef.current?.command("resupply");
    notify("Field supplies delivered. Health and ammunition restored.", "success");
  }, [mono.pendingSupplyDrop]);

  function notify(text: string, tone: Toast["tone"] = "normal") {
    setToast({ id: Date.now() + Math.random(), text, tone });
  }

  async function deploy(next: Mission) {
    // Natural break between missions: interstitial first (skipped after
    // "Remove Ads" or when nothing is loaded).
    await showInterstitialAd();
    setMission(next);
    setSelectedId(next.squad[0]);
    setActiveTool(null);
    setSnapshot(blankSnapshot(next));
    setOutcome(null);
    setArchiveOpen(false);
    setOpenedFromPause(false);
    setPanel("none");
    setRestartKey((value) => value + 1);
    notify(`Operation ${next.number} deployed. Stay out of sight.`);
  }

  function restart() { void deploy(mission); }

  async function handleWatchRewarded() {
    if (!mono.native) {
      notify("Rewarded transmissions only run in the Android build.", "warning");
      return;
    }
    const reward = await showRewardedAd();
    if (reward.earned) {
      gameRef.current?.command("resupply");
      notify("Supply drop inbound. Squad restored to full strength.", "success");
      setPanel("none");
    } else {
      notify("Transmission ended without a supply drop.", "warning");
    }
  }

  function chooseTool(tool: ToolId) {
    if (TOOL_META[tool].instant) {
      gameRef.current?.command(tool);
      return;
    }
    setActiveTool((current) => current === tool ? null : tool);
  }

  function openOperations() {
    setPreview(mission);
    setArchiveOpen(false);
    setOpenedFromPause(panel === "pause");
    setPanel("operations");
  }

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)) return;
      const key = event.key.toLowerCase();
      if ([" ", "escape", "1", "2", "3", "4", "5", "q", "e", "r", "t", "f", "v", "c", "m"].includes(key)) event.preventDefault();
      if (key === "escape") {
        if (panel === "outcome") return;
        if (panel !== "none") closeChildPanel();
        else if (activeTool) setActiveTool(null);
        else setPanel("pause");
        return;
      }
      if (key === " ") {
        if (panel === "none") setPanel("pause");
        else if (panel === "pause") setPanel("none");
        return;
      }
      if (panel !== "none") return;
      if (/^[1-5]$/.test(key)) {
        const id = mission.squad[Number(key) - 1];
        if (id) { setSelectedId(id); setActiveTool(null); }
      }
      if (["q", "e", "r", "t"].includes(key)) {
        const index = { q: 0, e: 1, r: 2, t: 3 }[key as "q" | "e" | "r" | "t"];
        const tool = SPECIALISTS[selectedId].tools[index];
        if (tool) chooseTool(tool);
      }
      if (key === "c") gameRef.current?.command("crouch");
      if (key === "m") {
        const next = !audio.isMuted();
        audio.setMuted(next);
        setMuted(next);
      }
      if (key === "f") gameRef.current?.command(snapshot.objectiveDone ? "extract" : "interact");
      if (key === "v") setShowVision((value) => !value);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [activeTool, mission, panel, selectedId, snapshot.objectiveDone]);

  // Audio: start the Web Audio context on the first user gesture (autoplay
  // policy), play a soft click on every button, and the outcome stingers.
  useEffect(() => {
    const unlock = () => {
      audio.unlock();
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    const onClick = (event: MouseEvent) => {
      if ((event.target as HTMLElement | null)?.closest("button")) audio.play("click");
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
      document.removeEventListener("click", onClick);
    };
  }, []);

  useEffect(() => {
    if (outcome === "success") audio.play("success");
    else if (outcome === "failure") audio.play("fail");
  }, [outcome]);

  return (
    <main className="game-shell">
      <GameScene
        ref={gameRef}
        mission={mission}
        restartKey={restartKey}
        selectedId={selectedId}
        activeTool={activeTool}
        playing={panel === "none" && !outcome}
        showVision={showVision}
        onSelect={(id) => { setSelectedId(id); setActiveTool(null); }}
        onSnapshot={(next) => {
          setSnapshot(next);
          setSelectedId((current) => next.units.find((unit) => unit.id === current)?.alive ? current : next.units.find((unit) => unit.alive)?.id ?? current);
        }}
        onNotify={notify}
        onOutcome={(result) => { setOutcome(result); setPanel("outcome"); }}
      />
      <div className="scene-grade" aria-hidden="true" />
      <div className="scene-grain" aria-hidden="true" />

      <header className="topbar">
        <Brand />
        <div className="topbar-operation">
          <span className={`status-pip ${snapshot.alarm ? "danger" : ""}`} />
          <span className="operation-state">{snapshot.alarm ? "ENEMY ALERTED" : "STEALTH ACTIVE"}</span>
          <span className="topbar-rule" />
          <span>OP. {mission.number}</span>
          <span className="topbar-slash">/</span>
          <span>{mission.theater} 1941</span>
        </div>
        <div className="topbar-actions">
          <button className="topbar-text-button" onClick={openOperations} aria-label="Open operations"><Map size={16} strokeWidth={1.7} /> <span>OPERATIONS</span></button>
          <span className="topbar-action-divider" />
          <button className="topbar-icon-button" onClick={() => setPanel("help")} aria-label="How to play" title="How to play"><HelpCircle size={19} strokeWidth={1.65} /></button>
          <button className="topbar-icon-button" onClick={() => setPanel("pause")} aria-label="Pause game" title="Pause"><Pause size={18} strokeWidth={1.7} /></button>
          <button
            className="topbar-icon-button"
            onClick={() => { const next = !audio.isMuted(); audio.setMuted(next); setMuted(next); }}
            aria-label={muted ? "Unmute sound" : "Mute sound"}
            title={muted ? "Sound off" : "Sound on"}
          >
            {muted ? <VolumeX size={18} strokeWidth={1.7} /> : <Volume2 size={18} strokeWidth={1.7} />}
          </button>
        </div>
      </header>

      <aside className="mission-panel">
        <div className="eyebrow-line"><span>FIELD BRIEFING</span><span>{mission.number} / 20</span></div>
        <h1>{mission.title}<span className="title-period">.</span></h1>
        <p className="mission-summary">{mission.summary}</p>
        <div className="mission-divider" />
        <div className="mission-objectives-label">MISSION OBJECTIVES</div>
        <div className={`objective-row ${snapshot.objectiveDone ? "complete" : ""}`}>
          <span className="objective-index">01</span><span className="objective-name">{mission.objective}</span>
          {snapshot.objectiveDone ? <Check size={16} /> : <span className="objective-empty" />}
        </div>
        <div className="objective-row"><span className="objective-index">02</span><span className="objective-name">Extract the squad</span><span className="objective-empty" /></div>
        <button className="briefing-link" onClick={() => setPanel("briefing")}>VIEW FULL BRIEFING <ChevronRight size={14} /></button>
        <div className="mission-location"><span className="location-rule" /><span>{mission.location.toUpperCase()} <b>/</b> {mission.date}</span></div>
      </aside>

      <div className="field-controls" aria-label="Camera and tactical controls">
        <button className={showVision ? "selected" : ""} onClick={() => setShowVision((value) => !value)} title={showVision ? "Hide sightlines (V)" : "Show sightlines (V)"} aria-label={showVision ? "Hide guard sightlines" : "Show guard sightlines"}>{showVision ? <Eye size={18} /> : <EyeOff size={18} />}</button>
        <span className="field-controls-separator" />
        <button onClick={() => gameRef.current?.command("zoom-in")} title="Zoom in" aria-label="Zoom in"><Plus size={18} /></button>
        <button onClick={() => gameRef.current?.command("zoom-out")} title="Zoom out" aria-label="Zoom out"><Minus size={18} /></button>
        <button onClick={() => gameRef.current?.command("focus")} title="Center on selected operative" aria-label="Center camera"><LocateFixed size={18} /></button>
      </div>

      {snapshot.sabotageProgress > 0 && !snapshot.objectiveDone && (
        <div className="sabotage-progress"><div className="sabotage-progress-label"><Bomb size={15} /> PLANTING CHARGE <span>{Math.round(snapshot.sabotageProgress * 100)}%</span></div><div className="sabotage-track"><span style={{ width: `${snapshot.sabotageProgress * 100}%` }} /></div></div>
      )}
      {activeTool && panel === "none" && (
        <div className="tool-instruction" key={activeTool}><Target size={15} /><strong>{TOOL_META[activeTool].label} SELECTED</strong><span>{activeTool === "take" && snapshot.units.find((item) => item.id === selectedId)?.carrying ? "Tap the ground to lay the body down" : TOOL_META[activeTool].instruction}</span><button onClick={() => setActiveTool(null)} aria-label="Cancel selected tool"><X size={14} /></button></div>
      )}
      {toast && (
        <div className={`game-toast ${toast.tone}`} key={toast.id} role="status">{toast.tone === "warning" ? <AlertTriangle size={16} /> : toast.tone === "success" ? <Check size={16} /> : <Radio size={16} />}<span>{toast.text}</span></div>
      )}
      <div className="canvas-legend"><span className="legend-line" /> CLICK TO MOVE <span className="legend-dot">/</span> WASD TO PAN <span className="legend-dot">/</span> SCROLL TO ZOOM</div>

      <footer className="command-dock">
        <div className="dock-squad-heading"><span className="dock-eyebrow">YOUR SQUAD</span><strong>{String(snapshot.units.filter((unit) => unit.alive).length).padStart(2, "0")}<span> / {String(mission.squad.length).padStart(2, "0")}</span></strong><span className="dock-small">OPERATIVES</span></div>
        <div className="squad-roster" aria-label="Select operative">
          {mission.squad.map((id, index) => {
            const soldier = SPECIALISTS[id];
            const unit = snapshot.units.find((item) => item.id === id);
            return (
              <button key={id} className={`squad-member ${selectedId === id ? "active" : ""} ${unit?.alive === false ? "fallen" : ""}`} onClick={() => { if (unit?.alive) { setSelectedId(id); setActiveTool(null); } }} disabled={unit?.alive === false} title={`${soldier.name} - ${soldier.role} (${index + 1})`} aria-label={`Select ${soldier.callsign}, ${soldier.role}`}>
                <Portrait id={id} /><span className="squad-member-name">{soldier.callsign}</span><span className="squad-member-index">{index + 1}</span>
              </button>
            );
          })}
        </div>
        <div className="dock-divider" />
        <div className="selected-info"><span className="dock-eyebrow">SELECTED OPERATIVE</span><strong>{selectedSpecialist.role}</strong><span className="selected-name">{selectedSpecialist.name}</span><div className="health-line"><span style={{ width: `${selectedUnit?.health ?? 0}%` }} /></div><span className="health-label">HEALTH <b>{selectedUnit?.health ?? 0}%</b></span></div>
        <div className="dock-divider actions-divider" />
        <div className="actions-group"><span className="dock-eyebrow">FIELD EQUIPMENT</span><div className="ability-buttons">
          {selectedSpecialist.tools.map((tool, index) => {
            const meta = TOOL_META[tool];
            const Icon = meta.icon;
            const toggled = (tool === "crouch" && selectedUnit?.crouched) || (tool === "disguise" && selectedUnit?.disguised) || (tool === "dive" && selectedUnit?.diving);
            const slot = ["Q", "E", "R", "T"][index] ?? "";
            return <button className={`ability-button ${activeTool === tool || toggled ? "active" : ""}`} key={tool} onClick={() => chooseTool(tool)} title={`${meta.instruction} (${slot})`} aria-label={`${meta.label}: ${meta.instruction}`}><span className="ability-key">{slot}</span><Icon size={21} strokeWidth={1.55} /><span className="ability-label">{meta.label}</span></button>;
          })}
        </div></div>
        <div className="mission-action"><button className={snapshot.objectiveDone ? "extraction-button" : ""} onClick={() => gameRef.current?.command(snapshot.objectiveDone ? "extract" : "interact")}>{snapshot.objectiveDone ? <ShieldCheck size={17} /> : <Target size={17} />}<span>{snapshot.objectiveDone ? "EXTRACT SQUAD" : "SABOTAGE TARGET"}</span><ArrowRight size={17} /></button><span><kbd>F</kbd> {snapshot.objectiveDone ? "MOVE ALL TO RENDEZVOUS" : "MOVE TO MISSION TARGET"}</span></div>
      </footer>

      {panel !== "none" && (
        <div className="overlay-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && panel !== "outcome") closeChildPanel(); }}>
          {panel === "operations" && (
            <section className="operations-window" role="dialog" aria-modal="true" aria-label="Choose an operation">
              <div className="operations-art"><div className="operations-art-content"><span className="modal-kicker">THE NORTHERN CAMPAIGN / 1941</span><h2>Every move<br />has a consequence<span>.</span></h2><p>{preview.briefing}</p><div className="art-coordinate">{preview.location.toUpperCase()} <span>/</span> {preview.date}</div></div></div>
              <div className="operations-content">
                <div className="modal-header"><div><span className="modal-kicker">FIELD OPERATIONS</span><h3>Select a mission</h3></div><button className="modal-close" onClick={closeChildPanel} aria-label="Close"><X size={20} /></button></div>
                {!archiveOpen ? <>
                  <p className="modal-intro">Three playable 3D operations based on the original campaign.</p>
                  <div className="mission-picker">{MISSIONS.map((item) => <button key={item.id} className={`mission-choice ${preview.id === item.id ? "active" : ""}`} onClick={() => setPreview(item)}><span className="mission-choice-number">{item.number}</span><span className="mission-choice-main"><strong>{item.title}</strong><small>{item.theater} <span>/</span> {item.squad.length} OPERATIVES <span>/</span> {item.date}</small></span><ChevronRight size={18} /></button>)}</div>
                  <div className="operations-bottom"><button className="archive-link" onClick={() => setArchiveOpen(true)}>VIEW ALL 20 ORIGINAL MISSIONS <ArrowRight size={15} /></button><button className="deploy-button" onClick={() => deploy(preview)}>DEPLOY SQUAD <ArrowRight size={17} /></button></div>
                </> : <>
                  <p className="modal-intro">The original 1998 campaign spans Norway, North Africa, Normandy and Germany. Available playable operations are highlighted.</p>
                  <div className="archive-list">{MISSION_ARCHIVE.map((title, index) => { const playable = MISSIONS.find((item) => item.number === String(index + 1).padStart(2, "0")); return <div key={title} className={playable ? "archive-item playable" : "archive-item"}><span>{String(index + 1).padStart(2, "0")}</span><strong>{title}</strong><small>{playable ? "PLAYABLE" : "ARCHIVE"}</small></div>; })}</div>
                  <button className="archive-back" onClick={() => setArchiveOpen(false)}><ArrowRight size={15} /> BACK TO PLAYABLE OPERATIONS</button>
                </>}
              </div>
            </section>
          )}

          {panel === "briefing" && (
            <section className="briefing-window" role="dialog" aria-modal="true" aria-label="Mission briefing"><div className="briefing-photo" /><div className="briefing-body"><button className="modal-close" onClick={closeChildPanel} aria-label="Close"><X size={20} /></button><span className="modal-kicker">CLASSIFIED / OPERATION {mission.number}</span><h2>{mission.title}<span>.</span></h2><div className="briefing-meta"><span>{mission.location}</span><span>{mission.date}</span></div><div className="briefing-rule" /><span className="briefing-section-label">ORDERS FROM COMMAND</span><p>{mission.briefing}</p><div className="briefing-team"><span>ASSIGNED SQUAD</span><strong>{mission.squad.map((id) => SPECIALISTS[id].callsign).join("  /  ")}</strong></div><button className="deploy-button" onClick={closeChildPanel}>RETURN TO FIELD <ArrowRight size={17} /></button></div></section>
          )}

          {panel === "help" && (
            <section className="compact-window help-window" role="dialog" aria-modal="true" aria-label="How to play">
              <div className="compact-top"><span className="modal-kicker">FIELD MANUAL / 01</span><button className="modal-close" onClick={closeChildPanel} aria-label="Close"><X size={20} /></button></div><h2>Plan quietly.<br /><em>Move precisely.</em></h2><p className="help-intro">Watch guard sightlines, combine your specialists' abilities, disable the target, and bring the squad home.</p>
              <div className="help-grid"><div><MousePointer2 size={19} /><strong>MOVE & SELECT</strong><p>Click an operative or portrait to select. Click terrain to move, or a target to interact. Drag the battlefield to pan on touch screens.</p></div><div><Eye size={19} /><strong>STAY UNSEEN</strong><p>Use V to show sightlines. Crouch to reduce detection. An alerted garrison will pursue and fire on your team.</p></div><div><Swords size={19} /><strong>USE EQUIPMENT</strong><p>Press Q, E or R for the selected commando's tools, then click a guard or a position to use them.</p></div><div><Target size={19} /><strong>COMPLETE THE MISSION</strong><p>Press F or use the action button to sabotage the target. Extract everyone after the objective is complete.</p></div></div>
              <div className="keyboard-strip"><span><kbd>1-5</kbd> SELECT</span><span><kbd>WASD</kbd> PAN</span><span><kbd>SCROLL</kbd> ZOOM</span><span><kbd>SPACE</kbd> PAUSE</span></div><button className="deploy-button" onClick={closeChildPanel}>BACK TO OPERATION <ArrowRight size={17} /></button>
            </section>
          )}

          {panel === "pause" && (
            <section className="compact-window pause-window" role="dialog" aria-modal="true" aria-label="Game paused"><div className="compact-top"><span className="modal-kicker">OPERATION {mission.number} / {mission.theater}</span><button className="modal-close" onClick={() => setPanel("none")} aria-label="Close"><X size={20} /></button></div><div className="pause-emblem"><Pause size={28} strokeWidth={1.2} /></div><h2>Operation paused<span>.</span></h2><p>Take a moment. The enemy won't.</p><div className="pause-timer"><Clock3 size={16} /> TIME IN FIELD <strong>{formatTime(snapshot.elapsed)}</strong></div><div className="pause-actions"><button className="deploy-button" onClick={() => setPanel("none")}><Play size={17} /> RESUME OPERATION <ArrowRight size={17} /></button><button onClick={restart}><RotateCcw size={17} /> RESTART MISSION</button><button onClick={openOperations}><Map size={17} /> CHOOSE OPERATION</button><button onClick={handleWatchRewarded}><Play size={17} /> WATCH AD — SQUAD RESUPPLY</button><button onClick={() => { setOpenedFromPause(true); setPanel("store"); }}><ShoppingCart size={17} /> FIELD ARMORY (STORE)</button><button onClick={() => { setOpenedFromPause(true); setPanel("help"); }}><HelpCircle size={17} /> FIELD MANUAL</button></div></section>
          )}

          {panel === "store" && (
            <section className="compact-window store-window" role="dialog" aria-modal="true" aria-label="Field armory">
              <div className="compact-top"><span className="modal-kicker">FIELD ARMORY / SUPPLY &amp; UPGRADES</span><button className="modal-close" onClick={closeChildPanel} aria-label="Close"><X size={20} /></button></div>
              <h2>Keep the campaign <em>supplied</em>.</h2>
              <p className="store-intro">Purchases are processed by Google Play. Ads stay optional — the rewarded transmission in the pause menu is always an alternative to paying.</p>
              <div className="store-grid">
                {PRODUCTS.map((product) => {
                  const owned = product.kind === "non-consumable" && mono.owned[product.id];
                  const busy = mono.busy === product.id;
                  const Icon = product.id === "commandos_remove_ads" ? Ban : product.id === "commandos_supporter" ? Star : Package;
                  return (
                    <div className={`store-item ${owned ? "owned" : ""}`} key={product.id}>
                      <div className="store-item-icon"><Icon size={20} strokeWidth={1.6} /></div>
                      <div className="store-item-main"><strong>{product.title}</strong><p>{product.blurb}</p></div>
                      <div className="store-item-action">
                        <span className="store-price">{mono.prices[product.id] ?? product.priceLabel}</span>
                        <button
                          className="store-buy"
                          disabled={!mono.native || mono.status !== "ready" || mono.busy !== null || !!owned}
                          onClick={() => void purchase(product.id)}
                        >
                          {owned ? "OWNED" : busy ? "WORKING…" : mono.native ? "BUY" : "ANDROID ONLY"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="store-footer">
                <button className="store-restore" disabled={!mono.native || mono.status !== "ready" || mono.busy !== null} onClick={() => void restorePurchases()}>RESTORE PURCHASES</button>
                <span className="store-status" role="status">
                  {mono.error ?? (mono.status === "initializing" ? "Contacting Google Play…" : mono.status === "error" ? "Store unavailable." : "")}
                </span>
              </div>
              <p className="store-footnote">Prefer to pay with time? Close this panel and choose <b>WATCH AD — SQUAD RESUPPLY</b> from the pause menu.</p>
            </section>
          )}

          {panel === "outcome" && outcome && (
            <section className="compact-window outcome-window" role="dialog" aria-modal="true" aria-label={outcome === "success" ? "Mission accomplished" : "Mission failed"}><span className="modal-kicker">OPERATION {mission.number} / AFTER ACTION REPORT</span><div className={`outcome-icon ${outcome}`}>{outcome === "success" ? <ShieldCheck size={35} strokeWidth={1.3} /> : <AlertTriangle size={35} strokeWidth={1.3} />}</div><h2>{outcome === "success" ? "Mission accomplished" : "Mission failed"}<span>.</span></h2><p>{outcome === "success" ? snapshot.units.every((unit) => unit.alive) ? "The target is down, and every operative made it out. Command has another assignment waiting." : "The target is down and the survivors are safe, but the squad paid a price. Command has another assignment waiting." : "Your squad can no longer complete the objective. Study the patrols and try a different approach."}</p><div className="outcome-details"><span>TIME IN FIELD <b>{formatTime(snapshot.elapsed)}</b></span><span>OPERATIVES SURVIVED <b>{snapshot.units.filter((unit) => unit.alive).length} / {mission.squad.length}</b></span><span>SENTRIES REMAINING <b>{snapshot.enemiesRemaining}</b></span></div><div className="outcome-actions">{outcome === "success" && nextMission && <button className="deploy-button" onClick={() => deploy(nextMission)}>NEXT OPERATION <ArrowRight size={17} /></button>}<button className={outcome === "failure" ? "deploy-button" : "secondary-action"} onClick={restart}><RotateCcw size={17} /> RETRY OPERATION</button><button className="text-action" onClick={openOperations}>BROWSE OPERATIONS <ChevronRight size={15} /></button></div></section>
          )}
        </div>
      )}
    </main>
  );
}