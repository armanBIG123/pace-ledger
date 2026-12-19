// The three app layouts: advisor, manager/leader and super admin.
import { Suspense, useEffect, useRef, useState } from 'react';
import { CHAT_ROOMS, pathFor, routeFor } from '../lib/routes.js';
import { GroupSwitch, Shell } from '../components/ui.jsx';
import { Header } from '../components/Header.jsx';
import { ADMIN_TEAM_TABS, MY_WORK_TABS, myWorkTabs, SUPER_MANAGER_TEAM_TABS, TabNav, TEAM_TABS, useAndroidBackButton } from '../components/navigation.jsx';
import { isAdmin, isGalaxyAdmin } from '../lib/roles.js';
import { GlobalSearch, useNewMenu } from '../components/quickActions.jsx';
import { useAppointmentReminders } from '../components/reminders.jsx';
import { usePush } from '../components/notifications.jsx';
import { ChatButton, useChatUnread } from '../components/chatButton.jsx';
import { AnnouncementGate } from '../components/announcements.jsx';
import { AppointmentPanel } from '../components/appointmentPanel.jsx';
import { IntakePanel } from '../components/intakePanel.jsx';
import { DialogHost } from '../components/confirm.jsx';
import { lazyScreen, prefetchScreens, ScreenBoundary, ScreenLoading } from '../components/lazyScreen.jsx';
import { TodayBody } from '../screens/Today.jsx';

// Today is part of the app itself; every other screen loads when it's
// first opened (and in the background a moment after Today shows).
const PipelineBody = lazyScreen(() => import('../screens/Pipeline.jsx'), 'PipelineBody');
const CalendarBody = lazyScreen(() => import('../screens/Calendar.jsx'), 'CalendarBody');
const GrowthBody = lazyScreen(() => import('../screens/Growth.jsx'), 'GrowthBody');
const DocumentsBody = lazyScreen(() => import('../screens/Documents.jsx'), 'DocumentsBody');
const ChatBody = lazyScreen(() => import('../screens/Chat.jsx'), 'ChatBody');
const TeamOverviewBody = lazyScreen(() => import('../screens/team/TeamOverview.jsx'), 'TeamOverviewBody');
const TeamPaceBody = lazyScreen(() => import('../screens/team/TeamPace.jsx'), 'TeamPaceBody');
const TeamProspectingBody = lazyScreen(() => import('../screens/team/TeamProspecting.jsx'), 'TeamProspectingBody');
const TrackProductionBody = lazyScreen(() => import('../screens/team/TrackProduction.jsx'), 'TrackProductionBody');
const OrgChartBody = lazyScreen(() => import('../screens/team/OrgChart.jsx'), 'OrgChartBody');
const ManageUsersView = lazyScreen(() => import('../screens/team/ManageTeam.jsx'), 'ManageUsersView');
const ClientFormsBody = lazyScreen(() => import('../screens/team/ClientForms.jsx'), 'ClientFormsBody');
const ProfilesBody = lazyScreen(() => import('../screens/team/Profiles.jsx'), 'ProfilesBody');
const MyContractingBody = lazyScreen(() => import('../screens/MyContracting.jsx'), 'MyContractingBody');
const TeamContractingBody = lazyScreen(() => import('../screens/team/TeamContracting.jsx'), 'TeamContractingBody');
const QuoterBody = lazyScreen(() => import('../screens/Quoter.jsx'), 'QuoterBody');
const HomeBody = lazyScreen(() => import('../screens/Home.jsx'), 'HomeBody');
const DeskBody = lazyScreen(() => import('../screens/ContractingDesk.jsx'), 'DeskBody');

// The screen area: a loading placeholder while a screen's file arrives, and
// a "didn't load" message (instead of a blank page) if it can't.
function Screens({ id, children }) {
  useEffect(() => { prefetchScreens(); }, []);
  return (
    <ScreenBoundary key={id}>
      <Suspense fallback={<ScreenLoading />}>{children}</Suspense>
    </ScreenBoundary>
  );
}

