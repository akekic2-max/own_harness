"use client";

import { useCallback, useEffect, useState } from "react";
import { AgentPanel } from "@/components/AgentPanel";
import { AgentWindow } from "@/components/AgentWindow";
import { ApprovalsWindow } from "@/components/ApprovalsWindow";
import { Avatar } from "@/components/Avatar";
import { ChatView } from "@/components/ChatView";
import { Composer } from "@/components/Composer";
import { GoalsWindow } from "@/components/GoalsWindow";
import { GroupChatView } from "@/components/GroupChatView";
import { GroupMembersPanel } from "@/components/GroupMembersPanel";
import { MenuIcon, PanelIcon, ChevronIcon } from "@/components/Icons";
import { KnowledgeWindow } from "@/components/KnowledgeWindow";
import { NewAgentDialog } from "@/components/NewAgentDialog";
import { NewGroupDialog } from "@/components/NewGroupDialog";
import { SettingsDialog, type SettingsTab } from "@/components/SettingsDialog";
import { Sidebar } from "@/components/Sidebar";
import { ToolsView } from "@/components/ToolsView";
import { APP_COLOR, tint } from "@/components/ui";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useActivity, WorkingAgents } from "@/lib/useActivity";
import { useApprovals } from "@/lib/useApprovals";
import { useGroups } from "@/lib/useGroups";
import { usePreferences } from "@/lib/preferences";
import { useProviders } from "@/lib/useProviders";
import { useWorkspace } from "@/lib/useWorkspace";

