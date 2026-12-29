"use client";

import { usePathname } from "next/navigation";
import { BarChart3, Home, MessageSquare, ScrollText, Users } from "lucide-react";
import {
  MOBILE_NAV_HOME,
  NAV_AXES,
  getActiveMobileNavId,
} from "@/lib/navigation.mjs";

// 모바일 하단 바에서만 쓰는 짧은 2글자 라벨(shortLabel)과 20px 아이콘.
// 상단 헤더·서브메뉴·드로어는 NAV_AXES.label(의원/입법·표결/의견·청원/기록·통계)을 그대로 쓴다.
const NAV_ICONS = {
  [MOBILE_NAV_HOME.id]: Home,
  members: Users,
  legislation: ScrollText,
  participate: MessageSquare,
  records: BarChart3,
};

const ITEMS = [
  {
    id: MOBILE_NAV_HOME.id,
    href: MOBILE_NAV_HOME.href,
    shortLabel: MOBILE_NAV_HOME.shortLabel,
    label: MOBILE_NAV_HOME.label,
  },
  ...NAV_AXES.map((axis) => ({
    id: axis.id,
    href: axis.defaultHref,
    shortLabel: axis.shortLabel,
    label: axis.label,
  })),
];

export default function MobileBottomNav() {
  const pathname = usePathname();
  const activeId = getActiveMobileNavId(pathname);

  return (
    <nav className="mobile-bottom-nav" aria-label="하단 주요 메뉴">
      <div className="shell mobile-bottom-nav-inner">
        {ITEMS.map((item) => {
          const Icon = NAV_ICONS[item.id];
          const isActive = item.id === activeId;
          return (
            <a
              key={item.id}
              href={item.href}
              className={`mobile-bottom-nav-item${isActive ? " is-active" : ""}`}
              aria-current={isActive ? "page" : undefined}
              aria-label={item.label}
              title={item.label}
            >
              <span className="mobile-bottom-nav-icon" aria-hidden="true">
                <Icon size={20} strokeWidth={isActive ? 2.25 : 1.9} />
              </span>
              <span className="mobile-bottom-nav-label">{item.shortLabel}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
