"use client";

import { useCallback, useEffect, useState } from "react";
import type { NavArea } from "@/components/AreaNav";
import { AgentPanel } from "@/components/AgentPanel";
import { AgentWindow } from "@/components/AgentWindow";
import { ApprovalPreview } from "@/components/ApprovalPreview";
import { ApprovalsWindow } from "@/components/ApprovalsWindow";
import { Avatar } from "@/components/Avatar";
import { BottomBar } from "@/components/BottomBar";
import { BottomSheet } from "@/components/BottomSheet";
import { ChatHeader, PhoneBackButton } from "@/components/ChatHeader";
import { ChatHistory } from "@/components/ChatHistory";
import { ChatView } from "@/components/ChatView";
import { ColleagueSidebar, type ColleagueArea } from "@/components/colleagues/ColleagueSidebar";
import { ColleagueWindow } from "@/components/colleagues/ColleagueWindow";
import { Composer } from "@/components/Composer";
import { needsPerson } from "@/components/goals/groups";
import { GoalsWindow } from "@/components/GoalsWindow";
import { GroupChatView } from "@/components/GroupChatView";
import { GroupMembersPanel } from "@/components/GroupMembersPanel";
import { BotIcon, PanelIcon } from "@/components/Icons";
import { KnowledgeWindow } from "@/components/KnowledgeWindow";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NewAgentDialog } from "@/components/NewAgentDialog";
import { NewGroupDialog } from "@/components/NewGroupDialog";
import { SettingsWindow, type SettingsTab } from "@/components/SettingsWindow";
import { Sidebar } from "@/components/Sidebar";
import { SidebarFooter } from "@/components/SidebarFooter";
import { WORK_SIZE, SidePane } from "@/components/SidePane";
import { TabAction, TabBar } from "@/components/TabBar";
import { ToolsView } from "@/components/ToolsView";
import { Tour } from "@/components/tour/Tour";
import { chatSurface, withoutTabs } from "@/components/ui";
import { api, type Message } from "@/lib/api";
import { hasPreview, waitingLine } from "@/lib/approvals";
import { agentTask, listConversations } from "@/lib/conversations";
import { draftKeyOf } from "@/lib/drafts";
import { useT } from "@/lib/i18n";
import { useActivity, WorkingAgents } from "@/lib/useActivity";
import { useApprovals } from "@/lib/useApprovals";
import { useColleagues } from "@/lib/useColleagues";
import { useGroups } from "@/lib/useGroups";
import { usePreferences } from "@/lib/preferences";
import { useBackButton } from "@/lib/useBackButton";
import { HANDHELD, PHONE, useMediaQuery, WIDE_SCREEN } from "@/lib/useMediaQuery";
import { useNotificationTarget } from "@/lib/useNotificationTarget";
import { useProviders } from "@/lib/useProviders";
import { chatPlace, useTabs, type Place } from "@/lib/useTabs";
import { useWorkspace } from "@/lib/useWorkspace";

/** Bereiche, die über dem Chat liegen. Es ist immer höchstens einer offen. */
type Area = "new" | "agent" | "goals" | "knowledge" | "approvals" | "settings";

/**
 * Der Hauptbildschirm. Er hält fest, welcher Bereich offen ist, und gibt Daten und Aktionen an
 * alle Teile weiter. Die Daten selbst liegen in useWorkspace (Chats), useGroups (Gruppenchats) und
 * useTabs (offene Tabs).
 */
