// @vitest-environment jsdom

import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nProvider } from "@multica/core/i18n/react";
import type { Agent, MemberWithUser, Squad, SquadMember } from "@multica/core/types";
import enCommon from "../../locales/en/common.json";
import enAgents from "../../locales/en/agents.json";
import enSquads from "../../locales/en/squads.json";

const TEST_RESOURCES = { en: { common: enCommon, agents: enAgents, squads: enSquads } };

const CREATOR = "user-creator";
const OTHER_USER = "user-other";

const mocks = vi.hoisted(() => ({
  // Literal, not CREATOR: vi.hoisted runs before module constants initialise.
  viewerId: "user-creator",
  viewerRole: "member",
  agents: [] as Agent[],
  wsMembers: [] as MemberWithUser[],
  members: [] as SquadMember[],
  squad: null as unknown,
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: (opts: { queryKey?: unknown[] }) => {
    const key = opts.queryKey ?? [];
    if (key.includes("agents")) return { data: mocks.agents };
    if (key.includes("ws-members")) return { data: mocks.wsMembers };
    if (key.includes("status")) return { data: { members: [] } };
    if (key.includes("members")) return { data: mocks.members, refetch: vi.fn() };
    return { data: mocks.squad, refetch: vi.fn() };
  },
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock("@multica/core/workspace/queries", () => ({
  agentListOptions: () => ({ queryKey: ["agents"] }),
  memberListOptions: () => ({ queryKey: ["ws-members"] }),
  squadMemberStatusOptions: () => ({ queryKey: ["squads", "status"] }),
  workspaceKeys: { squads: (id: string) => ["squads", id] },
}));

vi.mock("@multica/core/api", () => ({
  api: { getSquadMemberEnv: vi.fn(), updateSquadMemberEnv: vi.fn() },
}));

vi.mock("@multica/core/auth", () => ({
  useAuthStore: (selector: (s: { user: { id: string } | null }) => unknown) =>
    selector({ user: { id: mocks.viewerId } }),
}));

vi.mock("@multica/core/hooks", () => ({
  useWorkspaceId: () => "ws-1",
}));

vi.mock("@multica/core/paths", () => ({
  useCurrentWorkspace: () => ({ id: "ws-1", slug: "test-ws" }),
  useWorkspacePaths: () => ({
    squads: () => "/test-ws/squads",
    newAgent: () => "/test-ws/agents/new",
    agentDetail: (id: string) => `/test-ws/agents/${id}`,
    issueDetail: (id: string) => `/test-ws/issues/${id}`,
  }),
}));

vi.mock("@multica/core/workspace/avatar-url", () => ({
  resolvePublicFileUrl: (url: string | null) => url,
}));

vi.mock("@multica/core/utils", () => ({
  isImeComposing: () => false,
}));

vi.mock("@multica/core/shortcuts", () => ({
  getShortcut: () => "",
  shortcutMatchesEvent: () => false,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("../../navigation", () => ({
  useNavigation: () => ({ pathname: "/test-ws/squads/squad-1", push: vi.fn() }),
  AppLink: ({ href, children, ...rest }: { href: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

vi.mock("../../layout/breadcrumb-header", () => ({
  BreadcrumbHeader: ({ leaf, actions }: { leaf: ReactNode; actions?: ReactNode }) => (
    <header>{leaf}{actions}</header>
  ),
}));

vi.mock("../../layout/page-header", () => ({
  PageHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("../../common/actor-avatar", () => ({
  ActorAvatar: () => <span />,
}));

vi.mock("../../common/avatar-upload-control", () => ({
  AvatarUploadControl: () => null,
}));

vi.mock("../../editor/content-editor", () => ({
  ContentEditor: () => null,
}));

vi.mock("../../issues/components/pickers/property-picker", () => ({
  PickerItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PickerSection: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PickerEmpty: () => null,
}));

import { SquadDetailPage } from "./squad-detail-page";

function agent(id: string, name: string, ownerId: string | null): Agent {
  return {
    id,
    workspace_id: "ws-1",
    runtime_id: "runtime-1",
    name,
    description: "",
    instructions: "",
    avatar_url: null,
    runtime_mode: "local",
    runtime_config: {},
    custom_args: [],
    visibility: "workspace",
    permission_mode: "public_to",
    invocation_targets: [{ target_type: "workspace", target_id: null }],
    status: "idle",
    max_concurrent_tasks: 1,
    model: "",
    owner_id: ownerId,
    skills: [],
    created_at: "2026-08-08T00:00:00Z",
    updated_at: "2026-08-08T00:00:00Z",
    archived_at: null,
    archived_by: null,
  };
}

function memberRow(id: string, memberType: "agent" | "member", memberId: string): SquadMember {
  return {
    id,
    squad_id: "squad-1",
    member_type: memberType,
    member_id: memberId,
    role: "",
    created_at: "2026-08-08T00:00:00Z",
    has_custom_env: false,
    custom_env_key_count: 0,
  };
}

function workspaceMember(userId: string, name: string, role: string): MemberWithUser {
  return {
    id: `membership-${userId}`,
    workspace_id: "ws-1",
    user_id: userId,
    role: role as MemberWithUser["role"],
    created_at: "2026-08-08T00:00:00Z",
    name,
    email: `${userId}@multica.test`,
    avatar_url: null,
  };
}

const squad: Squad = {
  id: "squad-1",
  workspace_id: "ws-1",
  name: "Delivery Squad",
  description: "",
  instructions: "",
  avatar_url: null,
  leader_id: "agent-leader",
  creator_id: CREATOR,
  created_at: "2026-08-08T00:00:00Z",
  updated_at: "2026-08-08T00:00:00Z",
  archived_at: null,
  archived_by: null,
  member_count: 3,
  member_preview: [],
};

// The squad creator owns the leader and one worker; a second agent in the
// workspace belongs to someone else.
function seedRoster() {
  mocks.squad = squad;
  mocks.agents = [
    agent("agent-leader", "Squad Leader", CREATOR),
    agent("agent-owned", "Owned Worker", CREATOR),
    agent("agent-foreign", "Foreign Worker", OTHER_USER),
  ];
  mocks.members = [
    { ...memberRow("row-leader", "agent", "agent-leader"), role: "leader" },
    memberRow("row-owned", "agent", "agent-owned"),
    memberRow("row-foreign", "agent", "agent-foreign"),
    memberRow("row-human", "member", OTHER_USER),
  ];
  // The viewer's own membership row carries the role under test.
  mocks.wsMembers = [
    workspaceMember(CREATOR, "Creator", CREATOR === mocks.viewerId ? mocks.viewerRole : "member"),
    workspaceMember(OTHER_USER, "Other", OTHER_USER === mocks.viewerId ? mocks.viewerRole : "member"),
  ];
}

function envActionLabels(): string[] {
  return screen
    .queryAllByRole("button", { name: "Environment variables" })
    .map((button) => button.closest(".group")?.textContent ?? "");
}

function renderPage() {
  return render(
    <I18nProvider locale="en" resources={TEST_RESOURCES}>
      <SquadDetailPage />
    </I18nProvider>,
  );
}

describe("SquadDetailPage member env action", () => {
  beforeEach(() => {
    mocks.viewerId = CREATOR;
    mocks.viewerRole = "member";
  });

  it("offers the action only for agents the squad creator owns", () => {
    seedRoster();
    renderPage();

    expect(screen.getByText("Owned Worker")).toBeInTheDocument();
    const rows = envActionLabels();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.includes("Squad Leader") || row.includes("Owned Worker"))).toBe(true);
    expect(rows.some((row) => row.includes("Foreign Worker"))).toBe(false);
    expect(rows.some((row) => row.includes("Other"))).toBe(false);
  });

  it("hides the action from a viewer who cannot manage the squad", () => {
    mocks.viewerId = OTHER_USER;
    seedRoster();
    renderPage();

    expect(screen.getAllByText("Foreign Worker").length).toBeGreaterThan(0);
    expect(envActionLabels()).toHaveLength(0);
  });

  it("offers the action to a workspace admin for every agent member", () => {
    mocks.viewerId = OTHER_USER;
    mocks.viewerRole = "admin";
    seedRoster();
    renderPage();

    expect(envActionLabels()).toHaveLength(3);
  });

  it("opens the editor for the member whose action was clicked", async () => {
    const user = userEvent.setup();
    seedRoster();
    renderPage();

    const ownedWorkerAction = screen
      .getAllByRole("button", { name: "Environment variables" })
      .find((button) => button.closest(".group")?.textContent?.includes("Owned Worker"));
    expect(ownedWorkerAction).toBeDefined();
    await user.click(ownedWorkerAction!);

    expect(
      await screen.findByText("Injected into Owned Worker when it runs as a member of this squad."),
    ).toBeInTheDocument();
    expect(screen.getByText("No environment variables configured.")).toBeInTheDocument();
  });
});
