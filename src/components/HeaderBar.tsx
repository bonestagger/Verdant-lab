import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Moon, Sun, Wifi } from 'lucide-react';
import type {
  ConnectionStatus,
  EventItem,
  FaultCode,
  TabId,
} from '../types/greenhouse';
import { formatLocalTime } from '../utils/greenhouseRules';

interface HeaderBarProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  status: ConnectionStatus;
  fault?: FaultCode;
  rssi: number | null;
  firstName: string;
  photoURL?: string | null;
  isOwner: boolean;
  events: EventItem[];
  onMarkAllRead: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenSettings: (section?: 'device' | 'profile') => void;
  onToggleAmy: () => void;
}

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'controls', label: 'Controls' },
  { id: 'health', label: 'Health Scanner' },
  { id: 'analytics', label: 'Analytics' },
];

export function HeaderBar({
  activeTab,
  onSelectTab,
  status,
  fault = 'none',
  rssi,
  firstName,
  photoURL,
  isOwner,
  events,
  onMarkAllRead,
  isDark,
  onToggleTheme,
  onOpenSettings,
  onToggleAmy,
}: HeaderBarProps) {
  const [bellOpen, setBellOpen] = useState(false);
  const [avatarImgError, setAvatarImgError] = useState(false);
  const bellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAvatarImgError(false);
  }, [photoURL]);

  const alerts = events.filter((e) => e.isAlert);
  const unreadAlerts = alerts.filter((e) => !e.read);
  const dropdownItems = alerts.length > 0 ? alerts : events.slice(0, 8);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const isLocked = fault !== 'none';
  const statusMeta =
    status === 'online' && isLocked
      ? { dot: 'bg-[#f87171] animate-pulse', label: 'LOCKED' }
      : status === 'online'
        ? { dot: 'bg-[#34d399]', label: 'BUS STREAMING' }
        : status === 'demo'
          ? { dot: 'bg-[#38bdf8]', label: 'DEMO DATA' }
          : status === 'connecting'
            ? { dot: 'bg-[#f59e0b] animate-pulse', label: 'CONNECTING' }
            : { dot: 'bg-[#f87171]', label: 'BUS OFFLINE' };

  const cleanName = firstName.trim() || 'demo';
  const initial = cleanName[0].toUpperCase();
  const wifiChipLabel =
    status === 'offline' || status === 'not-configured' || rssi === null
      ? 'Wifi | --'
      : `Wifi | ${rssi}dBm`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-[#232838] bg-white/92 dark:bg-[#0a0c14]/92 backdrop-blur-md">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-5 h-16 flex items-center justify-between gap-2">
        {/* Left: Verdant badge + title + status caption */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] flex items-center justify-center font-mono text-sm font-bold tracking-tight shadow-xs">
            V
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm sm:text-[15px] leading-tight text-slate-900 dark:text-[#f3f5f9] truncate">
              Verdant
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[10px] sm:text-[11px] text-slate-500 dark:text-[#8d95a8] truncate">
              <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${statusMeta.dot}`} />
              <span
                className={`truncate ${
                  status === 'online' && isLocked
                    ? 'font-bold text-rose-600 dark:text-[#f87171]'
                    : ''
                }`}
              >
                {statusMeta.label}
              </span>
              {isLocked && status !== 'online' && (
                <span className="inline-flex items-center gap-1 font-bold text-rose-600 dark:text-[#f87171] shrink-0">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#f87171] animate-pulse" />
                  LOCKED
                </span>
              )}
              <span className="truncate">· {cleanName}</span>
            </div>
          </div>
        </div>

        {/* Center: exactly 4 desktop tabs */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-1 h-full"
        >
          {TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`relative h-full px-3.5 inline-flex items-center text-sm font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isActive
                    ? 'text-slate-950 dark:text-[#f3f5f9]'
                    : 'text-slate-500 dark:text-[#8d95a8] hover:text-slate-900 dark:hover:text-[#f3f5f9]'
                }`}
              >
                {tab.label}
                {isActive && (
                  <span className="absolute left-3 right-3 bottom-0 h-[2px] rounded-full bg-slate-950 dark:bg-[#eef1f5]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Wifi chip, Amy pill, Bell dropdown, Theme toggle, User chip */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onOpenSettings(isOwner ? 'device' : 'profile')
            }
            title={
              isOwner
                ? 'Open Settings > Device'
                : 'Device signal status'
            }
            className="hidden lg:inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] font-mono text-[11px] text-slate-700 dark:text-[#f3f5f9] hover:border-slate-300 dark:hover:border-[#37405a] cursor-pointer tabular-nums"
          >
            <Wifi className="w-3.5 h-3.5 text-emerald-500 dark:text-[#34d399]" />
            <span>{wifiChipLabel}</span>
          </button>

          <button
            type="button"
            onClick={onToggleAmy}
            className="hidden md:inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-full font-medium text-xs transition-colors cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
              <circle cx="12" cy="13" r="8.5" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1" />
              <path d="M12 4.5 C12 2.2 14.5 1.8 15 3.5 C13.8 4.4 12.6 4.5 12 4.5 Z" fill="#34d399" />
              <ellipse cx="9.2" cy="12.5" rx="1.1" ry="1.5" fill="#0f172a" />
              <ellipse cx="14.8" cy="12.5" rx="1.1" ry="1.5" fill="#0f172a" />
              <circle cx="7.4" cy="14.5" r="1.2" fill="#fda4af" opacity="0.7" />
              <circle cx="16.6" cy="14.5" r="1.2" fill="#fda4af" opacity="0.7" />
              <path d="M10.2 15.6 Q12 17 13.8 15.6" fill="none" stroke="#0f172a" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
            <span>Amy Assistant</span>
          </button>

          {/* Bell alerts dropdown */}
          <div className="relative" ref={bellRef}>
            <button
              type="button"
              aria-label="Open alerts and events"
              onClick={() => setBellOpen((prev) => !prev)}
              className="relative min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] inline-flex items-center justify-center text-slate-700 dark:text-[#f3f5f9] hover:border-slate-300 dark:hover:border-[#37405a] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <Bell className="w-4 h-4" />
              {unreadAlerts.length > 0 && (
                <span
                  aria-label={`${unreadAlerts.length} unread alerts`}
                  className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[#f87171] ring-2 ring-white dark:ring-[#12151f]"
                />
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-[16px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] shadow-2xl overflow-hidden z-50">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-[#232838] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                      Alerts &amp; Events
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#8d95a8]">
                      {unreadAlerts.length} unread alert
                      {unreadAlerts.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-[#34d399] hover:underline cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Mark all as read</span>
                  </button>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1c2132]">
                  {dropdownItems.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 dark:text-[#8d95a8] text-center">
                      No alerts yet. Everything looks calm.
                    </div>
                  ) : (
                    dropdownItems.slice(0, 12).map((item) => (
                      <div key={item.id} className="px-4 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span
                            className={`font-mono text-[10px] uppercase ${
                              item.isAlert
                                ? 'text-rose-600 dark:text-[#f87171] font-semibold'
                                : 'text-slate-400 dark:text-[#8d95a8]'
                            }`}
                          >
                            {item.isAlert ? 'ALERT' : item.source}
                            {!item.read && item.isAlert ? ' · NEW' : ''}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400 dark:text-[#8d95a8] tabular-nums">
                            {formatLocalTime(item.tsMs)}
                          </span>
                        </div>
                        <p className="text-slate-800 dark:text-[#f3f5f9] leading-snug">
                          {item.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Theme toggle button */}
          <button
            type="button"
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={onToggleTheme}
            className="hidden md:inline-flex min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] items-center justify-center text-slate-700 dark:text-[#f3f5f9] hover:border-slate-300 dark:hover:border-[#37405a] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* User chip -> Google profile photo + first name -> opens Settings */}
          <button
            type="button"
            onClick={() => onOpenSettings('profile')}
            aria-label="Open Settings menu"
            className="inline-flex items-center gap-2 min-h-[44px] pl-1.5 pr-2.5 sm:pr-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] hover:border-slate-300 dark:hover:border-[#37405a] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {photoURL && !avatarImgError ? (
              <img
                src={photoURL}
                alt={cleanName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarImgError(true)}
                className="h-7 w-7 rounded-full object-cover border border-slate-300 dark:border-[#353d56]"
              />
            ) : (
              <span className="h-7 w-7 rounded-full bg-slate-200 dark:bg-[#232838] text-slate-800 dark:text-[#f3f5f9] font-mono text-xs font-semibold flex items-center justify-center">
                {initial}
              </span>
            )}
            <span className="hidden sm:inline text-xs font-medium text-slate-800 dark:text-[#f3f5f9] max-w-[100px] truncate">
              {cleanName}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
