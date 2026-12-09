const TABS = [
  { key: "participate", href: "/participate/", label: "의견·청원 허브" },
  { key: "notices", href: "/notices/", label: "진행 중 입법예고" },
  { key: "petitions", href: "/petitions/", label: "국민동의청원" },
];

export default function ParticipateTabs({ active = "participate" }) {
  return (
    <nav className="participate-tabs" aria-label="의견·청원 하위 메뉴">
      {TABS.map((tab) => {
        const isCurrent = tab.key === active;
        return (
          <a
            key={tab.key}
            href={tab.href}
            className={`participate-tab${isCurrent ? " is-active" : ""}`}
            aria-current={isCurrent ? "page" : undefined}
          >
            {tab.label}
          </a>
        );
      })}
    </nav>
  );
}
