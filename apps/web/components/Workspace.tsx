"use client";

import { useCallback, useEffect, useState } from "react";
import { AgentPanel } from "@/components/AgentPanel";
import { AgentWindow } from "@/components/AgentWindow";
import { ApprovalsWindow } from "@/components/ApprovalsWindow";
import { ChatView } from "@/components/ChatView";
import { Composer } from "@/components/Composer";
import { GoalsWindow } from "@/components/GoalsWindow";
import { GroupChatView } from "@/components/GroupChatView";
import { GroupMembersPanel } from "@/components/GroupMembersPanel";
import { MenuIcon, PanelIcon } from "@/components/Icons";
import { KnowledgeWindow } from "@/components/KnowledgeWindow";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NavRail, type NavArea } from "@/components/NavRail";
import { NewAgentDialog } from "@/components/NewAgentDialog";
import { NewGroupDialog } from "@/components/NewGroupDialog";
import { SettingsDialog, type SettingsTab } from "@/components/SettingsDialog";
import { Sidebar } from "@/components/Sidebar";
import { TabBar } from "@/components/TabBar";
import { ToolsView } from "@/components/ToolsView";
import { Tour } from "@/components/tour/Tour";
import { chatSurface, mobileHeader, panelOpenButton, withoutTabs } from "@/components/ui";
import { api } from "@/lib/api";
import { draftKeyOf } from "@/lib/drafts";
import { useT } from "@/lib/i18n";
import { useActivity, WorkingAgents } from "@/lib/useActivity";
import { useApprovals } from "@/lib/useApprovals";
import { useGroups } from "@/lib/useGroups";
import { usePreferences } from "@/lib/preferences";
import { useNotificationTarget } from "@/lib/useNotificationTarget";
import { useProviders } from "@/lib/useProviders";
import { chatPlace, useTabs, type Place } from "@/lib/useTabs";
import { useWorkspace } from "@/lib/useWorkspace";

/** Bereiche, die über dem Chat liegen. Es ist immer höchstens einer offen. */
type Area = "new" | "agent" | "goals" | "knowledge" | "approvals";

/**
 * Der Hauptbildschirm. Er hält fest, welcher Bereich offen ist, und gibt Daten und Aktionen an
 * alle Teile weiter. Die Daten selbst liegen in useWorkspace (Chats), useGroups (Gruppenchats) und
 * useTabs (offene Tabs).
 */