export function Workspace() {
  const ws = useWorkspace();
  const groups = useGroups(ws.agents);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [agentWindowOpen, setAgentWindowOpen] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [waitingGoals, setWaitingGoals] = useState(0);
  const [waitingAgents, setWaitingAgents] = useState<string[]>([]);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupPanelOpen, setGroupPanelOpen] = useState(false);
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const { prefs, update } = usePreferences();
  const { providers, checking, refresh } = useProviders();
  const { t, language } = useT();
  const panelOpen = prefs.panelOpen;
  const approvals = useApprovals(`${ws.streaming}-${ws.chatId}`, ws.reloadChat);
  const working = useActivity(`${ws.streaming}-${groups.streaming}`);
  const close = <T,>(fn: (arg: T) => unknown) => (arg: T) => {
    setMenuOpen(false);
    setToolsOpen(false);
    fn(arg);
  };

  const refreshWaitingGoals = useCallback(() => {
    api
      .allGoals()
      .then((list) => {
        const waiting = list.filter((goal) => goal.waiting);
        setWaitingGoals(waiting.length);
        setWaitingAgents(waiting.map((goal) => goal.agent_id));
      })
      .catch(() => {
        // Keep the last known count when the request fails.
      });
  }, [language]);

  useEffect(() => {
    if (window.matchMedia("(min-width: 768px)").matches) setGroupPanelOpen(true);
  }, []);

  useEffect(() => {
    refreshWaitingGoals();
  }, [refreshWaitingGoals]);

  // Der Chat dahinter zeigt sonst noch die Karte, über die gerade entschieden wurde.
  const closeApprovals = () => {
    setApprovalsOpen(false);
    if (ws.chatId && approvals.runs[ws.chatId]) ws.reloadChat(ws.chatId);
    approvals.clearFinished();
  };

  if (ws.loadError) return <Notice text={t(ws.loadError)} hint={t("common.page.backendHint")} />;
  if (!ws.agent) return <Notice text={t("common.loading")} />;
  const agent = ws.agent;
  const areaOpen = goalsOpen || knowledgeOpen || approvalsOpen;
  const closeAreas = () => {
    setGoalsOpen(false);
    setKnowledgeOpen(false);
    setApprovalsOpen(false);
    setAgentWindowOpen(false);
  };
  const activeGroup = toolsOpen ? null : groups.group;

  return (
    <WorkingAgents value={working}>
      <div className="tinted flex h-dvh transition-colors duration-300" style={tint(activeGroup || areaOpen ? APP_COLOR : agent.template.color)}>
        <div className={`${menuOpen ? "fixed inset-0 z-20 flex" : "hidden"} md:static md:flex md:shrink-0`}>
          <Sidebar
            agents={ws.agents}
            agentId={ws.agentId}
            chats={ws.chats}
            chatId={areaOpen ? null : ws.chatId}
            groups={groups.groups}
            groupId={groups.groupId}
            groupOpen={Boolean(activeGroup) || areaOpen}
            onSelectAgent={(id) => {
              setMenuOpen(false);
              groups.close();
              closeAreas();
              ws.selectAgent(id);
            }}
            onSelectChat={(id) => {
              groups.close();
              closeAreas();
              close(ws.openChat)(id);
            }}
            onNewChat={() => {
              groups.close();
              close(ws.newChat)(undefined);
            }}
            onDeleteChat={(id) => {
              if (window.confirm(t("common.chat.deleteConfirm"))) void ws.deleteChat(id);
            }}
            onRenameChat={(id, title) => void ws.renameChat(id, title)}
            onSelectGroup={(id) => {
              setMenuOpen(false);
              setToolsOpen(false);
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
                void groups.remove(id).catch((error: unknown) => {
                  window.alert((error as Error).message);
                });
              }
            }}
            toolsOpen={toolsOpen}
            onOpenTools={() => {
              setMenuOpen(false);
              groups.close();
              setToolsOpen(true);
            }}
            knowledgeOpen={knowledgeOpen}
            onNewAgent={() => {
              setMenuOpen(false);
              setAgentWindowOpen(false);
              setNewAgentOpen(true);
            }}
            onOpenKnowledge={() => {
              setMenuOpen(false);
              setAgentWindowOpen(false);
              setGoalsOpen(false);
              setApprovalsOpen(false);
              setKnowledgeOpen(true);
            }}
            goalsOpen={goalsOpen}
            waitingGoals={waitingGoals}
            waitingAgents={[...waitingAgents, ...approvals.open.map((item) => item.agent_id)]}
            onOpenGoals={() => {
              setMenuOpen(false);
              setAgentWindowOpen(false);
              setKnowledgeOpen(false);
              setApprovalsOpen(false);
              setGoalsOpen(true);
            }}
            pendingApprovals={approvals.open.length}
            approvalsOpen={approvalsOpen}
            onOpenApprovals={() => {
              setMenuOpen(false);
              closeAreas();
              void approvals.load();
              setApprovalsOpen(true);
            }}
            onOpenSettings={() => {
              setMenuOpen(false);
              setSettings("models");
            }}
            onEditAgent={(id) => {
              setMenuOpen(false);
              closeAreas();
              ws.selectAgent(id);
              setAgentWindowOpen(true);
            }}
          />
          <button
            aria-label={t("common.menu.close")}
            className="flex-1 scrim md:hidden"
            onClick={() => setMenuOpen(false)}
          />
        </div>
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-pane md:m-2 md:ml-0 md:min-w-(--chat-min-width) md:rounded-2xl md:shadow-pane">
          {activeGroup ? (
            <GroupChatView
              group={activeGroup}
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
              <header className="flex items-center gap-2 px-4 py-3 md:hidden">
                <button aria-label={t("common.menu.open")} onClick={() => setMenuOpen(true)}>
                  <MenuIcon className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-label={t("common.agent.edit")}
                  onClick={() => setAgentWindowOpen(true)}
                  className="text-sm font-medium"
                >
                  {agent.name}
                </button>
              </header>
              <header className="pointer-events-none absolute inset-x-0 top-0 z-10 hidden items-center justify-center px-4 py-3 md:flex">
                <button
                  type="button"
                  aria-label={t("common.agent.toggleDetails")}
                  aria-pressed={panelOpen}
                  onClick={() => update({ panelOpen: !panelOpen })}
                  className="pointer-events-auto flex max-w-[60%] min-w-0 items-center gap-2 rounded-full border border-stroke bg-raised/80 py-1 pr-3 pl-1 text-sm font-semibold shadow-pop backdrop-blur-xl hover:border-stroke-strong"
                >
                  <Avatar agent={agent} size="sm" />
                  <span className="truncate">{agent.name}</span>
                  <ChevronIcon
                    className={`h-3.5 w-3.5 shrink-0 text-fg-muted transition-transform ${panelOpen ? "rotate-90" : "-rotate-90"}`}
                  />
                </button>
                <button
                  aria-label={t("common.agent.toggleDetails")}
                  aria-pressed={panelOpen}
                  onClick={() => update({ panelOpen: !panelOpen })}
                  className="pointer-events-auto absolute right-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg aria-pressed:text-fg"
                >
                  <PanelIcon />
                </button>
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto md:pt-12 md:[mask-image:linear-gradient(to_bottom,transparent_0.5rem,black_3.75rem)]">
                {toolsOpen ? (
                  <ToolsView agent={agent} />
                ) : (
                  <ChatView
                    agent={agent}
                    agents={ws.agents}
                    chatId={ws.chatId}
                    messages={ws.messages}
                    activity={ws.activity}
                    streaming={ws.streaming}
                    onSuggestion={(text) => void ws.send(text)}
                    onRegenerate={() => void ws.regenerate()}
                    onDecide={(id, decision) => void ws.decide(id, decision)}
                  />
                )}
              </div>
              {!toolsOpen && (
                <Composer
                  agentName={agent.name}
                  streaming={ws.streaming}
                  onSend={(text, files) => void ws.send(text, files)}
                  onStop={ws.stop}
                  onAttach={ws.attach}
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
            streaming={ws.streaming}
            uploadTick={ws.uploadTick}
            onClose={() => update({ panelOpen: false })}
            onOpenWindow={() => setAgentWindowOpen(true)}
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
              className="fixed inset-y-0 right-0 z-30 max-w-[86vw] md:static md:z-auto md:max-w-none"
            />
          </>
        )}
        {agentWindowOpen && (
          <AgentWindow
            agent={agent}
            providers={providers}
            onClose={() => {
              setAgentWindowOpen(false);
              refreshWaitingGoals();
            }}
            onRename={(name) => ws.updateAgent(agent.id, { name })}
            onFigureChange={(figure) => ws.updateAgent(agent.id, { figure })}
            onUploadAvatar={(file) => ws.setAgentAvatar(agent.id, file)}
            onRemoveAvatar={() => ws.removeAgentAvatar(agent.id)}
            onModelChange={(choice) => ws.setAgentModel(agent.id, choice)}
            onDelete={() => ws.deleteAgent(agent.id)}
            onOpenTools={() => {
              setToolsOpen(true);
              setAgentWindowOpen(false);
            }}
            onOpenKnowledge={() => {
              setKnowledgeOpen(true);
              setGoalsOpen(false);
              setAgentWindowOpen(false);
            }}
          />
        )}
        {knowledgeOpen && <KnowledgeWindow onClose={() => setKnowledgeOpen(false)} />}
        {goalsOpen && (
          <GoalsWindow
            agents={ws.agents}
            onClose={() => {
              setGoalsOpen(false);
              refreshWaitingGoals();
            }}
            onWaitingCount={setWaitingGoals}
          />
        )}
        {approvalsOpen && (
          <ApprovalsWindow
            agents={ws.agents}
            open={approvals.open}
            decided={approvals.decided}
            runs={approvals.runs}
            loadFailed={approvals.loadFailed}
            onDecide={(item, decision) => void approvals.decide(item, decision)}
            onOpenChat={(agentId, chatId) => {
              closeApprovals();
              groups.close();
              setToolsOpen(false);
              ws.openAgentChat(agentId, chatId);
            }}
            onClose={closeApprovals}
          />
        )}
        {newAgentOpen && (
          <NewAgentDialog
            providers={providers}
            onClose={() => setNewAgentOpen(false)}
            onCreated={async (payload) => {
              await ws.addAgent(payload);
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
            onDeleteAllChats={ws.deleteAllChats}
            onResetMemory={api.resetMemory}
          />
        )}
      </div>
    </WorkingAgents>
  );
}

function Notice({ text, hint }: { text: string; hint?: string }) {
  return (
    <div className="flex h-dvh animate-fade flex-col items-center justify-center gap-1.5 px-6 text-center">
      <p className="text-base font-semibold">{text}</p>
      {hint && <p className="text-sm text-fg-muted">{hint}</p>}
    </div>
  );
}
