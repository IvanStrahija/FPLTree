import { Dashboard } from "./ui/components/Dashboard";
import { StoryScreen } from "./ui/components/StoryScreen";
import type { AppView } from "./ui/components/ViewToggle";
import { Landing } from "./ui/components/Landing";
import { ErrorScreen, LoadingScreen } from "./ui/components/States";
import { useTeamParam, parseTeamId } from "./ui/hooks/useTeamParam";
import { useTreeLoad } from "./ui/hooks/useTreeLoad";
import { treeSource } from "./ui/source";

function TeamView({ teamId, view, onHome, onView }: { teamId: number; view: AppView; onHome: () => void; onView: (v: AppView) => void }) {
  const { state, retry } = useTreeLoad(treeSource, teamId);
  if (state.status === "loading") return <LoadingScreen teamId={teamId} phase={state.phase} onHome={onHome} />;
  if (state.status === "error") return <ErrorScreen code={state.code} teamId={teamId} onRetry={retry} onHome={onHome} />;
  if (view === "analyst") return <Dashboard data={state.data} onHome={onHome} onView={onView} />;
  return <StoryScreen data={state.data} onHome={onHome} onView={onView} />;
}

export default function App() {
  const { team, view, go, setView } = useTeamParam();
  const id = parseTeamId(team);
  if (team !== "" && id === null) {
    return <Landing initial={team} notice="That doesn't look like a team ID. Use digits only, like 1234567." onSubmit={go} />;
  }
  if (id === null) return <Landing onSubmit={go} />;
  return <TeamView key={id} teamId={id} view={view} onHome={() => go(null)} onView={setView} />;
}