export function Workspace({ startWithTour }: { startWithTour: boolean }) {
  const ws = useWorkspace();
  const groups = useGroups(ws.agents);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [area, setArea] = useState<Area | null>(null);
  // Ein Eintrag je wartendem Ziel: der Bot, zu dem es gehört.
  const [waitingGoals, setWaitingGoals] = useState<string[]>([]);
  // Ein angefangener Bot bleibt erhalten, wenn man zwischendurch woanders nachsieht.
  const [newBotStarted, setNewBotStarted] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupPanelOpen, setGroupPanelOpen] = useState(false);
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const { prefs, update } = usePreferences();
  const { providers, checking, refresh } = useProviders();
  const { t, language } = useT();
  const panelOpen = prefs.panelOpen;
  const approvals = useApprovals(`${ws.running}-${ws.chatId}`, ws.reloadChat);
  const working = useActivity(`${ws.running}-${groups.running}`);
  const tabs = useTabs({
    place: groups.group
      ? { agentId: null, chatId: null, groupId: groups.group.id }
      : chatPlace(ws.agentId, ws.chatId),
    ready: Boolean(ws.agent) && groups.ready,
    exists: (tab) =>
      tab.groupId
        ? groups.groups.some((group) => group.id === tab.groupId)
        : ws.agents.some((agent) => agent.id === tab.agentId),
    chatTitles: ws.chats,
    onOpen: openPlace,
  });

  // Welche Ziele auf eine Antwort warten: für die Zahl neben „Ziele“ und den Hinweis beim Bot.
  const refreshWaitingGoals = useCallback(() => {
    api
      .allGoals()
      .then((list) => {
        setWaitingGoals(list.filter((goal) => goal.waiting).map((goal) => goal.agent_id));
      })
      .catch(() => {
        // Keep the last known count when the request fails.
      });
  }, [language]);

  // Auf kleinen Bildschirmen wäre die Leiste über dem Chat im Weg.
  useEffect(() => {
    if (window.matchMedia("(min-width: 768px)").matches) setGroupPanelOpen(true);
  }, []);

  // Erst wenn der Chat da ist: So kann der Fokus nach der Tour ins Eingabefeld zurück.
  const chatReady = tabs.tabs.length > 0;
  useNotificationTarget(chatReady, (place) => {
    setSettings(null);
    showChatArea();
    openPlace(place);
  });

  useEffect(() => {
    if (startWithTour && chatReady) setTourOpen(true);
  }, [startWithTour, chatReady]);

  useEffect(() => {
    refreshWaitingGoals();
  }, [refreshWaitingGoals]);

  // Wechselt den Bereich und bringt dabei auf den neuesten Stand, was der alte verändert haben kann.
  const showArea = (next: Area | null) => {
    if (area === "agent" || area === "goals") refreshWaitingGoals();
    // Der Chat dahinter zeigt sonst noch die Karte, über die gerade entschieden wurde.
    if (area === "approvals") {
      if (ws.chatId && approvals.runs[ws.chatId]) ws.reloadChat(ws.chatId);
      approvals.clearFinished();
    }
    setMenuOpen(false);
    setArea(next);
  };
  const closeArea = () => showArea(null);

  // Zeigt, was in einem Tab offen ist.
  function openPlace({ agentId, chatId, groupId }: Place) {
    if (groupId) return void groups.open(groupId);
    groups.close();
    ws.show(agentId, chatId);
  }

  // Hat der Bot schon einen Tab, geht es dort weiter statt mit einem leeren Chat.
  function selectAgent(id: string) {
    const open = tabs.tabs.find((tab) => tab.agentId === id);
    if (id === ws.agentId) groups.close();
    else if (open) tabs.activate(open);
    else openPlace(chatPlace(id));
  }

  // Mit dem Bot verschwinden auch seine Tabs, sein Platz in Gruppenchats und was bei ihm wartet.
  async function deleteAgent(id: string) {
    await ws.deleteAgent(id);
    tabs.close((tab) => tab.agentId === id);
    void groups.refresh();
    void approvals.load();
    refreshWaitingGoals();
  }

  // Macht den Chat frei, der unter den Bereichen, den Apps und auf dem Handy unter dem Menü liegt.
  const showChatArea = () => {
    closeArea();
    setToolsOpen(false);
  };

  // Nach der Tour soll der Chat zu sehen sein, egal was vorher offen war.
  const startTour = () => {
    setSettings(null);
    showChatArea();
    setTourOpen(true);
  };

  if (ws.loadError) return <Notice text={t(ws.loadError)} hint={t("common.page.backendHint")} />;
  if (!ws.agent || !chatReady) return <LoadingScreen />;
  const agent = ws.agent;
  const sharedAreaOpen = area !== null && area !== "agent";
  // Die Tabs gehören zu den Chats. Ist etwas anderes offen, sind sie solange weg.
  const showTabs = !area && !toolsOpen && !settings && !newGroupOpen && !tourOpen;
  const activeGroup = toolsOpen ? null : groups.group;
  // Jeder Tab behält seine angefangene Nachricht, getrennt je Bot oder Gruppe.
  const draftKey = draftKeyOf(tabs.active, activeGroup?.id ?? agent.id);

  // Ein neuer Chat gehört in den Tab, in dem er begonnen wurde, auch wenn schon ein anderer offen ist.
  const fillTab = (chatId: string, shown: boolean) =>
    tabs.fill(tabs.active, chatPlace(agent.id, chatId), shown);

  // „Chats“ und „Apps“ sind keine Fenster über dem Chat, sondern das, was darunter liegt. Darum
  // schließen sie nur das offene Fenster. Die Apps gehören zu einem Bot, nicht zu einer Gruppe.
  const openNavArea = (next: NavArea) => {
    if (next === "chats" || next === "apps") {
      closeArea();
      setToolsOpen(next === "apps");
      return;
    }
    if (next === "approvals") void approvals.load();
    showArea(next);
  };

  return (
    <WorkingAgents value={working}>
      <div className="tinted flex h-dvh" style={showTabs ? undefined : withoutTabs}>
        <div className={`${menuOpen ? "fixed inset-0 z-20 flex" : "hidden"} md:static md:flex md:shrink-0`}>
          {/* Eigener Hintergrund, sonst schiene auf dem Handy der Chat durch das offene Menü. */}
          <div className="flex min-w-0 bg-chrome">
            <NavRail
              current={currentNavArea(area, toolsOpen)}
              waitingGoals={waitingGoals.length}
              pendingApprovals={approvals.open.length}
              onOpen={openNavArea}
              onOpenSettings={() => {
                setMenuOpen(false);
                setSettings("models");
              }}
            />
            <Sidebar
              menuOpen={menuOpen}
              agents={ws.agents}
              agentId={ws.agentId}
              chats={ws.chats}
              chatId={area ? null : ws.chatId}
              groups={groups.groups}
              groupId={groups.groupId}
              groupOpen={Boolean(activeGroup) || sharedAreaOpen}
              onSelectAgent={(id) => {
                closeArea();
                selectAgent(id);
              }}
              onSelectChat={(id) => {
                showChatArea();
                openPlace(chatPlace(ws.agentId, id));
              }}
              onDeleteChat={(id) => {
                if (!window.confirm(t("common.chat.deleteConfirm"))) return;
                void ws.deleteChat(id).then(() => tabs.close((tab) => tab.chatId === id));
              }}
              onRenameChat={(id, title) => void ws.renameChat(id, title)}
              onSelectGroup={(id) => {
                showChatArea();
                void groups.open(id);
              }}
              onNewGroup={() => {
                setMenuOpen(false);
                setNewGroupOpen(true);
              }}
              onRenameGroup={(id, title) => {
                void groups.rename(id, title).catch((error: unknown) => {
                  window.alert((error as Error).message);
                });
              }}
              onDeleteGroup={(id) => {
                if (window.confirm(t("common.group.deleteConfirm"))) {
                  void groups
                    .remove(id)
                    .then(() => tabs.close((tab) => tab.groupId === id))
                    .catch((error: unknown) => {
                      window.alert((error as Error).message);
                    });
                }
              }}
              toolsOpen={toolsOpen}
              newAgentOpen={area === "new"}
              onNewAgent={() => {
                setNewBotStarted(true);
                showArea("new");
              }}
              waitingAgents={[...waitingGoals, ...approvals.open.map((item) => item.agent_id)]}
              onEditAgent={(id) => {
                selectAgent(id);
                showArea("agent");
              }}
              onDeleteAgent={(bot) => {
                if (!window.confirm(t("agent.general.deleteConfirm", { name: bot.name }))) return;
                void deleteAgent(bot.id)
                  .then(() => {
                    // Das offene Fenster würde sonst zum nächsten Bot springen.
                    if (area === "agent" && bot.id === agent.id) closeArea();
                  })
                  .catch((error: unknown) => {
                    window.alert((error as Error).message);
                  });
              }}
            />
          </div>
          <button
            aria-label={t("common.menu.close")}
            className="min-w-10 flex-1 scrim md:hidden"
            onClick={() => setMenuOpen(false)}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {showTabs ? (
            <TabBar
              tabs={tabs.tabs}
              active={tabs.active}
              agents={ws.agents}
              groups={groups.groups}
              onSelect={(tab) => {
                if (tab.key !== tabs.active) tabs.activate(tab);
              }}
              onClose={(tab) => tabs.close((item) => item.key === tab.key)}
              onNew={() => tabs.add(chatPlace(agent.id))}
            />
          ) : (
            // Hält den oberen Rand frei. Im App-Fenster liegen dort die Fensterknöpfe.
            <div className="h-(--tabs-height) shrink-0" />
          )}
          <div className={`flex min-h-0 flex-1 md:mr-(--frame-gap) md:mb-(--frame-gap) ${chatSurface}`}>
            <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden lg:min-w-(--chat-min-width)">
              {activeGroup ? (
                <GroupChatView
                  group={activeGroup}
                  draftKey={draftKey}
                  agents={ws.agents}
                  messages={groups.messages}
                  loading={groups.loading}
                  streaming={groups.streaming}
                  limitReached={groups.limitReached}
                  sendError={groups.sendError}
                  panelOpen={groupPanelOpen}
                  onTogglePanel={() => setGroupPanelOpen((open) => !open)}
                  onOpenMenu={() => setMenuOpen(true)}
                  onSend={(text) => void groups.send(text)}
                  onStop={groups.stop}
                />
              ) : (
                <>
                  <header className={mobileHeader}>
                    <button aria-label={t("common.menu.open")} onClick={() => setMenuOpen(true)}>
                      <MenuIcon className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      aria-label={t("common.agent.edit")}
                      onClick={() => showArea("agent")}
                      className="min-w-0 truncate text-sm font-medium"
                    >
                      {agent.name}
                    </button>
                  </header>
                  {!panelOpen && (
                    <button
                      type="button"
                      aria-label={t("common.agent.toggleDetails")}
                      title={t("common.agent.toggleDetails")}
                      onClick={() => update({ panelOpen: true })}
                      className={panelOpenButton}
                    >
                      <PanelIcon />
                    </button>
                  )}
                  <div className="min-h-0 flex-1 overflow-y-auto md:pt-12 md:[mask-image:linear-gradient(to_bottom,transparent_0.5rem,black_3.75rem)]">
                    {toolsOpen ? (
                      <ToolsView agent={agent} />
                    ) : (
                      <ChatView
                        agent={agent}
                        agents={ws.agents}
                        chatId={ws.chatId}
                        messages={ws.messages}
                        loading={ws.loading}
                        activity={ws.activity}
                        streaming={ws.streaming}
                        onRegenerate={() => void ws.regenerate()}
                        onDecide={(id, decision) => void ws.decide(id, decision)}
                      />
                    )}
                  </div>
                  {!toolsOpen && (
                    <Composer
                      key={draftKey}
                      draftKey={draftKey}
                      loading={ws.loading}
                      agentName={agent.name}
                      streaming={ws.streaming}
                      onSend={(text, files) => void ws.send(text, files, fillTab)}
                      onStop={ws.stop}
                      onAttach={(file) => ws.attach(file, fillTab)}
                      model={agent.model}
                      canChangeModel={agent.owned}
                      providers={providers}
                      onModelChange={(choice) => void ws.setModel(choice)}
                    />
                  )}
                </>
              )}
            </main>
            {!activeGroup && panelOpen && (
              <AgentPanel
                agent={agent}
                libraryTick={ws.libraryTick}
                onClose={() => update({ panelOpen: false })}
                onOpenWindow={() => showArea("agent")}
                width={prefs.panelWidth}
                onResize={(panelWidth) => update({ panelWidth })}
              />
            )}
            {activeGroup && groupPanelOpen && (
              <>
                <button
                  type="button"
                  aria-label={t("common.panel.close")}
                  onClick={() => setGroupPanelOpen(false)}
                  className="fixed inset-0 z-20 scrim md:hidden"
                />
                <GroupMembersPanel
                  group={activeGroup}
                  agents={ws.agents}
                  width={prefs.panelWidth}
                  onResize={(panelWidth) => update({ panelWidth })}
                  onClose={() => setGroupPanelOpen(false)}
                  onUpdateMembers={(ids) => groups.updateMembers(activeGroup.id, ids)}
                  className="fixed top-(--tabs-height) right-0 bottom-0 z-30 max-w-[86vw] md:relative md:inset-auto md:z-auto md:max-w-none"
                />
              </>
            )}
          </div>
        </div>
        {area === "agent" && (
          <AgentWindow
            agent={agent}
            providers={providers}
            onClose={closeArea}
            onRename={(name) => ws.updateAgent(agent.id, { name })}
            onFigureChange={(figure) => ws.updateAgent(agent.id, { figure })}
            onUploadAvatar={(file) => ws.setAgentAvatar(agent.id, file)}
            onRemoveAvatar={() => ws.removeAgentAvatar(agent.id)}
            onModelChange={(choice) => ws.setAgentModel(agent.id, choice)}
            onDelete={() => deleteAgent(agent.id)}
            onOpenTools={() => {
              setToolsOpen(true);
              closeArea();
            }}
            onOpenKnowledge={() => showArea("knowledge")}
          />
        )}
        {!tourOpen && area === "knowledge" && <KnowledgeWindow agents={ws.agents} onClose={closeArea} />}
        {!tourOpen && area === "goals" && (
          <GoalsWindow agents={ws.agents} onClose={closeArea} onWaiting={setWaitingGoals} />
        )}
        {!tourOpen && area === "approvals" && (
          <ApprovalsWindow
            agents={ws.agents}
            open={approvals.open}
            decided={approvals.decided}
            runs={approvals.runs}
            loadFailed={approvals.loadFailed}
            onDecide={(item, decision) => void approvals.decide(item, decision)}
            onOpenChat={(agentId, chatId) => {
              showChatArea();
              openPlace(chatPlace(agentId, chatId));
            }}
            onClose={closeArea}
          />
        )}
        {newBotStarted && (
          <NewAgentDialog
            providers={providers}
            hidden={tourOpen || area !== "new"}
            onClose={() => {
              setNewBotStarted(false);
              // Während der Bot angelegt wird, kann schon ein anderer Bereich offen sein.
              setArea((open) => (open === "new" ? null : open));
            }}
            onCreated={async (payload) => {
              await ws.addAgent(payload);
              groups.close();
              setToolsOpen(false);
            }}
          />
        )}
        {newGroupOpen && (
          <NewGroupDialog
            agents={ws.agents}
            onClose={() => setNewGroupOpen(false)}
            onCreate={async (title, agentIds) => {
              await groups.create(title, agentIds);
              setToolsOpen(false);
            }}
          />
        )}
        {settings && (
          <SettingsDialog
            tab={settings}
            onTab={setSettings}
            onClose={() => setSettings(null)}
            agents={ws.agents}
            providers={providers}
            checking={checking}
            onRefreshProviders={() => void refresh(true)}
            onSetModel={ws.setAgentModel}
            onDeleteAllChats={async (id) => {
              await ws.deleteAllChats(id);
              tabs.close((tab) => tab.agentId === id && tab.chatId !== null);
            }}
            onResetMemory={api.resetMemory}
            onStartTour={startTour}
          />
        )}
        {tourOpen && (
          <Tour
            agents={ws.agents}
            onArea={setArea}
            onClose={() => {
              setArea(null);
              setTourOpen(false);
            }}
          />
        )}
      </div>
    </WorkingAgents>
  );
}

/**
 * Welcher Eintrag der Leiste markiert ist. Neuer Bot und das Bot-Fenster gehören zu den Bots, darum
 * bleibt dort „Chats“ markiert.
 */
function currentNavArea(area: Area | null, toolsOpen: boolean): NavArea {
  if (area === "new" || area === "agent") return "chats";
  if (area) return area;
  return toolsOpen ? "apps" : "chats";
}

/** Hinweis auf leerer Seite, solange geladen wird oder der Agent nicht erreichbar ist. */
function Notice({ text, hint }: { text: string; hint?: string }) {
  return (
    <div className="flex h-dvh animate-fade flex-col items-center justify-center gap-1.5 px-6 text-center">
      <p className="text-base font-semibold">{text}</p>
      {hint && <p className="text-sm text-fg-muted">{hint}</p>}
    </div>
  );
}