const MY_WORK_IDS = new Set([...MY_WORK_TABS.map(t => t.id), 'contracting', 'quoter', 'home', 'desk']);

// The old screen names still work everywhere (Today, search, + New, the
// First 30 days checklist): each opens the part of Clients (the 'pipeline'
// tab) or Growth that replaced it. 'clients' takes { open: key } for one
// profile, or { add: true } for a new name.
const ROUTES = {
  clients: { tab: 'pipeline', stage: 'clients' },
  systems: { tab: 'pipeline', stage: 'names' },
  mine: { tab: 'pipeline', stage: 'booked' },
  followup: { tab: 'pipeline', stage: 'followup' },
  bizplan: { tab: 'growth', growth: 'plan' },
  milestones: { tab: 'growth', growth: 'path' },
  pay: { tab: 'growth', growth: 'pay' },
  documents: { tab: 'resources' },
};
const OUTCOME_INTENTS = new Set(['nolog', 'presented', 'reschedule']);

// Shared navigation for every layout: which group and tab is showing, and
// go(tab, intent), which lets one place send you to a specific spot in
// another (e.g. Today's "3 appointments with no outcome logged" opens
// Follow Up on that filter, or search opens a prospect in Prospecting).
// allows(tab): which screens this layout has (the address, links, search
// and menus can't open others). home: where it opens and falls back to.
function useViewNav(allows = () => true, home = 'overview', teamHome = 'teamhome') {
  // The screen in the address (/team/pace…) opens first; anything else, Today.
  // Older email links (…/?chat=urgent) open that chat room.
  const [start] = useState(() => {
    if (typeof window === 'undefined') return null;
    const room = new URLSearchParams(window.location.search).get('chat');
    if (room) return { group: 'mine', tab: 'chat', room: CHAT_ROOMS.includes(room) ? room : null };
    const r = routeFor(window.location.pathname);
    // /team when the Overview isn't theirs (Fides): their first Team tab.
    if (r && r.group === 'team' && r.tab === 'teamhome' && !allows(r.tab) && teamHome && allows(teamHome)) return { ...r, tab: teamHome };
    return r && (r.tab === 'chat' || allows(r.tab)) ? r : null;
  });
  const [group, setGroup] = useState(start && start.group ? start.group : 'mine'); // 'mine' | 'team'
  const [tab, setTab] = useState(start ? start.tab : home);
  const [prefillData, setPrefillData] = useState(null);
  const [navIntent, setNavIntent] = useState(start && start.tab === 'chat' && start.room ? { tab: 'chat', intent: start.room } : null);
  // Where you were when you opened "Log appointment" from another screen,
  // so Cancel can take you back there.
  const [cameFrom, setCameFrom] = useState(null);
  // What's open on Clients (a list, and the profile you came from) and in
  // Growth. client: { key, name } or null.
  const [stage, setStage] = useState(start && start.stage ? start.stage : 'clients');
  const [client, setClient] = useState(null);
  const [growthView, setGrowthView] = useState(start && start.growthView ? start.growthView : 'path');
  const here = { group, tab, stage, client, growthView };
  const onBooked = () => tab === 'pipeline' && stage === 'booked';
  const opensForm = (t, intent) => t === 'mine' && (intent === 'new' || (intent && typeof intent === 'object' && 'prefill' in intent));
  function go(t, intent = null) {
    // Chat opens over whichever side (My work or Team) you're on.
    if (t === 'chat') {
      setCameFrom(null); setNavIntent(intent ? { tab: 'chat', intent } : null); setTab('chat'); window.scrollTo(0, 0); return;
    }
    // Somewhere this layout doesn't have (no activity tools): its home screen.
    const dest = t === 'teampromo' ? 'pace' : ROUTES[t] ? ROUTES[t].tab : t;
    if (!allows(dest)) { setCameFrom(null); setNavIntent(null); setGroup('mine'); setTab(home); window.scrollTo(0, 0); return; }
    setCameFrom(opensForm(t, intent) && !onBooked() ? here : null);
    if (t === 'teampromo') {
      setGroup('team'); setNavIntent({ tab: 'pace', intent: 'promotion' }); setTab('pace'); window.scrollTo(0, 0); return;
    }
    const route = ROUTES[t];
    setClient(null);
    setGroup(route || MY_WORK_IDS.has(t) ? 'mine' : 'team');
    if (t === 'mine' && intent === 'new') setPrefillData({});
    // Today's "Book" button hands over a prospect to prefill the form.
    if (t === 'mine' && intent && typeof intent === 'object' && 'prefill' in intent) { setPrefillData(intent.prefill || {}); intent = null; }
    if (route && route.stage) setStage(t === 'followup' && OUTCOME_INTENTS.has(intent) ? 'outcome' : route.stage);
    if (route && route.growth) setGrowthView(t === 'milestones' && intent === 'licensing' ? 'licensing' : route.growth);
    // Kept under the old name, so the screen behind the stage finds it.
    // (Growth's sections are picked above; nothing there reads an intent.)
    setNavIntent(intent && !(route && route.growth) ? { tab: t, intent } : null);
    setTab(route ? route.tab : t);
    window.scrollTo(0, 0);
  }
  const intentFor = t => (navIntent && navIntent.tab === t ? navIntent.intent : null);
  const clearIntent = () => setNavIntent(null);
  function selectGroup(g) {
    setCameFrom(null);
    setGroup(g);
    setTab(g === 'mine' ? home : teamHome);
  }
  function logAppointment(p) { setCameFrom(!onBooked() ? here : null); setPrefillData(p); setGroup('mine'); setStage('booked'); setTab('pipeline'); }
  function goBack() {
    if (!cameFrom) return;
    setGroup(cameFrom.group); setTab(cameFrom.tab); setStage(cameFrom.stage); setClient(cameFrom.client || null); setGrowthView(cameFrom.growthView); setCameFrom(null); window.scrollTo(0, 0);
  }
  // The Clients tab always opens on everyone.
  function pickTab(t) { setCameFrom(null); if (t === 'pipeline') { setStage('clients'); setClient(null); setNavIntent(null); } setTab(t); }
  // A tapped "How did it go?" phone reminder opens that appointment's log
  // window on Today; the evening and 9 AM ones open "Log them all" there.
  useEffect(() => {
    const open = e => {
      const d = (e && e.detail) || {};
      if (d.list) go('overview', { logAll: true });
      else if (d.appointmentId) go('overview', { log: d.appointmentId });
    };
    window.addEventListener('paceledger:open-log', open);
    return () => window.removeEventListener('paceledger:open-log', open);
  });
  // The account menu's "Presenting hours" opens Calendar with them open.
  useEffect(() => {
    const hours = () => go('calendar', 'hours');
    window.addEventListener('paceledger:edit-presenting-hours', hours);
    return () => window.removeEventListener('paceledger:edit-presenting-hours', hours);
  });
  // A link from an email (…/?chat=urgent) opened that chat above; tidy the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('chat')) return;
    params.delete('chat');
    const rest = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`);
  }, []);
  function pickStage(k) { setCameFrom(null); setNavIntent(null); setStage(k); window.scrollTo(0, 0); }

  // ---- The address follows the screen; Back and Forward move between screens.
  const synced = useRef(false);
  const fromHistory = useRef(false);
  useEffect(() => {
    const p = pathFor({ group, tab, stage, growthView });
    if (!p) return;
    if (window.location.pathname === p) { synced.current = true; fromHistory.current = false; return; }
    if (!synced.current || fromHistory.current) {
      // First load, or Back to an address this layout doesn't have: fix the address in place.
      window.history.replaceState(null, '', `${p}${window.location.search}${window.location.hash}`);
      synced.current = true; fromHistory.current = false;
      return;
    }
    window.history.pushState(null, '', p);
  }, [group, tab, stage, growthView]);
  useEffect(() => {
    const onPop = () => {
      const r = routeFor(window.location.pathname);
      fromHistory.current = true;
      setCameFrom(null); setClient(null);
      if (r && r.tab === 'chat') { setNavIntent(r.room ? { tab: 'chat', intent: r.room } : null); setTab('chat'); return; }
      if (!r || !allows(r.tab)) { setGroup('mine'); setTab(home); return; }
      setGroup(r.group); setTab(r.tab);
      setStage(r.stage || 'clients');
      setGrowthView(r.growthView || 'path');
      setNavIntent(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });
  return { group, tab, setTab: pickTab, stage, setStage: pickStage, client, setClient, growthView, setGrowthView, prefillData, setPrefillData, go, intentFor, clearIntent, selectGroup, logAppointment, cameFrom, goBack };
}

// The My work tabs, the same for everyone.
function MyWorkScreens({ user, nav }) {
  const { tab, go, stage, setStage, client, setClient, growthView, setGrowthView, intentFor, clearIntent, prefillData, setPrefillData, logAppointment, cameFrom, goBack } = nav;
  return (
    <>
      {tab === 'overview' && <TodayBody user={user} onNavigate={go} initialIntent={intentFor('overview')} onIntentConsumed={clearIntent} />}
      {tab === 'pipeline' && (
        <PipelineBody user={user} stage={stage} onStage={setStage} client={client} onClient={setClient} intentFor={intentFor} clearIntent={clearIntent}
          prefillData={prefillData} onPrefillConsumed={() => setPrefillData(null)} cameFrom={cameFrom} onReturn={goBack}
          onLogAppointment={logAppointment} />
      )}
      {tab === 'calendar' && <CalendarBody user={user} onLogAppointment={logAppointment} intent={intentFor('calendar')} onIntentConsumed={clearIntent} />}
      {tab === 'growth' && <GrowthBody user={user} view={growthView} onView={setGrowthView} />}
      {tab === 'contracting' && <MyContractingBody user={user} />}
      {tab === 'quoter' && <QuoterBody user={user} />}
      {tab === 'home' && <HomeBody user={user} go={go} />}
      {tab === 'desk' && <DeskBody user={user} />}
      {tab === 'resources' && <DocumentsBody user={user} />}
      {tab === 'chat' && <ChatBody user={user} initialChannel={intentFor('chat')} onIntentConsumed={clearIntent} />}
    </>
  );
}

// The Team tabs for anyone who leads people (admins add Manage Team).
function TeamScreens({ user, nav }) {
  const { tab, go, intentFor, clearIntent } = nav;
  return (
    <>
      {tab === 'teamhome' && <TeamOverviewBody user={user} onNavigate={go} />}
      {tab === 'teamsystems' && <TeamProspectingBody user={user} />}
      {tab === 'pace' && <TeamPaceBody user={user} initialView={intentFor('pace')} onIntentConsumed={clearIntent} />}
      {tab === 'production' && <TrackProductionBody user={user} />}
      {tab === 'teamct' && <TeamContractingBody user={user} />}
      {tab === 'org' && <OrgChartBody user={user} onOpenPromotion={() => go('teampromo')} initialIntent={intentFor('org')} onIntentConsumed={clearIntent} />}
    </>
  );
}

// What someone's tools give them (Manage Team): the My work tabs, the Team
// tabs (the Team views when Team views is on; Profiles, Client Forms and
// Manage Team for admins), search and + New when Clients is on, and the
// appointment windows and phone reminders with Clients or Calendar.
function toolsLayout(user) {
  const tools = user.tools || {};
  const mine = myWorkTabs(tools, user.role);
  const adminTabs = isGalaxyAdmin(user) ? ADMIN_TEAM_TABS : SUPER_MANAGER_TEAM_TABS;
  const all = isAdmin(user)
    ? adminTabs.filter(t => tools.team !== false || !TEAM_TABS.some(x => x.id === t.id))
    : tools.team !== false ? TEAM_TABS : [];
  // Fides (groups that set their own guidelines): Team (production),
  // Recruiting (Team Pace's Recruits and Licensing) and the Org Chart; no
  // Overview, Team Prospecting or Profiles.
  const team = tools.guides
    ? all.filter(t => !FIDES_HIDDEN_TEAM_TABS.includes(t.id)).map(t => FIDES_TEAM_LABELS[t.id] ? { ...t, ...FIDES_TEAM_LABELS[t.id] } : t)
      .sort((a, b) => (a.id === 'production' ? -1 : b.id === 'production' ? 1 : 0))
    : all.filter(t => t.id !== 'teamct');
  const kinds = ['invite', ...(tools.clients !== false ? ['appointment', 'prospect', 'outcome', 'intake'] : []), ...(tools.today !== false ? ['challenge'] : [])];
  return { tools, mine, team, kinds, appts: tools.clients !== false || tools.calendar !== false };
}
const FIDES_HIDDEN_TEAM_TABS = ['teamhome', 'teamsystems', 'profiles'];
const FIDES_TEAM_LABELS = { production: { label: 'Team', short: 'Team' }, pace: { label: 'Recruiting', short: 'Recruiting' } };
const idsOf = (...lists) => new Set(lists.flat().map(t => t.id).concat('chat'));

// Appointment reminders on the phone (Clients or Calendar on).
function AppointmentReminders({ user }) {
  useAppointmentReminders(user);
  return null;
}
function AppointmentWindows({ user, on }) {
  if (!on) return null;
  return (
    <>
      <AppointmentReminders user={user} />
      <AppointmentPanel user={user} />
      <IntakePanel user={user} />
    </>
  );
}

export function AdvisorView({ user }) {
  const L = toolsLayout(user);
  usePush(user);
  const ids = idsOf(L.mine);
  const nav = useViewNav(t => ids.has(t), L.mine[0].id);
  const { tab, setTab, go } = nav;
  useAndroidBackButton(tab, () => setTab(L.mine[0].id));
  const { openNew, newEl } = useNewMenu(user, go, { kinds: L.kinds });
  const chatCounts = useChatUnread(user);
  return (
    <Shell>
      <DialogHost />
      <Header user={user} search={L.tools.clients !== false ? <GlobalSearch user={user} go={go} withPeople={false} /> : null} onNew={openNew}
        chat={<ChatButton counts={chatCounts} onOpen={() => go('chat')} active={tab === 'chat'} />}
        nav={<TabNav tabs={L.mine} tab={tab} onSelect={setTab} onNew={openNew} />} />
      <main className="tr-main">
        <Screens id={tab}>
          <MyWorkScreens user={user} nav={nav} />
        </Screens>
      </main>
      {newEl}
      <AppointmentWindows user={user} on={L.appts} />
      <AnnouncementGate user={user} />
    </Shell>
  );
}

export function ManagerView({ user }) {
  const L = toolsLayout(user);
  usePush(user);
  const ids = idsOf(L.mine, L.team);
  const nav = useViewNav(t => ids.has(t), L.mine[0].id, (L.team[0] || {}).id);
  const { group, tab, setTab, go, selectGroup } = nav;
  useAndroidBackButton(group === 'mine' ? tab : `team:${tab}`, () => selectGroup('mine'));
  const { openNew, newEl } = useNewMenu(user, go, { kinds: L.kinds });
  const chatCounts = useChatUnread(user);
  return (
    <Shell>
      <DialogHost />
      <Header user={user} search={L.tools.clients !== false ? <GlobalSearch user={user} go={go} withPeople /> : null} onNew={openNew}
        chat={<ChatButton counts={chatCounts} onOpen={() => go('chat')} active={tab === 'chat'} />} nav={<>
        <GroupSwitch group={group} onSelect={selectGroup} teamLabel="Team" />
        <TabNav tabs={group === 'mine' ? L.mine : L.team} tab={tab} onSelect={setTab} onNew={openNew} />
      </>} />
      <main className="tr-main">
        <Screens id={`${group}:${tab}`}>
          <MyWorkScreens user={user} nav={nav} />
          <TeamScreens user={user} nav={nav} />
        </Screens>
      </main>
      {newEl}
      <AppointmentWindows user={user} on={L.appts} />
      <AnnouncementGate user={user} />
    </Shell>
  );
}

export function AdminView({ user }) {
  const L = toolsLayout(user);
  usePush(user);
  const ids = idsOf(L.mine, L.team);
  const nav = useViewNav(t => ids.has(t), L.mine[0].id, (L.team[0] || {}).id);
  const { group, tab, setTab, go, selectGroup } = nav;
  useAndroidBackButton(group === 'mine' ? tab : `team:${tab}`, () => selectGroup('mine'));
  const { openNew, newEl } = useNewMenu(user, go, { kinds: L.kinds });
  const chatCounts = useChatUnread(user);
  return (
    <Shell>
      <DialogHost />
      <Header user={user} search={L.tools.clients !== false ? <GlobalSearch user={user} go={go} withPeople /> : null} onNew={openNew}
        chat={<ChatButton counts={chatCounts} onOpen={() => go('chat')} active={tab === 'chat'} />} nav={<>
        <GroupSwitch group={group} onSelect={selectGroup} teamLabel="Team & admin" />
        <TabNav tabs={group === 'mine' ? L.mine : L.team} tab={tab} onSelect={setTab} onNew={openNew} />
      </>} />
      <main className="tr-main">
        <Screens id={`${group}:${tab}`}>
          <MyWorkScreens user={user} nav={nav} />
          <TeamScreens user={user} nav={nav} />
          {tab === 'profiles' && isGalaxyAdmin(user) && <ProfilesBody user={user} />}
          {tab === 'clientforms' && <ClientFormsBody />}
          {tab === 'users' && <ManageUsersView user={user} currentUserId={user.id} currentUserName={user.displayName} />}
        </Screens>
      </main>
      {newEl}
      <AppointmentWindows user={user} on={L.appts} />
      <AnnouncementGate user={user} />
    </Shell>
  );
}

// Without any activity tools (Manage Team): Contracting, Resources and
// Chat (and the Quoter, if it's on), plus Manage Team for a Super Manager.
// No Today, Clients, Calendar, Growth or Team views, no search, and + New
// only invites a recruit.
export function LimitedView({ user }) {
  const mine = myWorkTabs(user.tools || { today: false, clients: false, calendar: false, growth: false, team: false }, user.role);
  const tabs = isAdmin(user) ? [...mine, ADMIN_TEAM_TABS.find(t => t.id === 'users')] : mine;
  const ids = new Set(tabs.map(t => t.id));
  usePush(user);
  // Home first (the contracting team: the desk).
  const first = tabs[0] ? tabs[0].id : 'home';
  const nav = useViewNav(t => ids.has(t) || t === 'chat', first);
  const { tab, go } = nav;
  useAndroidBackButton(tab, () => go(first));
  const { openNew, newEl } = useNewMenu(user, go, { kinds: ['invite'] });
  const chatCounts = useChatUnread(user);
  return (
    <Shell>
      <DialogHost />
      <Header user={user} onNew={openNew}
        chat={<ChatButton counts={chatCounts} onOpen={() => go('chat')} active={tab === 'chat'} />}
        nav={<TabNav tabs={tabs} tab={tab} onSelect={t => go(t)} onNew={openNew} />} />
      <main className="tr-main">
        <Screens id={tab}>
          {tab === 'home' && <HomeBody user={user} go={go} />}
          {tab === 'contracting' && <MyContractingBody user={user} />}
          {tab === 'growth' && <GrowthBody user={user} view={nav.growthView} onView={nav.setGrowthView} />}
          {tab === 'quoter' && <QuoterBody user={user} />}
          {tab === 'desk' && <DeskBody user={user} />}
          {tab === 'resources' && <DocumentsBody user={user} />}
          {tab === 'chat' && <ChatBody user={user} initialChannel={nav.intentFor('chat')} onIntentConsumed={nav.clearIntent} />}
          {tab === 'users' && <ManageUsersView user={user} currentUserId={user.id} currentUserName={user.displayName} />}
        </Screens>
      </main>
      {newEl}
      <AnnouncementGate user={user} />
    </Shell>
  );
}
