/**
 * The sidebar's icons: one per group, drawn in the text colour so they follow
 * the link's state (ink, the accent when current) and never carry a colour of
 * their own. Line icons at 1.75, the weight of the sans at 14px.
 */
const PATHS: Record<string, React.ReactNode> = {
  dashboard: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3.5 6.5l8.5 6.5 8.5-6.5" />
    </>
  ),
  messages: (
    <>
      <path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
      <path d="M8 10h8M8 13h5" />
    </>
  ),
  clients: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M16.5 14.2c2.6.5 4.5 2.9 4.5 5.8" />
    </>
  ),
  tasks: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8 12.5l3 3 5-6" />
    </>
  ),
  // A sheet with a signature line under the lines of text: what the practice
  // sends a counselor at the end of a month, which is what the board is about.
  reports: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
      <path d="M9 11h6M9 14h6" />
      <path d="M9 17.5c1-1 1.8 1 2.8 0s1.8 1 2.8 0" />
    </>
  ),
  counselors: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="11" r="2.5" />
      <path d="M5.5 16.5c.6-1.6 2-2.5 3.5-2.5s2.9.9 3.5 2.5" />
      <path d="M15 10h3M15 13.5h3" />
    </>
  ),
  billing: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  insights: (
    <>
      <path d="M4 20h16" />
      <path d="M7 16v-5M12 16V6M17 16v-8" />
    </>
  ),
  "my-work": (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M3 13h18" />
    </>
  ),
  // HR: a person with a card. The practice's side of its people - who they
  // are, what they are approved for, what their days said. My work keeps the
  // case, because that is a person's own.
  hr: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5" />
      <rect x="15.5" y="4.5" width="6" height="8" rx="1.5" />
      <path d="M17.5 7.5h2M17.5 10h2" />
    </>
  ),
  admin: (
    <>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </>
  ),
  // A square with a question mark in it, sibling to tasks, which is a square
  // with a tick: the Assistant is the thing you ask. It replaces the sparkle
  // the external Copilot link wore, which the screen standard rules out
  // ("no sparkles") and which said nothing about what the screen does.
  assistant: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M9.6 9.3a2.5 2.5 0 1 1 2.9 2.4v1.4" />
      <path d="M12.5 16.2h.01" />
    </>
  ),
  // Three dots: More, on the phone bar.
  more: (
    <>
      <circle cx="5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="19" cy="12" r="1.5" />
    </>
  ),
  "sign-out": (
    <>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M10 16l-4-4 4-4" />
      <path d="M6 12h10" />
    </>
  ),
  "side-narrow": (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
      <path d="M16 10l-2 2 2 2" />
    </>
  ),
  // Calendar, a group of its own since 23 November 2026. A month with its
  // heading, which is what the screen draws.
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18" />
      <path d="M8 3v4M16 3v4" />
      <path d="M7.5 14h3M13.5 14h3M7.5 17.5h3" />
    </>
  ),
  "side-wide": (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
      <path d="M14 10l2 2-2 2" />
    </>
  ),
};

// The six groups (21 Sept 2026): Inbox takes the envelope, HR the case.
PATHS.inbox = PATHS.mail;
// The hubs kept the icons their old groups had (Design language, §1): the
// grouping changed, the thing each one holds did not.
//
// Work and My work merged on 18 Oct 2026, so there is one group and one
// icon: the case, under its own key. HR has its own icon above, because two
// groups drawn the same way are two groups nobody can tell apart.

export function NavIcon({ name }: { name: string }) {
  return (
    <svg
      className="navicon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name] ?? PATHS.dashboard}
    </svg>
  );
}
