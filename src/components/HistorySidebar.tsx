import { useMemo, useState } from 'react';
import { LogOut, Plus, Search, Trash2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ConversationRecord } from '../types';
import { formatDuration, getLanguageName, getTextDirection } from '../lib/languages';

interface HistorySidebarProps {
  user: User | null;
  authReady: boolean;
  conversations: ConversationRecord[];
  activeConversationId: string | null;
  isLoadingHistory: boolean;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectConversation: (conversation: ConversationRecord) => void;
  onNewConversation: () => void;
  onDeleteConversation: (conversationId: string) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  isSigningIn: boolean;
}

function getDateBucket(conv: ConversationRecord): 'Today' | 'Yesterday' | 'Earlier' {
  const millis = conv.updatedAt?.toMillis?.() ?? Date.now();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  if (millis >= startOfToday) return 'Today';
  if (millis >= startOfYesterday) return 'Yesterday';
  return 'Earlier';
}

export function HistorySidebar({
  user,
  authReady,
  conversations,
  activeConversationId,
  isLoadingHistory,
  isMobileOpen,
  onCloseMobile,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onSignIn,
  onSignOut,
  isSigningIn,
}: HistorySidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) => {
      const targetName = getLanguageName(conv.targetLanguageCode).toLowerCase();
      const sourceName = getLanguageName(conv.sourceLanguageCode).toLowerCase();
      return (
        conv.title.toLowerCase().includes(q) ||
        conv.previewOriginal.toLowerCase().includes(q) ||
        conv.previewTranslated.toLowerCase().includes(q) ||
        targetName.includes(q) ||
        sourceName.includes(q)
      );
    });
  }, [conversations, searchQuery]);

  const grouped = useMemo(() => {
    const buckets: Record<'Today' | 'Yesterday' | 'Earlier', ConversationRecord[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const conv of filtered) {
      buckets[getDateBucket(conv)].push(conv);
    }
    return buckets;
  }, [filtered]);

  const userInitial = (user?.displayName || user?.email || 'U').charAt(0).toUpperCase();

  return (
    <>
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#141413]/30 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[280px] shrink-0 flex-col border-r border-[#E4E4DF] bg-[#F4F4F1] transition-transform duration-200 lg:static lg:translate-x-0 ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#E4E4DF] px-5">
          <span className="font-display text-lg font-semibold tracking-tight text-[#141413] whitespace-nowrap shrink-0">
            Parla
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            className="flex h-9 w-9 items-center justify-center text-[#666661] transition-colors hover:bg-[#E8E8E3] hover:text-[#141413] lg:hidden"
            aria-label="Close history sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* New conversation & search */}
        <div className="shrink-0 space-y-3 p-4">
          <button
            type="button"
            onClick={() => {
              onNewConversation();
              onCloseMobile();
            }}
            className="flex h-10 w-full items-center justify-center gap-2 bg-[#141413] px-4 text-sm font-medium text-white transition-colors hover:bg-[#2E2E2B] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>New conversation</span>
          </button>

          {user && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8C8C85]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search history"
                aria-label="Search conversation history"
                className="h-9 w-full border border-[#E4E4DF] bg-white pl-8 pr-3 text-sm text-[#141413] placeholder:text-[#8C8C85] focus:border-[#141413] focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* History list */}
        <div className="flex-1 overflow-y-auto px-2 pb-4">
          {!authReady ? (
            <div className="space-y-2 px-2 py-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse bg-[#EAEAE5]" />
              ))}
            </div>
          ) : !user ? (
            <div className="px-3 py-6">
              <p className="text-sm font-medium text-[#141413]">Saved history</p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#666661]">
                Sign in with Google to save every translated conversation and search your history across devices.
              </p>
            </div>
          ) : isLoadingHistory ? (
            <div className="space-y-2 px-2 py-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-14 animate-pulse bg-[#EAEAE5]" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-3 py-8">
              <p className="text-sm text-[#666661]">
                {searchQuery.trim()
                  ? 'No conversations match your search.'
                  : 'No saved conversations yet. Start speaking to save your first session.'}
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {(['Today', 'Yesterday', 'Earlier'] as const).map((bucket) => {
                const items = grouped[bucket];
                if (items.length === 0) return null;
                return (
                  <div key={bucket}>
                    <div className="px-3 pb-1.5 text-xs font-medium text-[#8C8C85]">
                      {bucket}
                    </div>
                    <ul className="space-y-0.5">
                      {items.map((conv) => {
                        const isActive = conv.id === activeConversationId;
                        const isConfirming = pendingDeleteId === conv.id;
                        return (
                          <li key={conv.id} className="group relative">
                            <div
                              className={`flex flex-col px-3 py-2.5 transition-colors ${
                                isActive
                                  ? 'bg-white text-[#141413]'
                                  : 'text-[#141413] hover:bg-[#EAEAE5]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectConversation(conv);
                                    onCloseMobile();
                                  }}
                                  className="min-w-0 flex-1 text-left focus-visible:outline-none"
                                >
                                  <div
                                    dir={getTextDirection(conv.title || '')}
                                    className="truncate text-sm font-medium leading-snug"
                                  >
                                    {conv.title || 'Untitled conversation'}
                                  </div>
                                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#666661] tabular-nums">
                                    <span className="truncate">
                                      {conv.sourceLanguageCode === 'auto'
                                        ? getLanguageName(conv.targetLanguageCode)
                                        : `${getLanguageName(conv.sourceLanguageCode)} → ${getLanguageName(conv.targetLanguageCode)}`}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {conv.turnCount} {conv.turnCount === 1 ? 'turn' : 'turns'}
                                    </span>
                                    {conv.durationSeconds > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-mono text-[11px]">
                                          {formatDuration(conv.durationSeconds)}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </button>

                                {!isConfirming && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPendingDeleteId(conv.id);
                                    }}
                                    aria-label={`Delete ${conv.title}`}
                                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center text-[#8C8C85] opacity-0 transition-opacity hover:text-[#B91C1C] focus-visible:opacity-100 group-hover:opacity-100"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>

                              {isConfirming && (
                                <div className="mt-2 flex items-center justify-between border-t border-[#E4E4DF] pt-2 text-xs">
                                  <span className="text-[#666661]">Delete session?</span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setPendingDeleteId(null)}
                                      className="font-medium text-[#666661] hover:text-[#141413] whitespace-nowrap"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteConversation(conv.id);
                                        setPendingDeleteId(null);
                                      }}
                                      className="font-medium text-[#B91C1C] hover:text-[#991B1B] whitespace-nowrap"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Account footer */}
        <div className="shrink-0 border-t border-[#E4E4DF] p-4">
          {user ? (
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center bg-[#141413] text-xs font-medium text-white">
                  {userInitial}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[#141413]">
                    {user.displayName || 'Signed in'}
                  </div>
                  <div className="truncate text-xs text-[#666661]">{user.email}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="flex h-8 w-8 shrink-0 items-center justify-center text-[#666661] transition-colors hover:bg-[#E8E8E3] hover:text-[#141413]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={!authReady || isSigningIn}
              className="flex h-10 w-full items-center justify-center border border-[#D4D4CE] bg-white px-4 text-sm font-medium text-[#141413] transition-colors hover:border-[#141413] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isSigningIn ? 'Signing in...' : 'Sign in with Google'}
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
