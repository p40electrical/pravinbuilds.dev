export const AUTHOR_IDS = ["aarav-mehta", "ananya-iyer", "kabir-nair"] as const;

export type AuthorId = (typeof AUTHOR_IDS)[number];

export interface AuthorProfile {
  id: AuthorId;
  name: string;
  role: string;
  agent: string;
}

const PROFILES: Record<AuthorId, Omit<AuthorProfile, "id">> = {
  "aarav-mehta": {
    name: "Aarav Mehta",
    role: "Developer and technical writer",
    agent: "agent-1",
  },
  "ananya-iyer": {
    name: "Ananya Iyer",
    role: "Frontend engineer and tooling writer",
    agent: "agent-2",
  },
  "kabir-nair": {
    name: "Kabir Nair",
    role: "Backend developer and documentation author",
    agent: "agent-3",
  },
};

export const AUTHORS: AuthorProfile[] = AUTHOR_IDS.map((id) => ({ id, ...PROFILES[id] }));

export function getAuthor(id: string): AuthorProfile | undefined {
  return AUTHORS.find((author) => author.id === id);
}
