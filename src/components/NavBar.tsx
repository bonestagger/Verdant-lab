import { Activity, HeartPulse, LayoutDashboard, SlidersHorizontal } from 'lucide-react';
import type { TabId } from '../types/greenhouse';

interface NavBarProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
}

const ITEMS: Array<{ id: TabId; label: string; Icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'controls', label: 'Controls', Icon: SlidersHorizontal },
  { id: 'health', label: 'Health', Icon: HeartPulse },
  { id: 'analytics', label: 'Analytics', Icon: Activity },
];

export function NavBar({ activeTab, onSelectTab }: NavBarProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 dark:border-[#232838] bg-white/95 dark:bg-[#0a0c14]/95 backdrop-blur-md"
    >
      <div className="grid grid-cols-4 h-16">
        {ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'text-slate-950 dark:text-[#f3f5f9]'
                  : 'text-slate-500 dark:text-[#8d95a8]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
              {isActive && (
                <span className="w-6 h-0.5 rounded-full bg-slate-950 dark:bg-[#eef1f5]" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