export function Workspace({ startWithTour }: { startWithTour: boolean }) {
  const ws = useWorkspace();
  const groups = useGroups(ws.agents);
  // Auf dem Handy beginnt die App mit der Liste, ein Chat öffnet sich darüber. Am Computer sieht man beides.
  const [homeOpen, setHomeOpen] = useState(true);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [area, setArea] = useState<Area | null>(null);
  // Der Workspace einer anderen Person, den man sich gerade ansieht. Der eigene Chat bleibt darunter liegen.
  const colleagues = useColleagues();
  const { visited } = colleagues;
  // Das Ziel, mit dem sich „Ziele“ öffnet, wenn man es in einem fremden Workspace antippt.
  const [openGoal, setOpenGoal] = useState<string>();
  // Ein Eintrag je wartendem Ziel: der Bot, zu dem es gehört.
  const [waitingGoals, setWaitingGoals] = useState<string[]>([]);
  // Ein angefangener Bot bleibt erhalten, wenn man zwischendurch woanders nachsieht.
  const [newBotStarted, setNewBotStarted] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupPanelOpen, setGroupPanelOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("models");
  // Die Freigabe in der Vorschau. Ohne Wahl ist es die erste offene, „geschlossen“ gilt bis zur nächsten.
  const [chosenApproval, setChosenApproval] = useState<string | null>(null);
  const [closedPreview, setClosedPreview] = useState<string | null>(null);
  const wide = useMediaQuery(WIDE_SCREEN);
  const phone = useMediaQuery(PHONE);
  const handheld = useMediaQuery(HANDHELD);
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
        setWaitingGoals(list.filter(needsPerson).map((goal) => goal.agent_id));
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
    showChatArea();
    openPlace(place);
  });

  useEffect(() => {
    if (startWithTour && chatReady) setTourOpen(true);
  }, [startWithTour, chatReady]);

  // Die Zurück-Taste am Handy schließt, was zuletzt aufging.
  useBackButton(!homeOpen, () => setHomeOpen(true));
  useBackButton(toolsOpen, () => setToolsOpen(false));
  useBackButton(groupPanelOpen, () => setGroupPanelOpen(false));
  useBackButton(libraryOpen, () => setLibraryOpen(false));

  useEffect(() => {
    refreshWaitingGoals();
  }, [refreshWaitingGoals]);

  // Ist ein Bot fertig, auch bei einer täglichen Aufgabe, steht in der Liste links seine neue Nachricht.
  useEffect(() => {
    void ws.refreshAgents();
  }, [working, ws.refreshAgents]);

  // Wechselt den Bereich und bringt dabei auf den neuesten Stand, was der alte verändert haben kann.
  const showArea = (next: Area | null, goal?: string) => {
    if (area === "agent" || area === "goals") refreshWaitingGoals();
    // Der Chat dahinter zeigt sonst noch die Karte, über die gerade entschieden wurde.
    if (area === "approvals") {
      if (ws.chatId && approvals.runs[ws.chatId]) ws.reloadChat(ws.chatId);
      approvals.clearFinished();
    }
    setOpenGoal(goal);
    setArea(next);
  };
  const closeArea = () => showArea(null);

  // Zeigt, was in einem Tab offen ist.
  function openPlace({ agentId, chatId, groupId }: Place) {
    if (groupId) return void groups.open(groupId);
    groups.close();
    ws.show(agentId, chatId);
  }

  // Öffnet, was die Zeile links verspricht: zuerst den Chat, in dem der Bot auf eine Freigabe wartet. Sonst geht
  // es in seinem Tab weiter oder mit seinem letzten Chat. Auf dem Handy gibt es keine Tabs, dort zählt der letzte.
  function selectAgent(id: string) {
    const waiting = approvals.open.find((item) => item.agent_id === id)?.chat_id;
    const tab = tabs.tabs.find((entry) => (waiting ? entry.chatId === waiting : entry.agentId === id));
    const last = ws.agents.find((bot) => bot.id === id)?.last_chat?.id;
    if (phone) openPlace(chatPlace(id, waiting ?? last));
    else if (id === ws.agentId && (!waiting || waiting === ws.chatId)) groups.close();
    else if (tab) tabs.activate(tab);
    else openPlace(chatPlace(id, waiting ?? last));
  }

  // Mit dem Bot verschwinden auch seine Tabs, sein Platz in Gruppenchats und was bei ihm wartet.
  async function deleteAgent(id: string) {
    await ws.deleteAgent(id);
    tabs.close((tab) => tab.agentId === id);
    void groups.refresh();
    void approvals.load();
    refreshWaitingGoals();
  }

  // Macht den Chat frei, der unter den Bereichen, den Apps und auf dem Handy unter der Liste liegt.
  const showChatArea = () => {
    closeArea();
    colleagues.visit(null);
    setToolsOpen(false);
    setLibraryOpen(false);
    setHomeOpen(false);
  };

  function openChat(id: string) {
    showChatArea();
    openPlace(chatPlace(ws.agentId, id));
  }

  function deleteChat(id: string) {
    if (!window.confirm(t("common.chat.deleteConfirm"))) return;
    void ws.deleteChat(id).then(() => tabs.close((tab) => tab.chatId === id));
  }

  const showError = (error: unknown) => window.alert((error as Error).message);

  function renameGroup(id: string, title: string) {
    void groups.rename(id, title).catch(showError);
  }

  function deleteGroup(id: string) {
    if (!window.confirm(t("common.group.deleteConfirm"))) return;
    void groups
      .remove(id)
      .then(() => {
        tabs.close((tab) => tab.groupId === id);
        if (!phone) return;
        setGroupPanelOpen(false);
        setHomeOpen(true);
      })
      .catch(showError);
  }

  // Nach der Tour soll der Chat zu sehen sein, egal was vorher offen war.
  const startTour = () => {
    showChatArea();
    setTourOpen(true);
  };

  if (ws.loadError) return <Notice text={t(ws.loadError)} hint={t("common.page.backendHint")} />;
  if (!ws.agent || !chatReady) return <LoadingScreen />;
  const agent = ws.agent;
  // Die Tabs gehören zu den Chats. Ist etwas anderes offen, sind sie solange weg.
  const showTabs = !area && !visited && !toolsOpen && !newGroupOpen && !tourOpen;
  const activeGroup = toolsOpen ? null : groups.group;
  // Jeder Tab behält seine angefangene Nachricht, getrennt je Bot oder Gruppe.
  const draftKey = draftKeyOf(tabs.active, activeGroup?.id ?? agent.id);

  // Welcher Eintrag links markiert ist. In den gemeinsamen Bereichen ist es keiner.
  const inChats = !toolsOpen && (area === null || area === "agent");
  const currentKey = inChats ? (activeGroup?.id ?? agent.id) : null;
  // Worauf die Bots warten. Eine Freigabe geht vor, denn sie hält den Bot gerade an.
  const waitingBots = new Map([
    // Ziele beantwortet man am Computer, auf dem Handy gibt es sie nicht.
    ...(handheld ? [] : waitingGoals).map((id) => [id, t("common.sidebar.asksGoal")] as const),
    ...approvals.open.map((item) => [item.agent_id, waitingLine(item)] as const),
  ]);

  // Ein neuer Chat ist ruhig und leer: nur der Bot und gleich darunter das Eingabefeld.
  const emptyChat = !phone && !activeGroup && !toolsOpen && !ws.loading && ws.messages.length === 0;
  // Was rechts neben dem Chat steht: die Vorschau einer Freigabe, sonst die Bibliothek. Auf dem Handy liegt beides
  // über dem Chat und kommt darum erst, wenn man es antippt.
  const previewable = (wide || phone) && !toolsOpen ? openApprovals(ws.messages) : [];
  const chosen =
    previewable.find((item) => item.id === chosenApproval) ?? (phone ? undefined : previewable[0]);
  const preview = chosen?.id === closedPreview ? undefined : chosen;
  const showLibrary = phone ? libraryOpen : !toolsOpen && !preview && panelOpen && !emptyChat;
  function closePreview() {
    if (phone) return setChosenApproval(null);
    setClosedPreview(preview?.id ?? null);
    // Sonst käme statt der Vorschau die Bibliothek, und der Chat hätte noch immer wenig Platz.
    update({ panelOpen: false });
  }
  const previewContent = preview && (
    <ApprovalPreview
      key={preview.id}
      approval={preview}
      agent={agent}
      disabled={ws.streaming}
      onDecide={(decision) => void ws.decide(preview.id, decision)}
      onClose={closePreview}
    />
  );
  const closeLibrary = () => {
    setLibraryOpen(false);
    if (!phone) update({ panelOpen: false });
  };
  // Am Computer steht der Verlauf neben den Tabs, auf dem Handy im Kopf des Chats.
  const history = (
    <ChatHistory
      chats={ws.chats}
      chatId={ws.chatId}
      onNew={() => openPlace(chatPlace(agent.id))}
      onSelect={openChat}
      onRename={(id, title) => void ws.renameChat(id, title)}
      onDelete={deleteChat}
    />
  );

  const phoneArea = area === "approvals" || area === "settings" ? area : "chats";
  const showBottomBar = phoneArea !== "chats" || (homeOpen && !area && !newGroupOpen && !tourOpen);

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

  // Der Wechsel schließt auch, was gerade offen ist. Sonst läge es über dem anderen Workspace.
  const visit = (id: string | null) => {
    closeArea();
    colleagues.visit(id);
  };
  const openBot = (id: string) => {
    showChatArea();
    selectAgent(id);
  };
  // Eine Freigabe kann ganz neu oder gerade zurückgezogen sein. Darum zählt hier nur die frische Liste der Bots.
  const openColleagueBot = async (id: string) => {
    const bots = await ws.refreshAgents();
    if (bots?.some((bot) => bot.id === id)) openBot(id);
    else void colleagues.refresh();
  };
  const footer = (
    <SidebarFooter
      colleagues={colleagues}
      onVisit={visit}
      onInvite={() => {
        setSettingsTab("team");
        showArea("settings");
      }}
      onOpenSettings={() => showArea("settings")}
      inSettings={area === "settings"}
    />
  );

  return (
    <WorkingAgents value={working}>
      <div className="flex h-dvh" style={showTabs ? undefined : withoutTabs}>
        {/* Eigener Hintergrund, sonst schiene auf dem Handy der Chat durch die Liste. */}
        <div
          className={`${homeOpen ? "fixed inset-0 z-20 flex" : "hidden"} bg-chrome md:static md:flex md:shrink-0`}
        >
          {visited ? (
            <ColleagueSidebar
              workspace={visited}
              current={currentColleagueArea(area)}
              onOpen={(next) => showArea(next === "overview" ? null : next)}
              onOpenChat={(id) => void openColleagueBot(id)}
              onBack={() => visit(null)}
              footer={footer}
            />
          ) : (
            <Sidebar
              current={currentNavArea(area, toolsOpen)}
              waitingGoals={waitingGoals.length}
              pendingApprovals={approvals.open.length}
              onOpen={openNavArea}
              footer={footer}
              items={listConversations(ws.agents, groups.groups, waitingBots)}
              agents={ws.agents}
              // Auf dem Handy ist die Liste ein eigener Bildschirm, dort ist gerade nichts offen.
              currentKey={phone ? null : currentKey}
              revealKey={currentKey}
              agentName={agent.name}
              chats={ws.chats}
              onSelectAgent={openBot}
              onSelectChat={openChat}
              onSelectGroup={(id) => {
                showChatArea();
                void groups.open(id);
              }}
              onNewGroup={() => setNewGroupOpen(true)}
              onRenameGroup={renameGroup}
              onDeleteGroup={deleteGroup}
              onNewAgent={() => {
                setNewBotStarted(true);
                showArea("new");
              }}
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
                  .catch(showError);
              }}
            />
          )}
        </div>
        {/* Verdeckt ihn auf dem Handy die Liste, soll der Chat auch für Vorleseprogramme weg sein. */}
        <div
          className={`flex min-w-0 flex-1 flex-col max-md:bg-pane max-md:pt-(--top-gap) ${
            homeOpen ? "max-md:invisible" : ""
          }`}
        >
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
            >
              {activeGroup ? (
                <TabAction
                  icon={<BotIcon className="h-5 w-5" />}
                  text={t("common.tabs.bots")}
                  label={t("chat.group.toggleBots")}
                  expanded={groupPanelOpen}
                  onClick={() => setGroupPanelOpen((open) => !open)}
                />
              ) : (
                <>
                  <TabAction
                    icon={<BotIcon className="h-5 w-5" />}
                    text={t("common.tabs.bot")}
                    label={t("common.agent.editAria", { name: agent.name })}
                    onClick={() => showArea("agent")}
                  />
                  {history}
                  {!showLibrary && !preview && !emptyChat && (
                    <TabAction
                      icon={<PanelIcon className="h-5 w-5" />}
                      text={t("common.tabs.library")}
                      label={t("common.agent.toggleDetails")}
                      onClick={() => update({ panelOpen: true })}
                    />
                  )}
                </>
              )}
            </TabBar>
          ) : (
            // Hält den oberen Rand frei. Im App-Fenster liegen dort die Fensterknöpfe.
            <div className="h-(--tabs-height) shrink-0 max-md:hidden" />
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
                  onBack={() => setHomeOpen(true)}
                  onSend={(text) => void groups.send(text)}
                  onStop={groups.stop}
                />
              ) : (
                <>
                  {toolsOpen ? (
                    <div className="px-1 py-2 md:hidden">
                      <PhoneBackButton onClick={() => setToolsOpen(false)} />
                    </div>
                  ) : (
                    <ChatHeader
                      figure={<Avatar agent={agent} size={44} />}
                      title={agent.name}
                      text={agentTask(agent)}
                      openLabel={t("common.agent.editAria", { name: agent.name })}
                      onOpen={() => showArea("agent")}
                      onBack={() => setHomeOpen(true)}
                    >
                      {history}
                    </ChatHeader>
                  )}
                  <div className={`min-h-0 overflow-y-auto ${emptyChat ? "mt-auto" : "flex-1"}`}>
                    {toolsOpen ? (
                      <ToolsView agent={agent} agents={ws.agents} onSelectAgent={selectAgent} />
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
                        preview={{
                          ids: previewable.map((item) => item.id),
                          openId: preview?.id ?? null,
                          onOpen: (id) => {
                            setChosenApproval(id);
                            setClosedPreview(null);
                          },
                        }}
                      />
                    )}
                  </div>
                  {!toolsOpen && (
                    <div className={emptyChat ? "mx-auto mb-auto w-full max-w-[45rem]" : ""}>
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
                    </div>
                  )}
                </>
              )}
            </main>
            {!activeGroup && preview && !phone && (
              <SidePane
                label={t("chat.approval.preview", { action: preview.action })}
                size={WORK_SIZE}
                width={prefs.sideWidth}
                onResize={(sideWidth) => update({ sideWidth })}
              >
                {previewContent}
              </SidePane>
            )}
            {!activeGroup && showLibrary && (
              <AgentPanel
                agent={agent}
                libraryTick={ws.libraryTick}
                onClose={closeLibrary}
                width={prefs.sideWidth}
                onResize={(sideWidth) => update({ sideWidth })}
              />
            )}
            {activeGroup && groupPanelOpen && (
              <GroupMembersPanel
                group={activeGroup}
                agents={ws.agents}
                waitingIds={new Set(waitingBots.keys())}
                width={prefs.groupWidth}
                onResize={(groupWidth) => update({ groupWidth })}
                onClose={() => setGroupPanelOpen(false)}
                onUpdateMembers={(ids) => groups.updateMembers(activeGroup.id, ids)}
                onRename={(title) => renameGroup(activeGroup.id, title)}
                onDelete={() => deleteGroup(activeGroup.id)}
              />
            )}
          </div>
        </div>
        {!activeGroup && preview && phone && (
          <BottomSheet
            label={t("chat.approval.preview", { action: preview.action })}
            onClose={closePreview}
          >
            {previewContent}
          </BottomSheet>
        )}
        {showBottomBar && (
          <BottomBar
            current={phoneArea}
            pendingApprovals={approvals.open.length}
            onOpen={(next) => {
              if (next === "approvals") void approvals.load();
              showArea(next === "chats" ? null : next);
            }}
          />
        )}
        {area === "agent" && (
          <AgentWindow
            agent={agent}
            providers={providers}
            onClose={closeArea}
            onSave={(patch) => ws.updateAgent(agent.id, patch)}
            onUploadAvatar={(file) => ws.setAgentAvatar(agent.id, file)}
            onRemoveAvatar={() => ws.removeAgentAvatar(agent.id)}
            onModelChange={(choice) => ws.setAgentModel(agent.id, choice)}
            onDelete={async () => {
              await deleteAgent(agent.id);
              setHomeOpen(true);
            }}
            onOpenLibrary={() => setLibraryOpen(true)}
            onOpenTools={() => {
              setHomeOpen(false);
              setToolsOpen(true);
              closeArea();
            }}
            onOpenKnowledge={() => showArea("knowledge")}
          />
        )}
        {visited && !area && (
          <ColleagueWindow
            workspace={visited}
            onOpenChat={(id) => void openColleagueBot(id)}
            onOpenGoal={(slug) => showArea("goals", slug)}
            onClose={() => visit(null)}
          />
        )}
        {!tourOpen && area === "knowledge" && <KnowledgeWindow agents={ws.agents} onClose={closeArea} />}
        {!tourOpen && area === "goals" && (
          <GoalsWindow agents={ws.agents} openSlug={openGoal} onClose={closeArea} onWaiting={setWaitingGoals} />
        )}
        {!tourOpen && area === "approvals" && (
          <ApprovalsWindow
            agents={ws.agents}
            open={approvals.open}
            decided={approvals.decided}
            runs={approvals.runs}
            loadFailed={approvals.loadFailed}
            sideWidth={prefs.sideWidth}
            onResizePreview={(sideWidth) => update({ sideWidth })}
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
              setHomeOpen(false);
            }}
          />
        )}
        {newGroupOpen && (
          <NewGroupDialog
            agents={ws.agents}
            onClose={() => setNewGroupOpen(false)}
            onCreate={async (title, agentIds) => {
              await groups.create(title, agentIds);
              showChatArea();
            }}
          />
        )}
        {area === "settings" && (
          <SettingsWindow
            tab={settingsTab}
            onTab={setSettingsTab}
            onClose={closeArea}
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

/** Was links markiert ist, solange man einen fremden Workspace ansieht. */
function currentColleagueArea(area: Area | null): ColleagueArea | null {
  if (area === null) return "overview";
  return area === "goals" || area === "knowledge" ? area : null;
}

/**
 * Welcher Eintrag der Leiste markiert ist. Neuer Bot und das Bot-Fenster gehören zu den Bots, darum
 * bleibt dort „Chats“ markiert. Die Einstellungen stehen nicht unter den Bereichen.
 */
function currentNavArea(area: Area | null, toolsOpen: boolean): NavArea | null {
  if (area === "settings") return null;
  if (area === "new" || area === "agent") return "chats";
  if (area) return area;
  return toolsOpen ? "apps" : "chats";
}

/** Die offenen Freigaben eines Chats, die eine Vorschau haben. */
const openApprovals = (messages: Message[]) =>
  messages.flatMap((message) => message.approvals ?? []).filter(hasPreview);

/** Hinweis auf leerer Seite, solange geladen wird oder der Agent nicht erreichbar ist. */
function Notice({ text, hint }: { text: string; hint?: string }) {
  return (
    <div className="flex h-dvh animate-fade flex-col items-center justify-center gap-1.5 px-6 text-center">
      <p className="text-base font-semibold">{text}</p>
      {hint && <p className="text-sm text-fg-muted">{hint}</p>}
    </div>
  );
}
