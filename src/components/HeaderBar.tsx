import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, MessageSquare, Moon, Sun } from 'lucide-react';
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
  firstName: string;
  photoURL?: string | null;
  events: EventItem[];
  onMarkAllRead: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenSettings: (section?: 'preferences' | 'device' | 'access') => void;
  onToggleAmy: () => void;
}

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'controls', label: 'Controls' },
  { id: 'analytics', label: 'Sensor History' },
];

export function HeaderBar({
  activeTab,
  onSelectTab,
  status,
  fault = 'none',
  firstName,
  photoURL,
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
      ? {
          dot: 'bg-[#9E332B] dark:bg-[#D4726A]',
          text: 'text-[#9E332B] dark:text-[#D4726A]',
          label: 'Locked',
        }
      : status === 'online'
        ? {
            dot: 'bg-[#2E5A3C] dark:bg-[#7E9E87]',
            text: 'text-[#2E5A3C] dark:text-[#7E9E87]',
            label: 'Online',
          }
        : status === 'demo'
          ? {
              dot: 'bg-[#686D66] dark:bg-[#8F948C]',
              text: 'text-[#686D66] dark:text-[#8F948C]',
              label: 'Demo',
            }
          : status === 'connecting'
            ? {
                dot: 'bg-[#9A5B25] dark:bg-[#C99053]',
                text: 'text-[#9A5B25] dark:text-[#C99053]',
                label: 'Connecting',
              }
            : {
                dot: 'bg-[#9A5B25] dark:bg-[#C99053]',
                text: 'text-[#9A5B25] dark:text-[#C99053]',
                label: 'Offline',
              };

  const cleanName = firstName.trim() || 'demo';
  const initial = cleanName[0].toUpperCase();

  return (
    <header className="sticky top-0 z-30 border-b border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF]/95 dark:bg-[#141614]/95 backdrop-blur-sm">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Left: Editorial wordmark + understated status text */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-8 w-8 shrink-0 rounded-md bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614] flex items-center justify-center font-serif-editorial text-base font-medium">
            V
          </div>
          <div className="min-w-0">
            <div className="font-serif-editorial text-lg leading-none text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
              Verdant
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#686D66] dark:text-[#8F948C] truncate">
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${statusMeta.dot}`}
              />
              <span className={`font-medium shrink-0 ${statusMeta.text}`}>
                {statusMeta.label}
              </span>
              {isLocked && status !== 'online' && (
                <span className="font-medium text-[#9E332B] dark:text-[#D4726A] shrink-0">
                  · Locked
                </span>
              )}
              <span className="truncate">· {cleanName}</span>
            </div>
          </div>
        </div>

        {/* Center: 3 clean single-line desktop tabs */}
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
                className={`relative h-full px-3.5 inline-flex items-center whitespace-nowrap text-sm transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2A4734] dark:focus-visible:ring-[#7E9E87] ${
                  isActive
                    ? 'font-medium text-[#1C1F1C] dark:text-[#EAE6DF]'
                    : 'font-normal text-[#686D66] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF]'
                }`}
              >
                {tab.label}
                {isActive && (
                  <span className="absolute left-3.5 right-3.5 bottom-0 h-[2px] bg-[#2A4734] dark:bg-[#7E9E87]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Ask Amy, Alerts, Theme, User */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Single understated Ask Amy button (available on desktop & mobile) */}
          <button
            type="button"
            onClick={onToggleAmy}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] hover:border-[#2A4734] dark:hover:border-[#7E9E87] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] transition-colors cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2A4734] dark:focus-visible:ring-[#7E9E87]"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
            <span>Ask Amy</span>
          </button>

          {/* Bell alerts dropdown */}
          <div className="relative" ref={bellRef}>
            <button
              type="button"
              aria-label="Open alerts and events"
              onClick={() => setBellOpen((prev) => !prev)}
              className="relative min-w-[38px] min-h-[38px] rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-transparent hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] inline-flex items-center justify-center text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2A4734]"
            >
              <Bell className="w-4 h-4" />
              {unreadAlerts.length > 0 && (
                <span
                  aria-label={`${unreadAlerts.length} unread alerts`}
                  className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-[#9E332B] dark:bg-[#D4726A]"
                />
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] shadow-lg overflow-hidden z-50">
                <div className="px-4 py-3 border-b border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-serif-editorial text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Alerts &amp; Log
                    </div>
                    <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                      {unreadAlerts.length} unread alert
                      {unreadAlerts.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:underline cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Mark read</span>
                  </button>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
                  {dropdownItems.length === 0 ? (
                    <div className="p-4 text-xs text-[#686D66] dark:text-[#8F948C] text-center">
                      No recent alerts. Chamber conditions are quiet.
                    </div>
                  ) : (
                    dropdownItems.slice(0, 12).map((item) => (
                      <div key={item.id} className="px-4 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span
                            className={`text-[11px] font-medium ${
                              item.isAlert
                                ? 'text-[#9E332B] dark:text-[#D4726A]'
                                : 'text-[#686D66] dark:text-[#8F948C]'
                            }`}
                          >
                            {item.isAlert ? '● Alert' : item.source}
                            {!item.read && item.isAlert ? ' · New' : ''}
                          </span>
                          <span className="font-mono text-[10px] text-[#686D66] dark:text-[#8F948C] tabular-nums">
                            {formatLocalTime(item.tsMs)}
                          </span>
                        </div>
                        <p className="text-[#1C1F1C] dark:text-[#EAE6DF] leading-snug">
                          {item.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Theme toggle */}
          <button
            type="button"
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={onToggleTheme}
            className="hidden sm:inline-flex min-w-[38px] min-h-[38px] rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-transparent hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] items-center justify-center text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2A4734]"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* User chip -> Settings */}
          <button
            type="button"
            onClick={() => onOpenSettings('preferences')}
            aria-label="Open Settings menu"
            className="inline-flex items-center gap-2 min-h-[38px] pl-1.5 pr-2.5 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-transparent hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2A4734]"
          >
            {photoURL && !avatarImgError ? (
              <img
                src={photoURL}
                alt={cleanName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarImgError(true)}
                className="h-6 w-6 rounded object-cover border border-[#DCD8CE] dark:border-[#2B2F2B]"
              />
            ) : (
              <span className="h-6 w-6 rounded bg-[#EFECE6] dark:bg-[#1C1F1C] border border-[#DCD8CE] dark:border-[#2B2F2B] text-[#1C1F1C] dark:text-[#EAE6DF] font-mono text-[11px] font-medium flex items-center justify-center">
                {initial}
              </span>
            )}
            <span className="hidden sm:inline text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] max-w-[96px] truncate">
              {cleanName}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
