import { Activity, LayoutDashboard, SlidersHorizontal } from 'lucide-react';
import type { TabId } from '../types/greenhouse';

interface NavBarProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
}

const ITEMS: Array<{ id: TabId; label: string; Icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'controls', label: 'Controls', Icon: SlidersHorizontal },
  { id: 'analytics', label: 'History', Icon: Activity },
];

export function NavBar({ activeTab, onSelectTab }: NavBarProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF]/95 dark:bg-[#141614]/95 backdrop-blur-sm"
    >
      <div className="grid grid-cols-3 h-16">
        {ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'font-medium text-[#2A4734] dark:text-[#7E9E87]'
                  : 'font-normal text-[#686D66] dark:text-[#8F948C]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
              {isActive && (
                <span className="w-5 h-[2px] bg-[#2A4734] dark:bg-[#7E9E87]" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
